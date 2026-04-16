const express = require('express');
const cors = require('cors');
const multer = require('multer');
const pdfParse = require('pdf-parse');
require('dotenv').config();

const userRoutes = require('./routes/userRoutes');
const jobRoutes = require('./routes/jobRoutes');
const { generateTechnicalSkillsFromResumeText } = require('./services/aiService');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.use('/api/user', userRoutes);
app.use('/api/jobs', jobRoutes);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// Resume upload -> extract PDF text -> AI skills (JSON only)
app.post('/api/resume', upload.single('resume'), async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({ status: 'error', message: 'Resume file is required.' });
        }

        const mime = String(req.file.mimetype || '').toLowerCase();
        if (mime !== 'application/pdf') {
            return res.status(400).json({ status: 'error', message: 'Only PDF is supported on /api/resume.' });
        }

        const parsed = await pdfParse(req.file.buffer);
        const resumeText = String(parsed?.text || '').trim();

        if (!resumeText) {
            return res.status(400).json({ status: 'error', message: 'Could not extract text from PDF.' });
        }

        const result = await generateTechnicalSkillsFromResumeText(resumeText);

        return res.status(200).json({
            status: 'success',
            skills: Array.isArray(result?.skills) ? result.skills : []
        });
    } catch (err) {
        return next(err);
    }
});

app.get('/', (req, res) => {
    res.json({
        success: true,
        message: 'Backend is running.'
    });
});

// 404 JSON (avoid HTML responses that cause "Unexpected token <" on frontend)
app.use((req, res) => {
    return res.status(404).json({ success: false, message: 'Not found' });
});

// Error handler JSON
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    console.error('Backend Error:', err);
    return res.status(err?.statusCode || err?.status || 500).json({
        success: false,
        message: err?.message || 'Internal server error'
    });
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/api/user/test`);
});
