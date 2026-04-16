const crypto = require('crypto');
const nodemailer = require('nodemailer');

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const otpStore = new Map();

let cachedTransporter = null;

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const hasEmailTransportConfig = () => {
    return Boolean(
        process.env.SMTP_USER &&
        process.env.SMTP_PASS &&
        (process.env.SMTP_SERVICE || process.env.SMTP_HOST)
    );
};

const getTransporter = () => {
    if (cachedTransporter) {
        return cachedTransporter;
    }

    if (!hasEmailTransportConfig()) {
        return null;
    }

    const service = String(process.env.SMTP_SERVICE || '').trim();
    const host = String(process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const secureFromEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
    const secure = secureFromEnv ? secureFromEnv === 'true' : port === 465;

    cachedTransporter = nodemailer.createTransport(
        service
            ? {
                service,
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS
                }
            }
            : {
                host,
                port,
                secure,
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS
                }
            }
    );

    return cachedTransporter;
};

const hashOtp = (email, otp) => {
    return crypto
        .createHash('sha256')
        .update(`${normalizeEmail(email)}:${String(otp || '').trim()}`)
        .digest('hex');
};

const purgeExpiredOtps = () => {
    const now = Date.now();

    for (const [email, entry] of otpStore.entries()) {
        if (!entry?.expiresAt || entry.expiresAt <= now) {
            otpStore.delete(email);
        }
    }
};

const getFromEmail = () => {
    const configured = String(process.env.OTP_EMAIL_FROM || '').trim();
    return configured || process.env.SMTP_USER;
};

const buildOtpEmailHtml = ({ otp, expiresInMinutes, email }) => {
    return `
      <div style="font-family: Arial, sans-serif; background:#f6f7fb; padding:24px; color:#1f2430;">
        <div style="max-width:560px; margin:0 auto; background:#ffffff; border-radius:20px; padding:32px; border:1px solid #e9edf7;">
          <div style="font-size:12px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:#6b7280;">SkillToJob verification</div>
          <h1 style="margin:14px 0 10px; font-size:28px; line-height:1.1; color:#111827;">Your signup OTP</h1>
          <p style="margin:0 0 18px; font-size:15px; line-height:1.7; color:#4b5563;">
            Use this code to continue creating your SkillToJob account for <strong>${email}</strong>.
          </p>
          <div style="margin:24px 0; padding:18px 20px; border-radius:16px; background:#111827; color:#fff7eb; text-align:center; font-size:32px; font-weight:800; letter-spacing:0.25em;">
            ${otp}
          </div>
          <p style="margin:0; font-size:14px; line-height:1.7; color:#4b5563;">
            This OTP will expire in ${expiresInMinutes} minutes. If you did not request this, you can safely ignore this email.
          </p>
        </div>
      </div>
    `;
};

const buildOtpEmailText = ({ otp, expiresInMinutes, email }) => {
    return [
        'SkillToJob verification',
        '',
        `Use this OTP to continue creating your account for ${email}:`,
        '',
        otp,
        '',
        `This OTP expires in ${expiresInMinutes} minutes.`
    ].join('\n');
};

const sendSignupOtp = async (email) => {
    purgeExpiredOtps();

    const normalizedEmail = normalizeEmail(email);
    const transporter = getTransporter();

    if (!transporter) {
        const error = new Error('Email OTP service is not configured yet. Add SMTP settings in the backend .env file.');
        error.statusCode = 503;
        throw error;
    }

    const previousEntry = otpStore.get(normalizedEmail);
    const now = Date.now();

    if (previousEntry?.lastSentAt && now - previousEntry.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const secondsLeft = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - previousEntry.lastSentAt)) / 1000);
        const error = new Error(`Please wait ${secondsLeft} seconds before requesting another OTP.`);
        error.statusCode = 429;
        error.retryAfterSeconds = secondsLeft;
        throw error;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresInMinutes = Math.round(OTP_TTL_MS / 60000);

    await transporter.sendMail({
        from: getFromEmail(),
        to: normalizedEmail,
        subject: 'Your SkillToJob signup OTP',
        text: buildOtpEmailText({ otp, expiresInMinutes, email: normalizedEmail }),
        html: buildOtpEmailHtml({ otp, expiresInMinutes, email: normalizedEmail })
    });

    otpStore.set(normalizedEmail, {
        otpHash: hashOtp(normalizedEmail, otp),
        expiresAt: now + OTP_TTL_MS,
        lastSentAt: now
    });

    return {
        email: normalizedEmail,
        expiresInMinutes,
        resendCooldownSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000)
    };
};

const verifySignupOtp = ({ email, otp }) => {
    purgeExpiredOtps();

    const normalizedEmail = normalizeEmail(email);
    const normalizedOtp = String(otp || '').trim();
    const entry = otpStore.get(normalizedEmail);

    if (!entry) {
        return {
            success: false,
            statusCode: 400,
            message: 'No OTP was found for this email. Please request a new OTP.'
        };
    }

    if (!normalizedOtp || normalizedOtp.length !== 6) {
        return {
            success: false,
            statusCode: 400,
            message: 'Enter the 6-digit OTP sent to your email.'
        };
    }

    if (entry.expiresAt <= Date.now()) {
        otpStore.delete(normalizedEmail);
        return {
            success: false,
            statusCode: 410,
            message: 'This OTP has expired. Please request a new one.'
        };
    }

    if (entry.otpHash !== hashOtp(normalizedEmail, normalizedOtp)) {
        return {
            success: false,
            statusCode: 400,
            message: 'Incorrect OTP. Please try again.'
        };
    }

    otpStore.delete(normalizedEmail);

    return {
        success: true,
        message: 'OTP verified successfully.'
    };
};

module.exports = {
    hasEmailTransportConfig,
    sendSignupOtp,
    verifySignupOtp
};
