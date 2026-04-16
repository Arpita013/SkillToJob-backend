const JSEARCH_HOST = String(process.env.JSEARCH_RAPIDAPI_HOST || 'jsearch.p.rapidapi.com').trim();
const ADZUNA_API_URL = 'https://api.adzuna.com/v1/api/jobs';
const THE_MUSE_API_URL = 'https://www.themuse.com/api/public/jobs';
const ARBEITNOW_API_URL = 'https://www.arbeitnow.com/api/job-board-api';
const HIMALAYAS_API_URL = 'https://himalayas.app/jobs/api/search';
const THE_MUSE_PAGE_LIMIT = 3;
const ARBEITNOW_PAGE_LIMIT = 2;
const MIN_LOCATION_JOB_TARGET = 6;
const ADZUNA_CURRENCY_BY_COUNTRY = {
    in: 'INR',
    us: 'USD',
    gb: 'GBP',
    de: 'EUR'
};

const COUNTRY_METADATA = {
    in: {
        code: 'IN',
        name: 'India',
        aliases: ['india', 'in']
    },
    us: {
        code: 'US',
        name: 'United States',
        aliases: ['united states', 'usa', 'us', 'u.s.']
    },
    gb: {
        code: 'GB',
        name: 'United Kingdom',
        aliases: ['united kingdom', 'uk', 'great britain', 'england', 'scotland', 'wales']
    },
    de: {
        code: 'DE',
        name: 'Germany',
        aliases: ['germany', 'de', 'deutschland']
    }
};
const QUERY_GENERIC_TOKENS = new Set(['job', 'jobs', 'role', 'roles', 'position', 'positions', 'opening', 'openings']);
const COUNTRY_SPECIFICITY_WEIGHT = {
    none: 0,
    worldwide: 1,
    partial: 2,
    exact: 3
};

const cleanText = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const formatLabel = (value) =>
    cleanText(value)
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());

const stripHtml = (value) =>
    cleanText(
        String(value || '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&#x26;/gi, '&')
            .replace(/&#038;/gi, '&')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'")
    );

const normalizeForCompare = (value) => stripHtml(value).toLowerCase();

const clampInt = (value, min, max, fallback) => {
    const parsed = Number.parseInt(value, 10);

    if (!Number.isFinite(parsed)) {
        return fallback;
    }

    return Math.min(max, Math.max(min, parsed));
};

const uniqueValues = (values) => Array.from(new Set(values.map(cleanText).filter(Boolean)));

const parseDate = (value) => {
    const text = cleanText(value);
    if (!text) {
        return null;
    }

    if (/^\d{10}$/.test(text)) {
        const date = new Date(Number(text) * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    if (/^\d{13}$/.test(text)) {
        const date = new Date(Number(text));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
};

const buildPostedLabel = (value) => {
    const parsed = parseDate(value);

    if (!parsed) {
        return cleanText(value) || 'Recently posted';
    }

    const diffMs = Date.now() - parsed.getTime();

    if (diffMs < 0) {
        return parsed.toLocaleDateString('en-US');
    }

    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffHours < 24) {
        return diffHours <= 1 ? 'Posted today' : `${diffHours} hours ago`;
    }

    if (diffDays < 30) {
        return diffDays === 1 ? '1 day ago' : `${diffDays} days ago`;
    }

    return parsed.toLocaleDateString('en-US');
};

const isWithinDateFilter = (value, filter) => {
    const normalizedFilter = cleanText(filter || 'all').toLowerCase();

    if (!normalizedFilter || normalizedFilter === 'all') {
        return true;
    }

    const parsed = parseDate(value);
    if (!parsed) {
        return true;
    }

    const diffMs = Date.now() - parsed.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);

    if (normalizedFilter === 'today') {
        return diffDays <= 1;
    }

    if (normalizedFilter === '3days') {
        return diffDays <= 3;
    }

    if (normalizedFilter === 'week') {
        return diffDays <= 7;
    }

    if (normalizedFilter === 'month') {
        return diffDays <= 30;
    }

    return true;
};

const formatCurrency = (amount, currency) => {
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount)) {
        return '';
    }

    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: cleanText(currency || 'USD') || 'USD',
            maximumFractionDigits: 0
        }).format(numericAmount);
    } catch {
        return `${numericAmount.toLocaleString('en-US')} ${cleanText(currency || 'USD') || 'USD'}`;
    }
};

const summarizeDescription = (value, maxLength = 200) => {
    const text = stripHtml(value);

    if (!text) {
        return '';
    }

    if (text.length <= maxLength) {
        return text;
    }

    return `${text.slice(0, maxLength - 3).trimEnd()}...`;
};

const inferRemoteMode = (...values) => {
    const text = values.map(normalizeForCompare).join(' ');

    if (text.includes('hybrid')) {
        return 'hybrid';
    }

    if (
        text.includes('remote') ||
        text.includes('work from home') ||
        text.includes('wfh') ||
        text.includes('anywhere')
    ) {
        return 'remote';
    }

    return 'onsite';
};

const getQueryTokens = (query) =>
    normalizeForCompare(query)
        .replace(/\bjobs?\b/g, ' ')
        .split(/\s+/)
        .filter((token) => token.length > 2);

const getCountryMeta = (country) => COUNTRY_METADATA[cleanText(country).toLowerCase()] || null;

const getCountryAliases = (country) => {
    const meta = getCountryMeta(country);
    return meta ? meta.aliases : [];
};

const detectCountryMatch = (text, country) => {
    const normalizedText = normalizeForCompare(text);
    return getCountryAliases(country).some((alias) => normalizedText.includes(alias));
};

const buildQueryProfile = (query) => {
    const normalizedQuery = normalizeForCompare(query);
    const tokens = normalizedQuery
        .split(/\s+/)
        .filter((token) => token.length > 2 && !QUERY_GENERIC_TOKENS.has(token));
    const strictKeywords = [];
    const preferenceKeywords = [];
    const exclusionKeywords = [];

    if (normalizedQuery.includes('e-commerce') || normalizedQuery.includes('ecommerce') || normalizedQuery.includes('commerce')) {
        strictKeywords.push('e-commerce', 'ecommerce', 'commerce', 'marketplace', 'shopify', 'magento', 'amazon', 'flipkart', 'catalog');
    }

    if (normalizedQuery.includes('business') && strictKeywords.length) {
        preferenceKeywords.push('business', 'manager', 'specialist', 'executive', 'associate', 'operations', 'marketing', 'product', 'merchandising', 'brand', 'growth');
        exclusionKeywords.push('professor', 'faculty', 'lecturer', 'teacher', 'academic');
    }

    return {
        normalizedQuery,
        tokens,
        strictKeywords: uniqueValues(strictKeywords),
        preferenceKeywords: uniqueValues(preferenceKeywords),
        exclusionKeywords: uniqueValues(exclusionKeywords)
    };
};

const getCountrySpecificity = (job, country) => {
    const selectedCountry = cleanText(country).toLowerCase();

    if (!selectedCountry) {
        return 'none';
    }

    if (Array.isArray(job.countryCodes) && job.countryCodes.includes(selectedCountry)) {
        return job.countryCodes.length === 1 ? 'exact' : 'partial';
    }

    if (Array.isArray(job.countryNames) && job.countryNames.some((name) => detectCountryMatch(name, selectedCountry))) {
        return job.countryNames.length === 1 ? 'exact' : 'partial';
    }

    if (job.worldwide === true) {
        return 'worldwide';
    }

    if (job.location && detectCountryMatch(job.location, selectedCountry)) {
        return 'partial';
    }

    return 'none';
};

const countTokenMatches = (text, tokens) => tokens.filter((token) => text.includes(token)).length;

const buildGoogleSearchUrl = (title, company, location) => {
    const query = [cleanText(title), cleanText(company), cleanText(location), 'job apply']
        .filter(Boolean)
        .join(' ');

    return `https://www.google.com/search?q=${encodeURIComponent(query || 'job apply')}`;
};

const buildSearchableText = (job) =>
    [
        job.title,
        job.company,
        job.location,
        job.description,
        job.employmentType,
        ...(Array.isArray(job.tags) ? job.tags : [])
    ]
        .map(normalizeForCompare)
        .filter(Boolean)
        .join(' ');

const matchesKeyword = (job, filters) => {
    const profile = buildQueryProfile(filters.query);
    const tokens = profile.tokens;
    const titleText = normalizeForCompare(job.title);

    if (!tokens.length) {
        return true;
    }

    const queryText = profile.normalizedQuery;
    const searchableText = job.searchableText || buildSearchableText(job);

    if (profile.exclusionKeywords.length && profile.exclusionKeywords.some((keyword) => titleText.includes(keyword))) {
        return false;
    }

    if (queryText && searchableText.includes(queryText)) {
        return true;
    }

    if (profile.strictKeywords.length) {
        return profile.strictKeywords.some((keyword) => searchableText.includes(normalizeForCompare(keyword)));
    }

    const minimumMatches = tokens.length === 1 ? 1 : Math.min(tokens.length, 2);
    return countTokenMatches(searchableText, tokens) >= minimumMatches;
};

const matchesLocation = (job, filters) => {
    const locationFilter = normalizeForCompare(filters.location);

    if (!locationFilter) {
        return true;
    }

    const searchableText = job.searchableText || buildSearchableText(job);
    if (searchableText.includes(locationFilter)) {
        return true;
    }

    return job.locationFallback === true;
};

const matchesCountry = (job, filters) => {
    const selectedCountry = cleanText(filters.country).toLowerCase();

    if (!selectedCountry) {
        return true;
    }

    if (Array.isArray(job.countryCodes) && job.countryCodes.length > 0) {
        return job.countryCodes.includes(selectedCountry);
    }

    if (job.worldwide === true) {
        return true;
    }

    if (Array.isArray(job.countryNames) && job.countryNames.length > 0) {
        return job.countryNames.some((name) => detectCountryMatch(name, selectedCountry));
    }

    if (job.location) {
        return detectCountryMatch(job.location, selectedCountry);
    }

    return !selectedCountry;
};

const matchesRemoteMode = (job, filters) => {
    const desiredMode = cleanText(filters.remote || 'all').toLowerCase();

    if (!desiredMode || desiredMode === 'all') {
        return true;
    }

    if (desiredMode === 'remote') {
        return job.remoteMode === 'remote';
    }

    if (desiredMode === 'hybrid') {
        return job.remoteMode === 'hybrid';
    }

    if (desiredMode === 'onsite') {
        return job.remoteMode === 'onsite';
    }

    return true;
};

const computeMatchScore = (job, filters) => {
    const profile = buildQueryProfile(filters.query);
    const tokens = profile.tokens;
    const titleText = normalizeForCompare(job.title);
    const searchableText = job.searchableText || buildSearchableText(job);

    let score = 66;

    if (!tokens.length) {
        score += 8;
    } else {
        score += Math.min(18, countTokenMatches(titleText, tokens) * 7);
        score += Math.min(10, countTokenMatches(searchableText, tokens) * 2);
    }

    if (profile.strictKeywords.length) {
        if (profile.strictKeywords.some((keyword) => titleText.includes(normalizeForCompare(keyword)))) {
            score += 12;
        } else if (profile.strictKeywords.some((keyword) => searchableText.includes(normalizeForCompare(keyword)))) {
            score += 6;
        }
    }

    if (profile.preferenceKeywords.length) {
        if (profile.preferenceKeywords.some((keyword) => titleText.includes(normalizeForCompare(keyword)))) {
            score += 5;
        } else if (profile.preferenceKeywords.some((keyword) => searchableText.includes(normalizeForCompare(keyword)))) {
            score += 2;
        }

        if (/\b(engineer|developer|backend|architect|consultant)\b/.test(titleText)) {
            score -= 6;
        }
    }

    if (filters.location && normalizeForCompare(job.location).includes(normalizeForCompare(filters.location))) {
        score += 6;
    }

    const countrySpecificity = getCountrySpecificity(job, filters.country);
    score += COUNTRY_SPECIFICITY_WEIGHT[countrySpecificity] * 3;

    if (filters.remote === 'remote' && job.remoteMode === 'remote') {
        score += 4;
    }

    if (filters.remote === 'hybrid' && job.remoteMode === 'hybrid') {
        score += 4;
    }

    if (filters.remote === 'onsite' && job.remoteMode === 'onsite') {
        score += 4;
    }

    if (job.url) {
        score += 2;
    }

    return Math.max(60, Math.min(98, score));
};

const finalizeJobs = (jobs, filters, limit = 12) =>
    jobs
        .filter((job) => matchesKeyword(job, filters))
        .filter((job) => matchesLocation(job, filters))
        .filter((job) => matchesCountry(job, filters))
        .filter((job) => matchesRemoteMode(job, filters))
        .filter((job) => isWithinDateFilter(job.postedAtRaw, filters.datePosted))
        .map((job) => ({
            ...job,
            match: computeMatchScore(job, filters),
            countrySpecificity: getCountrySpecificity(job, filters.country)
        }))
        .sort((a, b) => {
            const dateA = parseDate(a.postedAtRaw)?.getTime() || 0;
            const dateB = parseDate(b.postedAtRaw)?.getTime() || 0;
            const specificityA = COUNTRY_SPECIFICITY_WEIGHT[a.countrySpecificity] || 0;
            const specificityB = COUNTRY_SPECIFICITY_WEIGHT[b.countrySpecificity] || 0;

            if (b.match !== a.match) {
                return b.match - a.match;
            }

            if (specificityB !== specificityA) {
                return specificityB - specificityA;
            }

            return dateB - dateA;
        })
        .slice(0, limit)
        .map((job) => ({
            id: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            match: job.match,
            employmentType: job.employmentType,
            salary: job.salary,
            postedAt: job.postedAt,
            description: job.description,
            url: job.url,
            source: job.source
        }));

const dedupeJobs = (jobs) => {
    const seen = new Set();

    return jobs.filter((job) => {
        const key = cleanText(job.url) || cleanText(job.id) || `${cleanText(job.title)}|${cleanText(job.company)}|${cleanText(job.location)}`;

        if (!key || seen.has(key)) {
            return false;
        }

        seen.add(key);
        return true;
    });
};

const fetchJson = async (url, options = {}) => {
    const response = await fetch(url, options);
    const contentType = String(response.headers.get('content-type') || '');

    if (!contentType.includes('application/json')) {
        const text = await response.text();
        throw new Error(`Unexpected JSON response from ${url}: ${text.slice(0, 140)}`);
    }

    const payload = await response.json();
    return { response, payload };
};

const buildJSearchQuery = (query, location) => {
    const baseQuery = cleanText(query) || 'developer';
    const withJobs = /\bjobs?\b/i.test(baseQuery) ? baseQuery : `${baseQuery} jobs`;
    const resolvedLocation = cleanText(location);

    return resolvedLocation ? `${withJobs} in ${resolvedLocation}` : withJobs;
};

const buildLocation = (job) => {
    if (job?.job_is_remote) {
        return 'Remote';
    }

    const parts = [job?.job_city, job?.job_state, job?.job_country]
        .map(cleanText)
        .filter(Boolean);

    if (parts.length) {
        return parts.join(', ');
    }

    return cleanText(job?.job_location) || 'Location not specified';
};

const buildEmploymentType = (job) => {
    const values = Array.isArray(job?.job_employment_types)
        ? job.job_employment_types
        : [job?.job_employment_type];

    return values
        .map(cleanText)
        .filter(Boolean)
        .join(', ');
};

const buildSalaryText = (job) => {
    const minSalary = Number(job?.job_min_salary);
    const maxSalary = Number(job?.job_max_salary);
    const currency = cleanText(job?.job_salary_currency || 'USD') || 'USD';
    const period = cleanText(job?.job_salary_period);
    const suffix = period ? ` / ${period}` : '';

    if (Number.isFinite(minSalary) && Number.isFinite(maxSalary)) {
        return `${formatCurrency(minSalary, currency)} - ${formatCurrency(maxSalary, currency)}${suffix}`;
    }

    if (Number.isFinite(minSalary)) {
        return `${formatCurrency(minSalary, currency)}${suffix}`;
    }

    return cleanText(job?.job_salary) || '';
};

const resolveAdzunaCountryPath = (country) => {
    const normalizedCountry = cleanText(country).toLowerCase();

    if (normalizedCountry && COUNTRY_METADATA[normalizedCountry]) {
        return normalizedCountry;
    }

    const envCountry = cleanText(process.env.ADZUNA_DEFAULT_COUNTRY || 'in').toLowerCase();
    return COUNTRY_METADATA[envCountry] ? envCountry : 'in';
};

const getAdzunaMaxDays = (datePosted) => {
    const normalizedDate = cleanText(datePosted || 'all').toLowerCase();

    if (normalizedDate === 'today') {
        return '1';
    }

    if (normalizedDate === '3days') {
        return '3';
    }

    if (normalizedDate === 'week') {
        return '7';
    }

    if (normalizedDate === 'month') {
        return '30';
    }

    return '';
};

const buildAdzunaEmploymentType = (job) =>
    uniqueValues([
        formatLabel(job?.contract_time),
        formatLabel(job?.contract_type)
    ]).join(', ');

const buildAdzunaSalary = (job, countryPath) => {
    const minSalary = Number(job?.salary_min);
    const maxSalary = Number(job?.salary_max);
    const currency = ADZUNA_CURRENCY_BY_COUNTRY[countryPath] || 'USD';

    if (Number.isFinite(minSalary) && Number.isFinite(maxSalary) && minSalary > 0 && maxSalary > 0) {
        return `${formatCurrency(minSalary, currency)} - ${formatCurrency(maxSalary, currency)}`;
    }

    if (Number.isFinite(minSalary) && minSalary > 0) {
        return formatCurrency(minSalary, currency);
    }

    if (Number.isFinite(maxSalary) && maxSalary > 0) {
        return formatCurrency(maxSalary, currency);
    }

    return '';
};

const normalizeAdzunaJob = (job, index, filters) => {
    const title = cleanText(job?.title) || 'Open Role';
    const company = cleanText(job?.company?.display_name) || 'Hiring Company';
    const location = cleanText(job?.location?.display_name) || cleanText(job?.location?.area?.join(', ')) || 'Location not specified';
    const description = summarizeDescription(job?.description);
    const employmentType = buildAdzunaEmploymentType(job);
    const selectedCountry = resolveAdzunaCountryPath(filters.country);
    const category = cleanText(job?.category?.label);
    const tags = uniqueValues([category, employmentType]);

    return {
        id: cleanText(job?.id) || cleanText(job?.adref) || `adzuna-${index + 1}`,
        title,
        company,
        location,
        employmentType,
        salary: buildAdzunaSalary(job, selectedCountry),
        postedAt: buildPostedLabel(job?.created),
        postedAtRaw: cleanText(job?.created),
        description,
        url: cleanText(job?.redirect_url) || buildGoogleSearchUrl(title, company, location),
        remoteMode: inferRemoteMode(location, employmentType, description, title),
        countryCodes: uniqueValues([selectedCountry]),
        countryNames: uniqueValues([COUNTRY_METADATA[selectedCountry]?.name || cleanText(filters.country)]),
        worldwide: false,
        source: 'Adzuna',
        searchableText: '',
        tags,
        locationFallback: false
    };
};

const buildAdzunaNotice = (filters) => {
    const location = cleanText(filters.location);
    const countryName = COUNTRY_METADATA[resolveAdzunaCountryPath(filters.country)]?.name || 'your selected country';

    if (!location) {
        return '';
    }

    return `Very few live jobs were found in ${location}, so nearby, country-wide, and remote roles across ${countryName} are also being shown.`;
};

const fetchAdzunaPage = async (filters, locationOverride = null) => {
    const appId = cleanText(process.env.ADZUNA_APP_ID);
    const appKey = cleanText(process.env.ADZUNA_APP_KEY);

    if (!appId || !appKey) {
        throw new Error('Adzuna credentials are missing in backend .env.');
    }

    const countryPath = resolveAdzunaCountryPath(filters.country);
    const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        results_per_page: String(Math.max(24, clampInt(filters.numPages, 1, 5, 1) * 24)),
        what: cleanText(filters.query) || 'developer',
        'content-type': 'application/json',
        sort_by: 'date'
    });

    const resolvedLocation = locationOverride === null ? cleanText(filters.location) : cleanText(locationOverride);
    if (resolvedLocation) {
        params.set('where', resolvedLocation);
    }

    const maxDaysOld = getAdzunaMaxDays(filters.datePosted);
    if (maxDaysOld) {
        params.set('max_days_old', maxDaysOld);
    }

    const { response, payload } = await fetchJson(
        `${ADZUNA_API_URL}/${countryPath}/search/${clampInt(filters.page, 1, 50, 1)}?${params.toString()}`
    );

    if (!response.ok) {
        const message =
            cleanText(payload?.message) ||
            cleanText(payload?.error) ||
            `Adzuna request failed with status ${response.status}.`;

        throw new Error(message);
    }

    return (Array.isArray(payload?.results) ? payload.results : [])
        .map((job, index) => normalizeAdzunaJob(job, index, filters))
        .map((job) => ({
            ...job,
            searchableText: buildSearchableText(job)
        }));
};

const fetchAdzunaJobs = async (filters) => {
    const exactJobs = await fetchAdzunaPage(filters);
    const exactRankedJobs = finalizeJobs(dedupeJobs(exactJobs), filters, MIN_LOCATION_JOB_TARGET);

    if (!cleanText(filters.location) || exactRankedJobs.length >= MIN_LOCATION_JOB_TARGET) {
        return {
            jobs: exactJobs,
            warning: ''
        };
    }

    const broaderJobs = await fetchAdzunaPage({ ...filters, location: '' }, '');
    const mergedJobs = dedupeJobs([
        ...exactJobs,
        ...broaderJobs.map((job) => ({
            ...job,
            locationFallback: true
        }))
    ]);

    return {
        jobs: mergedJobs,
        warning: buildAdzunaNotice(filters)
    };
};

const normalizeJSearchJob = (job, index) => {
    const title = cleanText(job?.job_title) || 'Software Role';
    const company = cleanText(job?.employer_name) || 'Hiring Company';
    const location = buildLocation(job);
    const employmentType = buildEmploymentType(job);
    const description = summarizeDescription(job?.job_description);

    return {
        id: cleanText(job?.job_id) || `jsearch-${index + 1}`,
        title,
        company,
        location,
        employmentType,
        salary: buildSalaryText(job),
        postedAt: buildPostedLabel(job?.job_posted_at_datetime_utc || job?.job_posted_human_readable),
        postedAtRaw: cleanText(job?.job_posted_at_datetime_utc) || cleanText(job?.job_posted_human_readable),
        description,
        url:
            cleanText(job?.job_apply_link) ||
            cleanText(job?.job_google_link) ||
            buildGoogleSearchUrl(title, company, location),
        remoteMode: job?.job_is_remote ? 'remote' : inferRemoteMode(location, employmentType, description, title),
        countryCodes: uniqueValues([cleanText(job?.job_country).toLowerCase()]),
        countryNames: uniqueValues([cleanText(job?.job_country)]),
        worldwide: false,
        source: 'JSearch',
        searchableText: '',
        tags: []
    };
};

const fetchJSearchJobs = async (filters) => {
    const apiKey = cleanText(process.env.JSEARCH_RAPIDAPI_KEY);

    if (!apiKey) {
        throw new Error('JSearch RapidAPI key is missing in backend .env.');
    }

    if (typeof fetch !== 'function') {
        throw new Error('Global fetch is not available in this Node runtime.');
    }

    const params = new URLSearchParams({
        query: buildJSearchQuery(filters.query, filters.location),
        page: String(clampInt(filters.page, 1, 10, 1)),
        num_pages: String(clampInt(filters.numPages, 1, 10, 1)),
        date_posted: cleanText(filters.datePosted || 'all') || 'all'
    });

    const resolvedCountry = cleanText(filters.country || process.env.JSEARCH_DEFAULT_COUNTRY);
    if (resolvedCountry) {
        params.set('country', resolvedCountry.toLowerCase());
    }

    const { response, payload } = await fetchJson(`https://${JSEARCH_HOST}/search?${params.toString()}`, {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
            'x-rapidapi-host': JSEARCH_HOST,
            'x-rapidapi-key': apiKey
        }
    });

    if (!response.ok) {
        const message =
            cleanText(payload?.message) ||
            cleanText(payload?.detail) ||
            `JSearch request failed with status ${response.status}.`;

        throw new Error(message);
    }

    return (Array.isArray(payload?.data) ? payload.data : [])
        .map((job, index) => normalizeJSearchJob(job, index))
        .map((job) => ({
            ...job,
            searchableText: buildSearchableText(job)
        }));
};

const normalizeMuseJob = (job, index) => {
    const title = cleanText(job?.name) || 'Open Role';
    const company = cleanText(job?.company?.name) || 'Hiring Company';
    const location = uniqueValues(
        (Array.isArray(job?.locations) ? job.locations : []).map((entry) => entry?.name)
    ).join(', ') || 'Location not specified';
    const employmentType = uniqueValues([
        job?.type,
        ...((Array.isArray(job?.levels) ? job.levels : []).map((entry) => entry?.name))
    ]).join(', ');
    const description = summarizeDescription(job?.contents);
    const tags = uniqueValues([
        ...((Array.isArray(job?.categories) ? job.categories : []).map((entry) => entry?.name)),
        ...((Array.isArray(job?.tags) ? job.tags : []).map((entry) => entry?.name))
    ]);

    return {
        id: cleanText(job?.id) || `themuse-${index + 1}`,
        title,
        company,
        location,
        employmentType,
        salary: '',
        postedAt: buildPostedLabel(job?.publication_date),
        postedAtRaw: cleanText(job?.publication_date),
        description,
        url: cleanText(job?.refs?.landing_page) || buildGoogleSearchUrl(title, company, location),
        remoteMode: inferRemoteMode(location, employmentType, description, title, tags.join(' ')),
        countryCodes: [],
        countryNames: [],
        worldwide: false,
        source: 'The Muse',
        searchableText: '',
        tags
    };
};

const fetchTheMuseJobs = async () => {
    const pageRequests = Array.from({ length: THE_MUSE_PAGE_LIMIT }, (_, index) =>
        fetchJson(`${THE_MUSE_API_URL}?page=${index + 1}`)
    );

    const results = await Promise.allSettled(pageRequests);

    return results
        .filter((result) => result.status === 'fulfilled')
        .flatMap((result) => result.value.payload?.results || [])
        .map((job, index) => normalizeMuseJob(job, index))
        .map((job) => ({
            ...job,
            searchableText: buildSearchableText(job)
        }));
};

const normalizeArbeitnowJob = (job, index) => {
    const title = cleanText(job?.title) || 'Open Role';
    const company = cleanText(job?.company_name) || 'Hiring Company';
    const location = cleanText(job?.location) || (job?.remote ? 'Remote' : 'Location not specified');
    const employmentType = uniqueValues(job?.job_types || []).join(', ');
    const description = summarizeDescription(job?.description);
    const tags = uniqueValues(job?.tags || []);

    return {
        id: cleanText(job?.slug) || `arbeitnow-${index + 1}`,
        title,
        company,
        location,
        employmentType,
        salary: '',
        postedAt: buildPostedLabel(job?.created_at),
        postedAtRaw: cleanText(job?.created_at),
        description,
        url: cleanText(job?.url) || buildGoogleSearchUrl(title, company, location),
        remoteMode: job?.remote ? 'remote' : inferRemoteMode(location, employmentType, description, title, tags.join(' ')),
        countryCodes: [],
        countryNames: [],
        worldwide: Boolean(job?.remote),
        source: 'Arbeitnow',
        searchableText: '',
        tags
    };
};

const fetchArbeitnowJobs = async () => {
    const pageRequests = Array.from({ length: ARBEITNOW_PAGE_LIMIT }, (_, index) =>
        fetchJson(`${ARBEITNOW_API_URL}?page=${index + 1}`)
    );

    const results = await Promise.allSettled(pageRequests);

    return results
        .filter((result) => result.status === 'fulfilled')
        .flatMap((result) => result.value.payload?.data || [])
        .map((job, index) => normalizeArbeitnowJob(job, index))
        .map((job) => ({
            ...job,
            searchableText: buildSearchableText(job)
        }));
};

const normalizeHimalayasJob = (job, index, filters) => {
    const title = cleanText(job?.title) || 'Open Role';
    const company = cleanText(job?.companyName) || 'Hiring Company';
    const locationRestrictions = Array.isArray(job?.locationRestrictions) ? job.locationRestrictions : [];
    const countryNames = uniqueValues(locationRestrictions.map((entry) => cleanText(entry)));
    const countryCodes = uniqueValues(
        countryNames
            .map((name) =>
                Object.entries(COUNTRY_METADATA).find(([, meta]) =>
                    meta.aliases.some((alias) => normalizeForCompare(name).includes(alias))
                )?.[0] || ''
            )
            .filter(Boolean)
    );
    const worldwide = countryNames.length === 0;
    const location = worldwide
        ? 'Remote'
        : countryNames.join(', ');
    const employmentType = uniqueValues([
        cleanText(job?.employmentType),
        ...((Array.isArray(job?.seniority) ? job.seniority : []).map((entry) => cleanText(entry)))
    ]).join(', ');
    const salary =
        Number(job?.minSalary) > 0 && Number(job?.maxSalary) > 0
            ? `${formatCurrency(job.minSalary, job.currency)} - ${formatCurrency(job.maxSalary, job.currency)}`
            : Number(job?.minSalary) > 0
                ? formatCurrency(job.minSalary, job.currency)
                : '';
    const description = summarizeDescription(job?.excerpt || job?.description);
    const tags = uniqueValues([
        ...((Array.isArray(job?.categories) ? job.categories : []).map((entry) => cleanText(entry))),
        ...((Array.isArray(job?.parentCategories) ? job.parentCategories : []).map((entry) => cleanText(entry)))
    ]);

    return {
        id: cleanText(job?.guid) || `himalayas-${index + 1}`,
        title,
        company,
        location,
        employmentType,
        salary,
        postedAt: buildPostedLabel(job?.pubDate),
        postedAtRaw: cleanText(job?.pubDate),
        description,
        url: cleanText(job?.applicationLink) || buildGoogleSearchUrl(title, company, location),
        remoteMode: 'remote',
        countryCodes,
        countryNames,
        worldwide,
        source: 'Himalayas',
        searchableText: '',
        tags
    };
};

const fetchHimalayasJobs = async (filters) => {
    const countryMeta = getCountryMeta(filters.country);
    const params = new URLSearchParams({
        q: cleanText(filters.query) || 'developer',
        page: String(clampInt(filters.page, 1, 10, 1)),
        sort: 'recent'
    });

    if (countryMeta?.code) {
        params.set('country', countryMeta.code);
    }

    if (filters.remote === 'remote') {
        params.set('exclude_worldwide', 'false');
    }

    const { payload } = await fetchJson(`${HIMALAYAS_API_URL}?${params.toString()}`);

    return (Array.isArray(payload?.jobs) ? payload.jobs : [])
        .map((job, index) => normalizeHimalayasJob(job, index, filters))
        .map((job) => ({
            ...job,
            searchableText: buildSearchableText(job)
        }));
};

const resolveFilters = ({ query, page = 1, numPages = 1, country = 'in', datePosted = 'all', location = '', remote = 'all' }) => ({
    query: cleanText(query) || 'developer',
    page,
    numPages,
    country: cleanText(country),
    datePosted: cleanText(datePosted || 'all').toLowerCase() || 'all',
    location: cleanText(location),
    remote: cleanText(remote || 'all').toLowerCase() || 'all'
});

const searchJobs = async ({ query, page = 1, numPages = 1, country, datePosted = 'all', location = '', remote = 'all' }) => {
    const filters = resolveFilters({
        query,
        page,
        numPages,
        country,
        datePosted,
        location,
        remote
    });

    let jsearchError = '';
    let adzunaError = '';
    let jsearchJobs = [];

    try {
        const rawJobs = await fetchJSearchJobs(filters);
        jsearchJobs = finalizeJobs(rawJobs, filters);

        if (jsearchJobs.length) {
            return {
                source: 'JSearch',
                query: filters.query,
                total: jsearchJobs.length,
                jobs: jsearchJobs,
                warning: ''
            };
        }
    } catch (error) {
        jsearchError = cleanText(error?.message);
    }

    try {
        const adzunaResult = await fetchAdzunaJobs(filters);
        const adzunaJobs = finalizeJobs(dedupeJobs(adzunaResult.jobs), filters);

        if (adzunaJobs.length) {
            return {
                source: 'Adzuna',
                query: filters.query,
                total: adzunaJobs.length,
                jobs: adzunaJobs,
                warning: adzunaResult.warning
            };
        }
    } catch (error) {
        adzunaError = cleanText(error?.message);
    }

    const selectedCountry = cleanText(filters.country).toLowerCase();
    const hasCountryFilter = Boolean(selectedCountry);
    const fallbackResults = await Promise.allSettled([
        fetchHimalayasJobs(filters),
        fetchTheMuseJobs(),
        fetchArbeitnowJobs()
    ]);

    const himalayasJobs = finalizeJobs(
        dedupeJobs(
            fallbackResults[0]?.status === 'fulfilled'
                ? fallbackResults[0].value
                : []
        ),
        filters
    );

    if (hasCountryFilter && himalayasJobs.length) {
        const warning = adzunaError
            ? 'Adzuna is unavailable right now, so country-aware live jobs are being shown from Himalayas.'
            : jsearchError
                ? 'JSearch is not active for the current RapidAPI key, so country-aware live jobs are being shown from Himalayas.'
                : 'Live jobs are being shown from Himalayas based on your selected country.';

        return {
            source: 'Himalayas',
            query: filters.query,
            total: himalayasJobs.length,
            jobs: himalayasJobs,
            warning
        };
    }

    const genericFallbackJobs = dedupeJobs(
        fallbackResults
            .filter((result) => result.status === 'fulfilled')
            .flatMap((result) => result.value)
    );

    const fallbackJobs = finalizeJobs(genericFallbackJobs, filters);

    if (fallbackJobs.length) {
        const warning = adzunaError
            ? 'Adzuna is unavailable right now, so live jobs are being shown from backup sources.'
            : jsearchError
                ? 'JSearch is not active for the current RapidAPI key, so live jobs are being shown from backup sources.'
                : 'JSearch returned no matches, so live jobs are being shown from backup sources.';

        return {
            source: 'Backup Sources',
            query: filters.query,
            total: fallbackJobs.length,
            jobs: fallbackJobs,
            warning
        };
    }

    if (adzunaError) {
        throw new Error(adzunaError);
    }

    if (jsearchError) {
        throw new Error(jsearchError);
    }

    throw new Error('No jobs found right now for the selected filters.');
};

module.exports = {
    searchJobs
};
