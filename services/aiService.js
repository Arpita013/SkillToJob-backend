require('dotenv').config();

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

const getGroqApiKey = () =>
    process.env.GROQ_API_KEY ||
    process.env.Groq_API_KEY ||
    process.env.GROQ_KEY ||
    '';

const getGroqModel = () =>
    process.env.GROQ_MODEL ||
    process.env.Groq_MODEL ||
    DEFAULT_GROQ_MODEL;

const cleanText = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const stripHtmlPreview = (value) =>
    cleanText(
        String(value || '')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'")
    );

const requestGroqText = async ({ systemPrompt, userPrompt, temperature = 0.2 }) => {
    const apiKey = getGroqApiKey();

    if (!apiKey) {
        throw new Error('Missing GROQ_API_KEY');
    }

    const response = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: getGroqModel(),
            temperature,
            messages: [
                {
                    role: 'system',
                    content: systemPrompt
                },
                {
                    role: 'user',
                    content: userPrompt
                }
            ]
        })
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Groq request failed: ${response.status} ${response.statusText} ${errorText}`.trim());
    }

    const data = await response.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();

    if (!text) {
        throw new Error('Groq returned an empty response');
    }

    return text;
};

const buildFallbackRoadmap = (userData) => {
    const skillsList = userData.skills?.length
        ? userData.skills.join(', ')
        : 'your current skill set';

    return [
        {
            step: 1,
            title: `Strengthen the ${userData.targetJob} foundation`,
            description: `Review the core concepts needed for ${userData.targetJob} and connect them to your ${userData.education} background. Focus first on the areas where you feel least confident.`,
            resources: [
                {
                    name: 'YouTube',
                    title: `${userData.targetJob} fundamentals (beginner playlist)`,
                    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${userData.targetJob} fundamentals beginner`)}`
                },
                {
                    name: 'Documentation',
                    title: `${userData.targetJob} learning path (official docs)`,
                    url: `https://www.google.com/search?q=${encodeURIComponent(`${userData.targetJob} official documentation getting started`)}`
                }
            ]
        },
        {
            step: 2,
            title: 'Turn skills into focused practice',
            description: `Use ${skillsList} as your starting point and complete 2 to 3 small practice tasks each week that match the tools used in real ${userData.targetJob} roles.`,
            resources: [
                {
                    name: 'YouTube',
                    title: `Hands-on ${userData.targetJob} practice projects`,
                    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${userData.targetJob} practice projects`)}`
                },
                {
                    name: 'Coursera',
                    title: `${userData.targetJob} practice course (free audit)`,
                    url: `https://www.coursera.org/search?query=${encodeURIComponent(`${userData.targetJob} projects`)}`
                }
            ]
        },
        {
            step: 3,
            title: 'Build proof through projects',
            description: `Create at least 2 portfolio-ready projects that solve realistic problems related to ${userData.targetJob}. Document your process, decisions, and results so you can explain them in interviews.`,
            resources: [
                {
                    name: 'YouTube',
                    title: `${userData.targetJob} portfolio projects walkthrough`,
                    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${userData.targetJob} portfolio projects`)}`
                },
                {
                    name: 'Documentation',
                    title: 'GitHub README best practices',
                    url: 'https://www.google.com/search?q=GitHub+README+best+practices'
                }
            ]
        },
        {
            step: 4,
            title: 'Prepare for applications and interviews',
            description: `Update your resume, LinkedIn, and project summaries around ${userData.targetJob}. Start applying consistently and practice answering role-specific interview questions every week.`,
            resources: [
                {
                    name: 'YouTube',
                    title: `${userData.targetJob} interview preparation`,
                    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${userData.targetJob} interview preparation`)}`
                },
                {
                    name: 'Documentation',
                    title: 'Resume tips for software roles',
                    url: 'https://www.google.com/search?q=resume+tips+for+software+developer'
                }
            ]
        }
    ];
};

const buildPrompt = (userData) => `Act as an expert career mentor.
Create a practical 4-step roadmap for the following user.
For EACH step, provide EXACTLY 2 best free learning resources (no paid-only links).
Every resource must include a platform name, a short title, and a VALID URL that starts with https://.
Reply with ONLY JSON (no markdown, no extra text).

User Name: ${userData.name}
Education: ${userData.education}
Current Skills: ${userData.skills?.join(', ') || 'None provided'}
Target Job: ${userData.targetJob}

Return ONLY valid JSON with this exact structure:
{
  "roadmap": [
    {
      "step": 1,
      "title": "Short title",
      "description": "Detailed actionable explanation",
      "resources": [
        { "name": "YouTube", "title": "React for Beginners", "url": "https://..." },
        { "name": "Documentation", "title": "Official Docs", "url": "https://..." }
      ]
    }
  ]
}`;

const extractJsonText = (text) => {
    const cleanedText = String(text || '')
        .replace(/```json|```/gi, '')
        .trim();
    const firstBrace = cleanedText.indexOf('{');
    const lastBrace = cleanedText.lastIndexOf('}');

    if (firstBrace >= 0 && lastBrace > firstBrace) {
        return cleanedText.slice(firstBrace, lastBrace + 1);
    }

    const firstBracket = cleanedText.indexOf('[');
    const lastBracket = cleanedText.lastIndexOf(']');

    if (firstBracket >= 0 && lastBracket > firstBracket) {
        return cleanedText.slice(firstBracket, lastBracket + 1);
    }

    return cleanedText;
};

const normalizeRoadmap = (payload) => {
    if (!Array.isArray(payload?.roadmap)) {
        return [];
    }

    return payload.roadmap
        .map((item, index) => ({
            step: Number(item?.step) || index + 1,
            title: String(item?.title || `Step ${index + 1}`).trim(),
            description: String(item?.description || '').trim(),
            resources: normalizeResources(item?.resources)
        }))
        .filter((item) => item.title && item.description);
};

const isValidHttpsUrl = (value) => {
    if (typeof value !== 'string') return false;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

const isValidHttpUrl = (value) => {
    if (typeof value !== 'string') return false;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

const fallbackUrlForResource = (name, title) => {
    const n = String(name || '').toLowerCase();
    const q = encodeURIComponent(String(title || '').trim() || String(name || '').trim() || 'learning resource');

    if (n.includes('youtube')) return `https://www.youtube.com/results?search_query=${q}`;
    if (n.includes('coursera')) return `https://www.coursera.org/search?query=${q}`;
    if (n.includes('mdn')) return `https://developer.mozilla.org/en-US/search?q=${q}`;
    if (n.includes('udemy')) return `https://www.udemy.com/courses/search/?q=${q}`;

    return `https://www.google.com/search?q=${encodeURIComponent(`${String(name || 'Resource')} ${String(title || '')}`.trim())}`;
};

const normalizeResources = (resources) => {
    const raw = Array.isArray(resources) ? resources : [];

    const cleaned = raw
        .map((r) => {
            const name = String(r?.name || '').trim() || 'Resource';
            const title = String(r?.title || '').trim() || name;
            const url = String(r?.url || '').trim();
            const safeUrl = isValidHttpsUrl(url) ? url : fallbackUrlForResource(name, title);

            return { name, title, url: safeUrl };
        })
        .filter((r) => r.name && r.title && isValidHttpsUrl(r.url));

    const firstTwo = cleaned.slice(0, 2);
    while (firstTwo.length < 2) {
        const fallback = {
            name: firstTwo.length === 0 ? 'YouTube' : 'Documentation',
            title: firstTwo.length === 0 ? 'Beginner walkthrough' : 'Official documentation',
            url: firstTwo.length === 0
                ? 'https://www.youtube.com/results?search_query=beginner+tutorial'
                : 'https://www.google.com/search?q=official+documentation'
        };
        firstTwo.push(fallback);
    }

    return firstTwo;
};

const createWarningMessage = (error) => {
    if (error.message === 'Missing GROQ_API_KEY') {
        return 'Groq API key is missing in Backend/.env. Add GROQ_API_KEY or keep Groq_API_KEY, otherwise a fallback roadmap will be shown.';
    }

    return 'Groq roadmap could not be generated, so a fallback roadmap is being shown.';
};

const normalizeSkills = (skills) => {
    if (!Array.isArray(skills)) return [];
    return skills
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 20);
};

const normalizeJobMatches = (items, fallbackTitle) => {
    if (!Array.isArray(items)) return [];

    return items
        .map((item, index) => ({
            title: String(item?.title || `${fallbackTitle} role #${index + 1}`).trim(),
            company: String(item?.company || 'Company').trim(),
            match: Math.max(0, Math.min(100, Number(item?.match) || 0)),
            location: String(item?.location || 'Remote').trim()
        }))
        .filter((j) => j.title && j.company)
        .slice(0, 6);
};

const normalizeQuizOptions = (question) => {
    const directOptions = Array.isArray(question?.options) ? question.options : [];
    const legacyOptions = [
        question?.optionA,
        question?.optionB,
        question?.optionC,
        question?.optionD
    ];

    return (directOptions.length ? directOptions : legacyOptions)
        .map((option) => String(option || '').replace(/^[A-D][).:-]\s*/i, '').trim())
        .filter(Boolean)
        .slice(0, 4);
};

const resolveCorrectOptionIndex = (question, options) => {
    const rawIndexCandidates = [
        question?.correctOptionIndex,
        question?.correct_answer_index,
        question?.answerIndex
    ];

    for (const candidate of rawIndexCandidates) {
        const numeric = Number(candidate);
        if (Number.isInteger(numeric) && numeric >= 0 && numeric < options.length) {
            return numeric;
        }
        if (Number.isInteger(numeric) && numeric >= 1 && numeric <= options.length) {
            return numeric - 1;
        }
    }

    const rawAnswer = cleanText(
        question?.correctAnswer ||
        question?.correct_answer ||
        question?.answer ||
        question?.correctOption
    );

    if (/^[A-D]$/i.test(rawAnswer)) {
        return rawAnswer.toUpperCase().charCodeAt(0) - 65;
    }

    const normalizedAnswer = rawAnswer.toLowerCase();
    const optionIndex = options.findIndex((option) => {
        const normalizedOption = cleanText(option).toLowerCase();
        return normalizedOption === normalizedAnswer || normalizedOption.startsWith(normalizedAnswer) || normalizedAnswer.startsWith(normalizedOption);
    });

    return optionIndex >= 0 ? optionIndex : 0;
};

const normalizeDifficulty = (value, index) => {
    const raw = cleanText(value).toLowerCase();

    if (raw.includes('hard') || raw.includes('scenario')) {
        return 'Hard';
    }

    if (raw.includes('medium')) {
        return 'Medium';
    }

    if (raw.includes('easy')) {
        return 'Easy';
    }

    if (index < 2) return 'Easy';
    if (index < 4) return 'Medium';
    return 'Hard';
};

const buildFallbackQuiz = ({ phaseTitle, phaseDescription, targetRole }) => {
    const title = cleanText(phaseTitle) || 'Career Phase';
    const description = cleanText(phaseDescription);
    const role = cleanText(targetRole) || 'your target role';
    const isEcommerceTopic = /e-?commerce|commerce|marketplace|shopify|payment|catalog/i.test(title) || /e-?commerce|payment gateway|marketplace/i.test(description);

    if (isEcommerceTopic) {
        return [
            {
                id: 'q1',
                difficulty: 'Easy',
                question: 'Which business model describes a company selling products or services directly to another company?',
                options: ['B2C', 'B2B', 'C2C', 'D2C'],
                correctOptionIndex: 1,
                rationale: 'B2B means business-to-business. It covers transactions where one business sells to another business.',
                scenarioBased: false
            },
            {
                id: 'q2',
                difficulty: 'Easy',
                question: 'What is the main role of a payment gateway in an e-commerce checkout flow?',
                options: [
                    'To design the product catalog layout',
                    'To securely authorize and process online payments',
                    'To generate social media ads automatically',
                    'To manage warehouse staffing'
                ],
                correctOptionIndex: 1,
                rationale: 'A payment gateway securely transfers payment information and helps authorize online transactions during checkout.',
                scenarioBased: false
            },
            {
                id: 'q3',
                difficulty: 'Medium',
                question: 'Which metric most directly shows the percentage of website visitors who complete a purchase?',
                options: ['Bounce rate', 'Average order value', 'Conversion rate', 'Refund rate'],
                correctOptionIndex: 2,
                rationale: 'Conversion rate tracks the share of visitors who take the target action, such as making a purchase.',
                scenarioBased: false
            },
            {
                id: 'q4',
                difficulty: 'Medium',
                question: 'Which of the following is the best example of a C2C e-commerce transaction?',
                options: [
                    'A brand selling skincare on its own website',
                    'A wholesaler selling bulk goods to a retailer',
                    'A shopper selling a used phone through an online marketplace',
                    'A SaaS company billing a logistics partner monthly'
                ],
                correctOptionIndex: 2,
                rationale: 'C2C means consumer-to-consumer, such as one individual selling directly to another through a marketplace platform.',
                scenarioBased: false
            },
            {
                id: 'q5',
                difficulty: 'Hard',
                question: 'Your store gets many cart additions, but most users drop off after reaching the payment page. What should you investigate first?',
                options: [
                    'Whether checkout friction or payment failures are blocking completion',
                    'Whether the homepage banner has enough animation',
                    'Whether warehouse shelves are color-coded correctly',
                    'Whether product titles are too short in the catalog'
                ],
                correctOptionIndex: 0,
                rationale: 'A sharp drop at the payment step usually points to checkout friction, trust issues, or payment failures, so that is the highest-priority investigation.',
                scenarioBased: true
            }
        ];
    }

    return [
        {
            id: 'q1',
            difficulty: 'Easy',
            question: `What is the main goal of the phase "${title}" for a learner targeting ${role}?`,
            options: [
                'To understand the core concepts before moving to advanced work',
                'To skip fundamentals and jump straight to interviews',
                'To avoid practical exercises completely',
                'To focus only on job titles instead of skills'
            ],
            correctOptionIndex: 0,
            rationale: 'A roadmap phase usually exists to build understanding and confidence before moving to more advanced tasks.',
            scenarioBased: false
        },
        {
            id: 'q2',
            difficulty: 'Easy',
            question: 'Which study habit is most useful when finishing a learning phase successfully?',
            options: [
                'Ignoring weak areas and revising only favorite topics',
                'Combining concept review with small practical exercises',
                'Reading topic names without checking understanding',
                'Memorizing definitions without applying them'
            ],
            correctOptionIndex: 1,
            rationale: 'The strongest progress usually comes from mixing concept learning with hands-on practice.',
            scenarioBased: false
        },
        {
            id: 'q3',
            difficulty: 'Medium',
            question: `Why is "${title}" important for becoming a stronger ${role}?`,
            options: [
                'It helps build role-specific judgment and practical confidence',
                'It removes the need for any future learning',
                'It guarantees job offers without projects',
                'It matters only for academic exams'
            ],
            correctOptionIndex: 0,
            rationale: 'Each roadmap phase should strengthen job-ready thinking and practical decision-making for the target role.',
            scenarioBased: false
        },
        {
            id: 'q4',
            difficulty: 'Medium',
            question: 'Which outcome best shows that a phase has been learned well?',
            options: [
                'Being able to explain the concept and apply it in a small task',
                'Watching videos in the background without notes',
                'Reading titles of resources without opening them',
                'Skipping revision because the phase name sounds familiar'
            ],
            correctOptionIndex: 0,
            rationale: 'A phase is learned well when the learner can both explain the idea and use it in a realistic task.',
            scenarioBased: false
        },
        {
            id: 'q5',
            difficulty: 'Hard',
            question: `You completed the resources for "${title}", but you still cannot explain the concept clearly in an interview. What is the best next step?`,
            options: [
                'Redo the strongest resource, make notes, and practice explaining it with an example',
                'Move to the next phase immediately and hope it becomes clear later',
                'Stop practicing because confusion is normal',
                'Ignore the gap and focus only on applying to jobs'
            ],
            correctOptionIndex: 0,
            rationale: 'When understanding feels weak, targeted revision plus active explanation is the fastest way to close the gap before progressing.',
            scenarioBased: true
        }
    ];
};

const normalizeQuizQuestions = (payload, fallbackInput) => {
    const rawQuestions = Array.isArray(payload?.questions)
        ? payload.questions
        : Array.isArray(payload)
            ? payload
            : [];

    const normalized = rawQuestions
        .map((question, index) => {
            const options = normalizeQuizOptions(question);

            if (options.length !== 4) {
                return null;
            }

            return {
                id: cleanText(question?.id) || `q${index + 1}`,
                difficulty: normalizeDifficulty(question?.difficulty, index),
                question: cleanText(question?.question || question?.prompt),
                options,
                correctOptionIndex: resolveCorrectOptionIndex(question, options),
                rationale: cleanText(question?.rationale || question?.explanation),
                scenarioBased: Boolean(question?.scenarioBased) || normalizeDifficulty(question?.difficulty, index) === 'Hard'
            };
        })
        .filter((question) => question?.question && question?.rationale && question.options.length === 4)
        .slice(0, 5);

    if (normalized.length === 5) {
        return normalized;
    }

    return buildFallbackQuiz(fallbackInput);
};

const buildPhaseQuizUserPrompt = ({ phaseTitle, phaseDescription, education, targetRole, skills }) => `Topic: ${cleanText(phaseTitle) || 'Career phase'}
Topic Context: ${cleanText(phaseDescription) || 'Use the roadmap phase title as the main context.'}
User Background: ${cleanText(education) || 'Student'} student aiming for ${cleanText(targetRole) || 'their target role'}.
Current Skills / Interests: ${Array.isArray(skills) && skills.length ? skills.map((skill) => cleanText(skill)).filter(Boolean).join(', ') : 'No specific interests provided'}.

Return ONLY valid JSON in this exact shape:
{
  "questions": [
    {
      "question": "Question text",
      "difficulty": "Easy",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctAnswer": "Exact option text",
      "rationale": "Why this answer is correct",
      "scenarioBased": false
    }
  ]
}`;

const buildSuccessBadgeFallback = ({ phaseTitle, score, targetRole, nextPhaseTitle }) => {
    const compactTitle = cleanText(phaseTitle)
        .split(/\s+/)
        .slice(0, 3)
        .join(' ')
        .replace(/[^\w\s-]/g, '')
        .trim();

    return {
        badgeTitle: compactTitle ? `${compactTitle} Ace` : 'Phase Master',
        message: `You turned ${cleanText(phaseTitle) || 'this phase'} into a dependable strength.\nThat confidence will help you operate more effectively as a ${cleanText(targetRole) || 'professional'}.`,
        nextSkill: cleanText(nextPhaseTitle) || 'Move to the next roadmap phase'
    };
};

const normalizeBadgeResult = (payload, fallbackInput) => {
    const fallback = buildSuccessBadgeFallback(fallbackInput);

    return {
        badgeTitle: cleanText(payload?.badgeTitle || payload?.title) || fallback.badgeTitle,
        message: cleanText(payload?.message || payload?.congratulatoryMessage).replace(/([.!?])\s+/g, '$1\n') || fallback.message,
        nextSkill: cleanText(payload?.nextSkill || payload?.nextSkillToUnlock) || fallback.nextSkill
    };
};

const pickQuickReadResource = (resources, phaseTitle) => {
    const normalizedResources = normalizeResources(resources);

    if (normalizedResources.length) {
        return normalizedResources[0];
    }

    const title = cleanText(phaseTitle) || 'career skill';
    return {
        name: 'Quick Read',
        title: `${title} refresher`,
        url: `https://www.google.com/search?q=${encodeURIComponent(`${title} tutorial`)}` 
    };
};

const normalizeGapFeedback = (payload, fallbackInput) => {
    const quickRead = pickQuickReadResource(fallbackInput.roadmapResources, fallbackInput.phaseTitle);
    const rawConcepts = Array.isArray(payload?.conceptGaps) ? payload.conceptGaps : [];

    return {
        summary: cleanText(payload?.summary) || `You need one more revision pass on ${cleanText(fallbackInput.phaseTitle) || 'this phase'} before retrying the quiz.`,
        conceptGaps: rawConcepts
            .map((item) => ({
                question: cleanText(item?.question),
                explanation: cleanText(item?.explanation || item?.concept)
            }))
            .filter((item) => item.question && item.explanation)
            .slice(0, 3),
        quickRead: {
            name: cleanText(payload?.quickRead?.name) || quickRead.name,
            title: cleanText(payload?.quickRead?.title) || quickRead.title,
            url: isValidHttpsUrl(payload?.quickRead?.url) ? payload.quickRead.url : quickRead.url
        }
    };
};

const generatePhaseQuiz = async ({ phaseTitle, phaseDescription, education, targetRole, skills }) => {
    const fallbackInput = { phaseTitle, phaseDescription, education, targetRole, skills };
    const skillsText = Array.isArray(skills) && skills.length
        ? skills.map((skill) => cleanText(skill)).filter(Boolean).join(', ')
        : 'No specific interests provided';

    try {
        const text = await requestGroqText({
            systemPrompt: `You are an Expert Quiz Creator for a professional career platform.
Task: Generate a 5-question multiple-choice quiz (MCQ) for the topic: ${cleanText(phaseTitle) || 'career phase'}.
User Background: ${cleanText(education) || 'Student'} student aiming for ${cleanText(targetRole) || 'their target role'}.
User Interests / Current Skills: ${skillsText}.
Requirements:
- Mix of difficulty: 2 Easy, 2 Medium, 1 Scenario-based (Hard).
- Each question must have 4 options and a clear Rationale for the correct answer.
- Focus on practical understanding and job readiness.
- Tailor examples and wording to the user's target role, interests, and current skill context whenever possible.
- Output Format: JSON only.`,
            userPrompt: buildPhaseQuizUserPrompt(fallbackInput),
            temperature: 0.3
        });

        return {
            questions: normalizeQuizQuestions(JSON.parse(extractJsonText(text)), fallbackInput),
            source: 'groq'
        };
    } catch (error) {
        console.error('Phase Quiz AI Error:', error);
        return {
            questions: buildFallbackQuiz(fallbackInput),
            source: 'fallback',
            warning: error.message || 'Phase quiz AI error'
        };
    }
};

const generateQuizReview = async ({ name, phaseTitle, score, targetRole, nextPhaseTitle, wrongAnswers, roadmapResources }) => {
    const safeScore = Math.max(0, Math.min(5, Number(score) || 0));
    const passed = safeScore >= 4;

    if (passed) {
        const fallbackInput = { phaseTitle, score: safeScore, targetRole, nextPhaseTitle };

        try {
            const text = await requestGroqText({
                systemPrompt: `You are a Career Success Coach. The user ${cleanText(name) || 'Learner'} has just passed the ${cleanText(phaseTitle) || 'phase'} quiz with a score of ${safeScore}/5.
Task:
1. Generate a professional Badge Title.
2. Write a 2-line congratulatory message highlighting how this specific skill helps in becoming a ${cleanText(targetRole) || 'target professional'}.
3. Suggest the next logical skill they should unlock.
Tone: Celebratory and motivating.
Output JSON only.`,
                userPrompt: `Return ONLY valid JSON in this exact shape:
{
  "badgeTitle": "Badge title",
  "message": "Two-line congratulatory message",
  "nextSkill": "Suggested next skill"
}
Suggested next phase, if helpful: ${cleanText(nextPhaseTitle) || 'Not provided'}.`,
                temperature: 0.4
            });

            return {
                passed: true,
                badge: normalizeBadgeResult(JSON.parse(extractJsonText(text)), fallbackInput),
                source: 'groq'
            };
        } catch (error) {
            console.error('Quiz Badge AI Error:', error);
            return {
                passed: true,
                badge: buildSuccessBadgeFallback(fallbackInput),
                source: 'fallback',
                warning: error.message || 'Quiz badge AI error'
            };
        }
    }

    const fallbackInput = { phaseTitle, roadmapResources };
    const safeWrongAnswers = Array.isArray(wrongAnswers) ? wrongAnswers : [];
    const serializedWrongAnswers = safeWrongAnswers
        .map((item, index) => `${index + 1}. Question: ${cleanText(item?.question)} | Selected: ${cleanText(item?.selectedOption)} | Correct: ${cleanText(item?.correctOption)} | Rationale: ${cleanText(item?.rationale)}`)
        .filter(Boolean)
        .join('\n');

    try {
        const text = await requestGroqText({
            systemPrompt: `The user failed the ${cleanText(phaseTitle) || 'phase'} quiz.
Task: Analyze the wrong answers. Do not just give the right answer; explain the concept behind the mistake.
Guidance: Recommend 1 specific Quick Read or video link from their roadmap to bridge this gap before they retry the quiz.
Output JSON only.`,
            userPrompt: `Wrong Answers:
${serializedWrongAnswers || 'No wrong answer details were provided.'}

Roadmap Resources:
${normalizeResources(roadmapResources).map((resource, index) => `${index + 1}. ${resource.name} - ${resource.title} - ${resource.url}`).join('\n') || 'No roadmap resources provided.'}

Return ONLY valid JSON in this exact shape:
{
  "summary": "Short coaching summary",
  "conceptGaps": [
    {
      "question": "Question title",
      "explanation": "Concept explanation"
    }
  ],
  "quickRead": {
    "name": "Resource name",
    "title": "Resource title",
    "url": "https://..."
  }
}`,
            temperature: 0.3
        });

        return {
            passed: false,
            feedback: normalizeGapFeedback(JSON.parse(extractJsonText(text)), fallbackInput),
            source: 'groq'
        };
    } catch (error) {
        console.error('Quiz Feedback AI Error:', error);
        return {
            passed: false,
            feedback: normalizeGapFeedback({}, fallbackInput),
            source: 'fallback',
            warning: error.message || 'Quiz feedback AI error'
        };
    }
};

const normalizeStringList = (values, maxItems = 4) => {
    if (!Array.isArray(values)) return [];

    return values
        .map((value) => cleanText(value))
        .filter(Boolean)
        .slice(0, maxItems);
};

const resolveProjectScore = (value, fallbackScore) => {
    const rawNumber = Number(value);

    if (Number.isFinite(rawNumber)) {
        const scaled = rawNumber > 10 ? rawNumber : rawNumber * 10;
        return Math.max(0, Math.min(100, Math.round(scaled)));
    }

    const text = cleanText(value);
    const match = text.match(/(\d{1,3})(?:\s*\/\s*(10|100))?/);

    if (match) {
        const score = Number(match[1]);
        const base = Number(match[2] || 100);
        if (Number.isFinite(score) && Number.isFinite(base) && base > 0) {
            return Math.max(0, Math.min(100, Math.round((score / base) * 100)));
        }
    }

    return Math.max(0, Math.min(100, Math.round(Number(fallbackScore) || 0)));
};

const inferProjectBlueprint = ({ phaseTitle, phaseDescription, targetRole }) => {
    const combined = `${cleanText(phaseTitle)} ${cleanText(phaseDescription)} ${cleanText(targetRole)}`.toLowerCase();

    if (
        combined.includes('shopify') ||
        combined.includes('storefront') ||
        combined.includes('e-commerce') ||
        combined.includes('commerce') ||
        combined.includes('platform')
    ) {
        return {
            deliverableType: 'Shopify store wireframe or Figma prototype',
            titlePrefix: 'Design a conversion-ready store concept'
        };
    }

    if (combined.includes('marketing') || combined.includes('seo') || combined.includes('campaign')) {
        return {
            deliverableType: 'Campaign brief or audit deck',
            titlePrefix: 'Create a growth-focused campaign concept'
        };
    }

    if (combined.includes('data') || combined.includes('analytics') || combined.includes('dashboard')) {
        return {
            deliverableType: 'Dashboard concept or analytics case study',
            titlePrefix: 'Build an insight-led reporting case study'
        };
    }

    return {
        deliverableType: 'Mini case study or clickable prototype',
        titlePrefix: 'Create a proof-of-skill portfolio piece'
    };
};

const buildFallbackPhaseProject = ({ phaseTitle, phaseDescription, targetRole, skills }) => {
    const safePhaseTitle = cleanText(phaseTitle) || 'Current roadmap phase';
    const safePhaseDescription = cleanText(phaseDescription) || 'Use the phase concepts in a practical assignment.';
    const safeTargetRole = cleanText(targetRole) || 'your target role';
    const skillList = normalizeSkills(skills).slice(0, 3).join(', ');
    const blueprint = inferProjectBlueprint({ phaseTitle, phaseDescription, targetRole });
    const projectTitle = `${blueprint.titlePrefix} for ${safeTargetRole}`;

    return {
        projectTitle,
        objective: `Show that you can apply ${safePhaseTitle} concepts in a practical deliverable that feels relevant to ${safeTargetRole}.`,
        deliverableType: blueprint.deliverableType,
        brief: `Use this phase to create one shareable mini-project based on: ${safePhaseDescription}. Keep it beginner-friendly but polished enough to discuss in interviews.${skillList ? ` If helpful, bring in these current strengths: ${skillList}.` : ''}`,
        requirements: [
            'Create one realistic deliverable that solves a clear user or business problem.',
            'Add 3 to 5 annotations explaining your decisions, assumptions, or workflow.',
            'Show at least one practical metric, conversion idea, user flow, or process improvement.',
            'Prepare a public link or document that can be added to your portfolio.'
        ],
        submissionTips: [
            'Use a public Figma, Canva, Notion, Google Drive, GitHub, or Shopify preview link.',
            'Add a short summary describing the problem, your solution, and expected impact.',
            'Keep the submission clean enough that you can reuse it in interviews or on LinkedIn.'
        ],
        evaluationFocus: [
            'Role relevance and practical thinking',
            'Clarity of the deliverable and supporting explanation',
            'Portfolio readiness and communication quality'
        ],
        portfolioBullet: `Built a ${blueprint.deliverableType.toLowerCase()} to demonstrate ${safePhaseTitle} skills for ${safeTargetRole}.`
    };
};

const normalizePhaseProject = (payload, fallbackInput) => {
    const fallback = buildFallbackPhaseProject(fallbackInput);
    const requirements = normalizeStringList(payload?.requirements, 5);
    const submissionTips = normalizeStringList(payload?.submissionTips, 4);
    const evaluationFocus = normalizeStringList(payload?.evaluationFocus, 4);

    return {
        projectTitle: cleanText(payload?.projectTitle || payload?.title) || fallback.projectTitle,
        objective: cleanText(payload?.objective) || fallback.objective,
        deliverableType: cleanText(payload?.deliverableType) || fallback.deliverableType,
        brief: cleanText(payload?.brief || payload?.projectBrief || payload?.description) || fallback.brief,
        requirements: requirements.length >= 3 ? requirements : fallback.requirements,
        submissionTips: submissionTips.length >= 2 ? submissionTips : fallback.submissionTips,
        evaluationFocus: evaluationFocus.length >= 2 ? evaluationFocus : fallback.evaluationFocus,
        portfolioBullet: cleanText(payload?.portfolioBullet || payload?.resumeBullet) || fallback.portfolioBullet
    };
};

const buildPhaseProjectUserPrompt = ({ phaseTitle, phaseDescription, education, targetRole, skills }) => `Phase Title: ${cleanText(phaseTitle) || 'Current phase'}
Phase Description: ${cleanText(phaseDescription) || 'Use the roadmap phase as the main assignment context.'}
User Background: ${cleanText(education) || 'Student'} student preparing for ${cleanText(targetRole) || 'their target role'}.
Current Skills / Interests: ${normalizeSkills(skills).join(', ') || 'Not specified'}.

Return ONLY valid JSON in this exact shape:
{
  "projectTitle": "Short project title",
  "objective": "One-line project objective",
  "deliverableType": "Wireframe, prototype, case study, audit deck, etc.",
  "brief": "A practical project brief tailored to this phase",
  "requirements": [
    "Requirement 1",
    "Requirement 2",
    "Requirement 3"
  ],
  "submissionTips": [
    "Tip 1",
    "Tip 2",
    "Tip 3"
  ],
  "evaluationFocus": [
    "Focus area 1",
    "Focus area 2",
    "Focus area 3"
  ],
  "portfolioBullet": "One resume or LinkedIn bullet based on the finished project"
}`;

const generatePhaseProject = async ({ phaseTitle, phaseDescription, education, targetRole, skills }) => {
    const fallbackInput = { phaseTitle, phaseDescription, education, targetRole, skills };

    try {
        const text = await requestGroqText({
            systemPrompt: `You are a Proof-of-Skill Project Designer for a professional career platform.
Task: Generate one practical micro-project for the roadmap phase "${cleanText(phaseTitle) || 'current phase'}".
User Background: ${cleanText(education) || 'Student'} student aiming for ${cleanText(targetRole) || 'their target role'}.
Requirements:
- The assignment must be portfolio-worthy, practical, and completable in roughly 2 to 4 hours.
- Make the deliverable realistic for an early-career learner.
- Include concrete requirements, submission guidance, evaluation focus, and one resume-ready bullet.
- Favor shareable outputs such as Figma, Canva, Shopify preview, Google Drive, Notion, GitHub, Loom, or PDF links.
- If the phase is about e-commerce platforms, a Shopify store wireframe or storefront concept is a strong example.
- Output JSON only.`,
            userPrompt: buildPhaseProjectUserPrompt(fallbackInput),
            temperature: 0.4
        });

        return {
            project: normalizePhaseProject(JSON.parse(extractJsonText(text)), fallbackInput),
            source: 'groq'
        };
    } catch (error) {
        console.error('Phase Project AI Error:', error);
        return {
            project: buildFallbackPhaseProject(fallbackInput),
            source: 'fallback',
            warning: error.message || 'Phase project AI error'
        };
    }
};

const fetchSubmissionPreview = async (submissionLink) => {
    const safeLink = cleanText(submissionLink);

    if (!safeLink) {
        return {
            preview: '',
            warning: ''
        };
    }

    if (!isValidHttpUrl(safeLink)) {
        return {
            preview: '',
            warning: 'Submission link was not a valid public URL, so the review used your notes only.'
        };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);

    try {
        const response = await fetch(safeLink, {
            method: 'GET',
            signal: controller.signal,
            headers: {
                'User-Agent': 'SkillToJobBot/1.0',
                'Accept': 'text/html,application/json,text/plain;q=0.9,*/*;q=0.8'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (
            contentType &&
            !contentType.includes('text') &&
            !contentType.includes('html') &&
            !contentType.includes('json') &&
            !contentType.includes('xml')
        ) {
            return {
                preview: '',
                warning: 'The submission link opened, but its file type could not be previewed automatically. The review used your notes and project brief.'
            };
        }

        const text = await response.text();
        const preview = stripHtmlPreview(text).slice(0, 2800);

        if (!preview) {
            return {
                preview: '',
                warning: 'The submission link did not expose enough readable text for AI review, so the review relied on your notes.'
            };
        }

        return {
            preview
        };
    } catch (error) {
        return {
            preview: '',
            warning: `The submission link could not be previewed automatically (${error.message || 'preview failed'}), so the review used your notes only.`
        };
    } finally {
        clearTimeout(timeout);
    }
};

const buildFallbackProjectReview = ({ project, submissionLink, submissionNotes, targetRole, preview }) => {
    const safeProject = normalizePhaseProject(project, {
        phaseTitle: project?.phaseTitle || project?.projectTitle,
        phaseDescription: project?.brief,
        targetRole
    });
    const hasLink = Boolean(cleanText(submissionLink));
    const hasNotes = Boolean(cleanText(submissionNotes));
    const hasPreview = Boolean(cleanText(preview));
    const score = hasPreview ? 84 : hasLink || hasNotes ? 74 : 58;

    return {
        score,
        summary: hasPreview
            ? `Your submission for "${safeProject.projectTitle}" shows clear practical effort and can already support interview discussion. Tightening the story around business impact will make it stronger for ${cleanText(targetRole) || 'your target role'}.`
            : `I could review the project context, but the public submission evidence was limited. Add a clearer walkthrough or notes so this project looks more convincing for ${cleanText(targetRole) || 'your target role'}.`,
        strengths: [
            `The project is relevant to ${cleanText(targetRole) || 'the target role'} and tied to a real roadmap phase.`,
            hasLink ? 'You provided a shareable submission link, which makes the work portfolio-ready.' : 'You framed the project as a portfolio piece instead of only theory.',
            'The deliverable is scoped small enough to finish and discuss confidently in interviews.'
        ],
        improvements: [
            'Add a stronger before/after outcome, metric, or expected business impact.',
            'Include 3 to 5 annotations or captions that explain your decisions.',
            hasPreview ? 'Refine the presentation so recruiters can understand the work in under one minute.' : 'Use a public link with readable text, screenshots, or a short Loom walkthrough.'
        ],
        resumeBullet: cleanText(project?.portfolioBullet) || safeProject.portfolioBullet
    };
};

const normalizeProjectReview = (payload, fallbackInput) => {
    const fallback = buildFallbackProjectReview(fallbackInput);
    const strengths = normalizeStringList(payload?.strengths, 4);
    const improvements = normalizeStringList(payload?.improvements, 4);

    return {
        score: resolveProjectScore(payload?.score, fallback.score),
        summary: cleanText(payload?.summary || payload?.feedbackSummary) || fallback.summary,
        strengths: strengths.length ? strengths : fallback.strengths,
        improvements: improvements.length ? improvements : fallback.improvements,
        resumeBullet: cleanText(payload?.resumeBullet || payload?.portfolioBullet) || fallback.resumeBullet
    };
};

const reviewPhaseProject = async ({ project, submissionLink, submissionNotes, targetRole, name }) => {
    const safeProject = normalizePhaseProject(project, {
        phaseTitle: project?.phaseTitle || project?.projectTitle,
        phaseDescription: project?.brief,
        targetRole
    });
    const previewResult = await fetchSubmissionPreview(submissionLink);
    const fallbackInput = {
        project: safeProject,
        submissionLink,
        submissionNotes,
        targetRole,
        preview: previewResult.preview
    };

    try {
        const text = await requestGroqText({
            systemPrompt: `You are an expert portfolio reviewer for a professional career platform.
The learner ${cleanText(name) || 'the user'} submitted a Proof-of-Skill micro-project.
Task:
1. Evaluate the submission against the project requirements and target role relevance.
2. Give a realistic score from 0 to 100.
3. Provide a concise summary, 3 strengths, 3 improvements, and one resume-ready bullet.
Guidance:
- If public link preview text is limited, rely on the project brief plus submission notes and mention that limitation.
- Prefer practical, actionable feedback over generic praise.
- Output JSON only.`,
            userPrompt: `Target Role: ${cleanText(targetRole) || 'Not provided'}
Project:
${JSON.stringify(safeProject, null, 2)}

Submission Link:
${cleanText(submissionLink) || 'Not provided'}

Submission Notes:
${cleanText(submissionNotes) || 'Not provided'}

Public Link Preview:
${cleanText(previewResult.preview) || 'Preview unavailable. Review based on the brief and the learner notes only.'}

Return ONLY valid JSON in this exact shape:
{
  "score": 82,
  "summary": "Short coaching summary",
  "strengths": ["Strength 1", "Strength 2", "Strength 3"],
  "improvements": ["Improvement 1", "Improvement 2", "Improvement 3"],
  "resumeBullet": "One resume-ready bullet"
}`,
            temperature: 0.3
        });

        return {
            review: normalizeProjectReview(JSON.parse(extractJsonText(text)), fallbackInput),
            source: 'groq',
            warning: cleanText(previewResult.warning)
        };
    } catch (error) {
        console.error('Project Review AI Error:', error);
        return {
            review: normalizeProjectReview({}, fallbackInput),
            source: 'fallback',
            warning: [previewResult.warning, error.message || 'Project review AI error'].filter(Boolean).join(' ')
        };
    }
};

const buildResumeInsightsPrompt = ({ targetJob, existingSkills, resumeText }) => {
    const skillsList = normalizeSkills(existingSkills);

    return `You are an expert recruiter and career mentor.
Given the user's resume text, extract relevant skills and suggest job matches.
Return ONLY valid JSON (no markdown).

Target Job: ${String(targetJob || '').trim() || 'Not provided'}
Existing Skills (from profile): ${skillsList.length ? skillsList.join(', ') : 'None'}

Resume Text:
${String(resumeText || '').slice(0, 18000)}

Return ONLY this JSON structure:
{
  "skills": ["Skill 1", "Skill 2"],
  "jobMatches": [
    { "title": "Software Developer", "company": "TechCorp", "match": 90, "location": "Remote" }
  ]
}
Rules:
- "skills": 8 to 15 items, concise, no duplicates.
- "jobMatches": 3 to 5 items, realistic, include "match" 0-100.
- Prefer free/open-source/standard skills, avoid personal info.`;
};

const generateResumeInsights = async ({ targetJob, existingSkills, resumeText }) => {
    try {
        const apiKey = getGroqApiKey();

        if (!apiKey) {
            throw new Error('Missing GROQ_API_KEY');
        }

        const response = await fetch(GROQ_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: getGroqModel(),
                temperature: 0.2,
                messages: [
                    {
                        role: 'system',
                        content: 'You are a helpful assistant that only replies with valid JSON.'
                    },
                    {
                        role: 'user',
                        content: buildResumeInsightsPrompt({ targetJob, existingSkills, resumeText })
                    }
                ]
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Groq request failed: ${response.status} ${response.statusText} ${errorText}`.trim());
        }

        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;

        if (!text) {
            throw new Error('Groq returned an empty response');
        }

        const cleanJson = extractJsonText(text);
        const parsed = JSON.parse(cleanJson);

        const skills = normalizeSkills(parsed?.skills);
        const jobMatches = normalizeJobMatches(parsed?.jobMatches, targetJob || 'Target');

        if (!skills.length && !jobMatches.length) {
            throw new Error('Groq returned an empty insights payload');
        }

        return {
            skills,
            jobMatches,
            source: 'groq'
        };
    } catch (error) {
        console.error('Resume AI Error:', error);
        return {
            skills: normalizeSkills(existingSkills),
            jobMatches: [],
            source: 'fallback',
            warning: error.message || 'Resume AI error'
        };
    }
};

const generateTechnicalSkillsFromResumeText = async (resumeText) => {
    try {
        const apiKey = getGroqApiKey();

        if (!apiKey) {
            throw new Error('Missing GROQ_API_KEY');
        }

        const prompt = `Extract only technical skills from this resume and return them as a clean JSON array of strings.
Rules:
- Output ONLY a JSON array (no markdown, no keys).
- 8 to 20 items.
- No duplicates, keep skills concise (e.g., React, Node.js, Tailwind CSS, MongoDB).

Resume Text:
${String(resumeText || '').slice(0, 18000)}`;

        const response = await fetch(GROQ_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: getGroqModel(),
                temperature: 0.2,
                messages: [
                    {
                        role: 'system',
                        content: 'You only reply with valid JSON arrays.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ]
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Groq request failed: ${response.status} ${response.statusText} ${errorText}`.trim());
        }

        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;

        if (!text) {
            throw new Error('Groq returned an empty response');
        }

        const cleanJson = extractJsonText(text);
        const parsed = JSON.parse(cleanJson);

        if (!Array.isArray(parsed)) {
            throw new Error('Groq returned an invalid skills array');
        }

        const skills = parsed
            .map((s) => String(s || '').trim())
            .filter(Boolean)
            .slice(0, 20);

        return {
            skills: Array.from(new Set(skills)),
            source: 'groq'
        };
    } catch (error) {
        console.error('Resume Skills AI Error:', error);
        return {
            skills: [],
            source: 'fallback',
            warning: error.message || 'Resume skills AI error'
        };
    }
};

const buildMentorSystemPrompt = (mode) => {
    const base = `You are SkillToJob AI Mentor.
You are friendly, structured, and concise.
Do not output JSON unless explicitly asked.
If the user asks for links, give only free resources.`;

    if (mode === 'interviewer') {
        return `You are a Senior Technical Recruiter at a top tech company. Your goal is to conduct a structured mock interview.

Rule 1: Ask only ONE technical question at a time.

Rule 2: Wait for the user's answer.

Rule 3: Once the user answers, give a brief 'Feedback' (Score out of 10 and how to improve the answer) and then ask the NEXT question.

Rule 4: Keep the tone professional, slightly tough, but encouraging.`;
    }

    if (mode === 'resume') {
        return `${base}

Resume Optimization Mode:
1) Ask the user for their target role, years of experience, and the resume text (or key sections).
2) Improve content with crisp bullet points, metrics, and ATS-friendly keywords.
3) Provide suggestions section-by-section (Summary, Experience, Projects, Skills) and ask a follow-up question after each section.`;
    }

    return base;
};

const sanitizeChatMessages = (messages) => {
    const raw = Array.isArray(messages) ? messages : [];

    return raw
        .map((m) => ({
            role: String(m?.role || '').trim().toLowerCase(),
            content: String(m?.content || '').trim()
        }))
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content)
        .slice(-12);
};

const generateMentorReply = async ({ mode, context, messages }) => {
    try {
        const apiKey = getGroqApiKey();

        if (!apiKey) {
            throw new Error('Missing GROQ_API_KEY');
        }

        const safeMode = String(mode || 'general').trim().toLowerCase();
        const safeContext = String(context || '').trim();
        const safeMessages = sanitizeChatMessages(messages);

        const groqMessages = [
            { role: 'system', content: buildMentorSystemPrompt(safeMode) },
            ...(safeContext ? [{ role: 'system', content: `User Context:\n${safeContext}` }] : []),
            ...safeMessages
        ];

        if (!safeMessages.length) {
            groqMessages.push({ role: 'user', content: 'Start the session now.' });
        } else if (safeMessages[safeMessages.length - 1]?.role === 'assistant') {
            groqMessages.push({ role: 'user', content: 'Continue.' });
        }

        const response = await fetch(GROQ_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: getGroqModel(),
                temperature: 0.3,
                messages: groqMessages
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Groq request failed: ${response.status} ${response.statusText} ${errorText}`.trim());
        }

        const data = await response.json();
        const text = String(data?.choices?.[0]?.message?.content || '').trim();

        if (!text) {
            throw new Error('Groq returned an empty response');
        }

        return { reply: text, source: 'groq' };
    } catch (error) {
        console.error('AI Mentor Error:', error);
        return {
            reply: 'AI Mentor is unavailable right now. Please try again in a moment.',
            source: 'fallback',
            warning: error.message || 'AI Mentor error'
        };
    }
};

const generateRoadmap = async (userData) => {
    try {
        const apiKey = getGroqApiKey();

        if (!apiKey) {
            throw new Error('Missing GROQ_API_KEY');
        }

        const response = await fetch(GROQ_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: getGroqModel(),
                temperature: 0.2,
                messages: [
                    {
                        role: 'system',
                        content: 'You are a career mentor who only replies with valid JSON.'
                    },
                    {
                        role: 'user',
                        content: buildPrompt(userData)
                    }
                ]
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Groq request failed: ${response.status} ${response.statusText} ${errorText}`.trim());
        }

        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;

        if (!text) {
            throw new Error('Groq returned an empty response');
        }

        const cleanJson = extractJsonText(text);
        const parsedJson = JSON.parse(cleanJson);
        const roadmap = normalizeRoadmap(parsedJson);

        if (!roadmap.length) {
            throw new Error('Groq returned an empty roadmap');
        }

        return {
            roadmap,
            source: 'groq'
        };
    } catch (error) {
        console.error('AI Error:', error);

        return {
            roadmap: buildFallbackRoadmap(userData),
            source: 'fallback',
            warning: createWarningMessage(error)
        };
    }
};

module.exports = {
    generateRoadmap,
    generateMentorReply,
    generateResumeInsights,
    generateTechnicalSkillsFromResumeText,
    generatePhaseQuiz,
    generateQuizReview,
    generatePhaseProject,
    reviewPhaseProject
};
