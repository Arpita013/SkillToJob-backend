const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const {
    generateRoadmap,
    generateMentorReply,
    generateResumeInsights,
    generatePhaseQuiz,
    generateQuizReview,
    generatePhaseProject,
    reviewPhaseProject
} = require('../services/aiService');
const {
    hasEmailTransportConfig,
    sendSignupOtp,
    verifySignupOtp
} = require('../services/emailOtpService');
const {
    authenticateUser,
    registerUser
} = require('../services/authUserStore');

const router = express.Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

const normalizeSkills = (skills) => {
    if (Array.isArray(skills)) {
        return skills
            .map((skill) => String(skill).trim())
            .filter(Boolean);
    }

    if (typeof skills === 'string') {
        return skills
            .split(',')
            .map((skill) => skill.trim())
            .filter(Boolean);
    }

    return [];
};

router.get('/test', (req, res) => {
    res.json({
        success: true,
        message: 'User routes are working.'
    });
});

router.get('/auth/email-status', (req, res) => {
    return res.status(200).json({
        success: true,
        emailOtpConfigured: hasEmailTransportConfig()
    });
});

router.post('/auth/register', async (req, res) => {
    try {
        const user = await registerUser({
            email: req.body?.email,
            password: req.body?.password
        });

        return res.status(201).json({
            success: true,
            message: 'Account created successfully.',
            user
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Could not create account.'
        });
    }
});

router.post('/auth/login', async (req, res) => {
    try {
        const user = await authenticateUser({
            email: req.body?.email,
            password: req.body?.password
        });

        return res.status(200).json({
            success: true,
            message: 'Login successful.',
            user
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Could not login.'
        });
    }
});

router.post('/auth/send-signup-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!email) {
        return res.status(400).json({
            success: false,
            message: 'Email is required to send an OTP.'
        });
    }

    const emailPattern = /\S+@\S+\.\S+/;
    if (!emailPattern.test(email)) {
        return res.status(400).json({
            success: false,
            message: 'Enter a valid email address.'
        });
    }

    try {
        const result = await sendSignupOtp(email);

        return res.status(200).json({
            success: true,
            message: `OTP sent to ${result.email}.`,
            expiresInMinutes: result.expiresInMinutes,
            resendCooldownSeconds: result.resendCooldownSeconds
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Could not send OTP email.',
            retryAfterSeconds: error.retryAfterSeconds
        });
    }
});

router.post('/auth/verify-signup-otp', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();

    if (!email || !otp) {
        return res.status(400).json({
            success: false,
            message: 'Email and OTP are required.'
        });
    }

    const result = verifySignupOtp({ email, otp });

    if (!result.success) {
        return res.status(result.statusCode || 400).json({
            success: false,
            message: result.message
        });
    }

    return res.status(200).json({
        success: true,
        message: result.message
    });
});

router.post('/onboarding', async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const education = String(req.body?.education || '').trim();
    const targetJob = String(req.body?.targetJob || '').trim();
    const skills = normalizeSkills(req.body?.skills);

    if (!name || !education || !targetJob) {
        return res.status(400).json({
            success: false,
            message: 'Name, education, and target job are required.'
        });
    }

    const roadmapResult = await generateRoadmap({
        name,
        education,
        skills,
        targetJob
    });

    return res.status(200).json({
        success: true,
        message: 'Roadmap generated successfully.',
        ...roadmapResult
    });
});

router.post('/mentor-chat', async (req, res) => {
    const mode = String(req.body?.mode || 'general').trim();
    const context = String(req.body?.context || '').trim();
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];

    const result = await generateMentorReply({ mode, context, messages });

    return res.status(200).json({
        success: true,
        ...result
    });
});

router.post('/phase-quiz', async (req, res) => {
    const phaseTitle = String(req.body?.phaseTitle || '').trim();
    const phaseDescription = String(req.body?.phaseDescription || '').trim();
    const education = String(req.body?.education || '').trim();
    const targetRole = String(req.body?.targetRole || '').trim();
    const skills = Array.isArray(req.body?.skills) ? req.body.skills : [];

    if (!phaseTitle) {
        return res.status(400).json({
            success: false,
            message: 'Phase title is required to generate a quiz.'
        });
    }

    const result = await generatePhaseQuiz({
        phaseTitle,
        phaseDescription,
        education,
        targetRole,
        skills
    });

    return res.status(200).json({
        success: true,
        ...result
    });
});

router.post('/phase-quiz/review', async (req, res) => {
    const phaseTitle = String(req.body?.phaseTitle || '').trim();
    const name = String(req.body?.name || '').trim();
    const targetRole = String(req.body?.targetRole || '').trim();
    const nextPhaseTitle = String(req.body?.nextPhaseTitle || '').trim();
    const score = Number(req.body?.score);
    const wrongAnswers = Array.isArray(req.body?.wrongAnswers) ? req.body.wrongAnswers : [];
    const roadmapResources = Array.isArray(req.body?.roadmapResources) ? req.body.roadmapResources : [];

    if (!phaseTitle) {
        return res.status(400).json({
            success: false,
            message: 'Phase title is required to review quiz results.'
        });
    }

    if (!Number.isFinite(score)) {
        return res.status(400).json({
            success: false,
            message: 'A valid quiz score is required.'
        });
    }

    const result = await generateQuizReview({
        name,
        phaseTitle,
        score,
        targetRole,
        nextPhaseTitle,
        wrongAnswers,
        roadmapResources
    });

    return res.status(200).json({
        success: true,
        ...result
    });
});

router.post('/phase-project', async (req, res) => {
    const phaseTitle = String(req.body?.phaseTitle || '').trim();
    const phaseDescription = String(req.body?.phaseDescription || '').trim();
    const education = String(req.body?.education || '').trim();
    const targetRole = String(req.body?.targetRole || '').trim();
    const skills = normalizeSkills(req.body?.skills);

    if (!phaseTitle) {
        return res.status(400).json({
            success: false,
            message: 'Phase title is required to generate a project.'
        });
    }

    const result = await generatePhaseProject({
        phaseTitle,
        phaseDescription,
        education,
        targetRole,
        skills
    });

    return res.status(200).json({
        success: true,
        ...result
    });
});

router.post('/phase-project/review', async (req, res) => {
    const project = req.body?.project && typeof req.body.project === 'object' ? req.body.project : null;
    const submissionLink = String(req.body?.submissionLink || '').trim();
    const submissionNotes = String(req.body?.submissionNotes || '').trim();
    const targetRole = String(req.body?.targetRole || '').trim();
    const name = String(req.body?.name || '').trim();

    if (!project) {
        return res.status(400).json({
            success: false,
            message: 'Project details are required for review.'
        });
    }

    if (!submissionLink && !submissionNotes) {
        return res.status(400).json({
            success: false,
            message: 'Add a submission link or a short project summary before requesting feedback.'
        });
    }

    const result = await reviewPhaseProject({
        project,
        submissionLink,
        submissionNotes,
        targetRole,
        name
    });

    return res.status(200).json({
        success: true,
        ...result
    });
});

const extractResumeText = async (file) => {
    const mime = String(file?.mimetype || '').toLowerCase();

    if (mime === 'application/pdf') {
        const parsed = await pdfParse(file.buffer);
        return String(parsed?.text || '').trim();
    }

    if (
        mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        mime === 'application/msword'
    ) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        return String(result?.value || '').trim();
    }

    return '';
};

router.post('/resume-upload', upload.single('resume'), async (req, res) => {
    const targetJob = String(req.body?.targetJob || '').trim();
    const existingSkills = Array.isArray(req.body?.existingSkills)
        ? req.body.existingSkills
        : (() => {
            try {
                return JSON.parse(req.body?.existingSkills || '[]');
            } catch {
                return [];
            }
        })();

    if (!req.file) {
        return res.status(400).json({
            success: false,
            message: 'Resume file is required.'
        });
    }

    const allowed = new Set([
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/msword'
    ]);

    if (!allowed.has(String(req.file.mimetype || '').toLowerCase())) {
        return res.status(400).json({
            success: false,
            message: 'Unsupported file type. Upload a PDF or DOCX.'
        });
    }

    try {
        const resumeText = await extractResumeText(req.file);

        if (!resumeText) {
            return res.status(400).json({
                success: false,
                message: 'Could not read resume text. Please try another file.'
            });
        }

        const result = await generateResumeInsights({
            targetJob,
            existingSkills,
            resumeText
        });

        return res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('Resume Upload Error:', error);
        return res.status(500).json({
            success: false,
            message: 'Resume upload failed. Please try again.'
        });
    }
});

module.exports = router;
