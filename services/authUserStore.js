const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'authUsers.json');

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const sanitizeUser = (user) => ({
    email: normalizeEmail(user?.email),
    createdAt: user?.createdAt || new Date().toISOString()
});

const createHttpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const ensureUsersFile = async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });

    try {
        await fs.access(USERS_FILE);
    } catch {
        await fs.writeFile(USERS_FILE, '[]', 'utf8');
    }
};

const readUsers = async () => {
    await ensureUsersFile();

    try {
        const raw = await fs.readFile(USERS_FILE, 'utf8');
        const parsed = JSON.parse(raw);

        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        if (error instanceof SyntaxError) {
            throw createHttpError('The auth user store is invalid JSON.', 500);
        }

        throw error;
    }
};

const writeUsers = async (users) => {
    await ensureUsersFile();
    await fs.writeFile(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
};

const hashPassword = (password) => {
    return crypto
        .createHash('sha256')
        .update(String(password || ''))
        .digest('hex');
};

const validateEmail = (email) => {
    const normalizedEmail = normalizeEmail(email);
    const emailPattern = /\S+@\S+\.\S+/;

    if (!normalizedEmail) {
        throw createHttpError('Email is required.', 400);
    }

    if (!emailPattern.test(normalizedEmail)) {
        throw createHttpError('Enter a valid email address.', 400);
    }

    return normalizedEmail;
};

const validatePassword = (password, { minLength = 1 } = {}) => {
    const normalizedPassword = String(password || '');

    if (!normalizedPassword.trim()) {
        throw createHttpError('Password is required.', 400);
    }

    if (normalizedPassword.length < minLength) {
        throw createHttpError(`Password should be at least ${minLength} characters long.`, 400);
    }

    return normalizedPassword;
};

const findStoredUser = async (email) => {
    const normalizedEmail = validateEmail(email);
    const users = await readUsers();

    return users.find((user) => normalizeEmail(user?.email) === normalizedEmail) || null;
};

const registerUser = async ({ email, password }) => {
    const normalizedEmail = validateEmail(email);
    const normalizedPassword = validatePassword(password, { minLength: 6 });
    const users = await readUsers();

    if (users.some((user) => normalizeEmail(user?.email) === normalizedEmail)) {
        throw createHttpError('An account with this email already exists.', 409);
    }

    const nextUser = {
        email: normalizedEmail,
        passwordHash: hashPassword(normalizedPassword),
        createdAt: new Date().toISOString()
    };

    await writeUsers([...users, nextUser]);

    return sanitizeUser(nextUser);
};

const authenticateUser = async ({ email, password }) => {
    const normalizedEmail = validateEmail(email);
    const normalizedPassword = validatePassword(password);
    const existingUser = await findStoredUser(normalizedEmail);

    if (!existingUser) {
        throw createHttpError('No account found for this email.', 404);
    }

    if (existingUser.passwordHash !== hashPassword(normalizedPassword)) {
        throw createHttpError('Incorrect password.', 401);
    }

    return sanitizeUser(existingUser);
};

module.exports = {
    authenticateUser,
    registerUser
};
