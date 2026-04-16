const express = require('express');
const { searchJobs } = require('../services/jobSearchService');

const router = express.Router();

router.get('/search', async (req, res) => {
    try {
        const query = String(req.query?.query || '').trim() || 'developer jobs';

        const result = await searchJobs({
            query,
            page: req.query?.page,
            numPages: req.query?.num_pages || req.query?.numPages,
            country: req.query?.country,
            datePosted: req.query?.date_posted || req.query?.datePosted,
            location: req.query?.location,
            remote: req.query?.remote
        });

        return res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('Job Search Error:', error);
        return res.status(502).json({
            success: false,
            message: error?.message || 'Could not fetch jobs right now.',
            jobs: []
        });
    }
});

module.exports = router;
