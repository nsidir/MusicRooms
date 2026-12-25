require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { setupSocket } = require('./socket');
require('./redisClient'); // establish the Redis connection early
const { pool } = require('./db'); // establish the PostgreSQL pool early
const { getAllUsers } = require('./services/userService');


// Work started in the background (track analysis, starting an idle room) can
// fail during a Redis / Postgres hiccup: log it, Node would end the process
process.on('unhandledRejection', (err) => console.error('[Server] background task failed:', err));

const app = express();

// Behind a reverse proxy in production (nginx / Render / Koyeb edge) — trust
// the first hop for correct client IPs
app.set('trust proxy', 1);

// Restrict in production via CORS_ORIGIN (comma-separated); default allows all (dev)
const corsOrigin = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(o => o.trim())
    : true;

app.use(cors({ origin: corsOrigin }));
// Saved lists carry up to 200 songs: they parse their own (larger) bodies
const jsonBody = express.json({ limit: '10kb' });
app.use((req, res, next) => (req.path.startsWith('/api/lists') ? next() : jsonBody(req, res, next)));

// Brute-force / spam protection on auth endpoints
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30, // per IP per window
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts, please try again later' }
});

const authController = require('./controllers/authController');

// Liveness probe for the hosting platform. Deliberately touches neither
// Postgres nor Redis, so frequent health checks don't keep Neon awake or
// burn Upstash's daily command quota.
app.get('/api/health', (req, res) => {
    res.json({ ok: true });
});

// Deep check, for manual debugging only
app.get('/api/health/db', async (req, res) => {
    let dbStatus = 'connected';
    try {
        await pool.query('SELECT 1');
    } catch (e) {
        dbStatus = 'disconnected';
    }
    res.json({ ok: true, postgres: dbStatus });
});

const social = require('./controllers/socialController');
const { optionalAuth, requireAuth } = require('./middleware/auth');

const followLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many follow changes, slow down a little' }
});

app.get('/api/users', getAllUsers);
app.get('/api/users/username/:username', optionalAuth, social.getProfileByUsername);
app.get('/api/users/:id', optionalAuth, social.getProfileById);
app.get('/api/users/:id/followers', social.listFollowers);
app.get('/api/users/:id/following', social.listFollowing);
app.get('/api/users/:id/rooms', optionalAuth, social.listOwnedRooms);
app.post('/api/users/:id/follow', followLimiter, requireAuth, social.follow);
app.delete('/api/users/:id/follow', followLimiter, requireAuth, social.unfollow);

const profileLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many profile changes, slow down a little' }
});

app.put('/api/me/profile', profileLimiter, requireAuth, social.updateMyProfile);

app.post('/api/signup', authLimiter, authController.signup);
app.post('/api/login', authLimiter, authController.login);
app.get('/api/me', authController.me);

// YouTube Music search (in-process, via ytmusic-api)
const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many searches, slow down a little' }
});

const { fetchVideoMeta } = require('./services/roomService');
const { searchTracks } = require('./services/searchService');

app.get('/api/search', searchLimiter, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!q) return res.status(400).json({ error: 'Missing search query' });

    try {
        const results = await searchTracks(q);

        // Drop results the player couldn't embed anyway (verdicts are Redis-cached)
        const meta = await Promise.all(results.map(r => fetchVideoMeta(r.videoId)));
        res.json({ results: results.filter((_, i) => meta[i].embeddable) });
    } catch (e) {
        res.status(502).json({ error: 'Search is unavailable right now' });
    }
});

// GIF picker (KLIPY), proxied so the API key stays on the server
const gifService = require('./services/gifService');

const gifLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60, // per IP per minute (search-as-you-type + infinite scroll)
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many GIF requests, slow down a little' }
});

const sendGifs = (load) => async (req, res) => {
    if (!gifService.isEnabled()) return res.status(503).json({ error: 'GIFs are not configured on this server' });
    try {
        res.set('Cache-Control', 'private, max-age=60');
        res.json(await load(req));
    } catch (e) {
        res.status(e.status || 502).json({ error: e.status ? e.message : 'GIF service unavailable' });
    }
};

app.get('/api/gifs/trending', gifLimiter, optionalAuth, sendGifs(req =>
    gifService.trending({ page: req.query.page, locale: req.query.locale, userId: req.viewer?.userId })));
app.get('/api/gifs/search', gifLimiter, optionalAuth, sendGifs(req =>
    gifService.search({ q: req.query.q, page: req.query.page, locale: req.query.locale, userId: req.viewer?.userId })));
app.get('/api/gifs/categories', gifLimiter, sendGifs(req => gifService.categories({ locale: req.query.locale })));

// Full track analysis (incl. waveform) for the DJ mix editor. Served from the
// Redis cache; a miss starts the analysis and answers 202 so the client polls.
const analysisService = require('./services/analysisService');

const analysisLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120, // per IP per minute (the editor polls while a track is analysed)
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests' }
});

app.get('/api/analysis/:videoId', analysisLimiter, async (req, res) => {
    const { videoId } = req.params;
    if (!/^[\w-]{11}$/.test(videoId)) return res.status(400).json({ error: 'Invalid video id' });
    if (!analysisService.isEnabled()) return res.status(503).json({ error: 'Track analysis is not enabled' });

    const cached = await analysisService.getCachedAnalysis(videoId);
    if (cached?.error) return res.status(422).json({ error: cached.error });
    if (cached) return res.json(cached);

    analysisService.analyzeVideo(videoId); // runs in the background
    res.status(202).json({ pending: true });
});

// Track audio (AAC m4a) for the client's Web Audio engine, streamed from the
// analysis service's cache. Range requests pass through (206); 503 when the
// analysis service isn't configured.
const audioLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60, // per IP per minute (each track is one or a few range requests)
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests' }
});

app.get('/api/audio/:videoId', audioLimiter, (req, res) => analysisService.proxyAudio(req.params.videoId, req, res));

// Image uploads (room backgrounds, chat images): raw image bytes in, a path out
const uploadService = require('./services/uploadService');

const uploadLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many uploads, slow down a little' }
});

app.post('/api/uploads', uploadLimiter, requireAuth,
    express.raw({ type: () => true, limit: uploadService.MAX_UPLOAD_BYTES }),
    async (req, res) => {
        try {
            res.status(201).json({ url: await uploadService.saveImage(req.body) });
        } catch (e) {
            if (!e.status) console.error('[Uploads] save failed:', e);
            res.status(e.status || 500).json({ error: e.status ? e.message : 'Upload failed' });
        }
    });
app.get('/api/uploads/:name', uploadService.serveImage);

// Saved song lists (registered accounts)
const lists = require('./controllers/listController');

const listLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests' }
});

app.get('/api/lists', listLimiter, requireAuth, lists.listLists);
app.post('/api/lists', listLimiter, requireAuth, express.json({ limit: '64kb' }), lists.createList);
app.put('/api/lists/:id', listLimiter, requireAuth, express.json({ limit: '64kb' }), lists.updateList);
app.delete('/api/lists/:id', listLimiter, requireAuth, lists.deleteList);
app.get('/api/users/:id/lists', listLimiter, optionalAuth, lists.listUserLists);

// Private rooms: invite code → room (rate limited: codes must not be guessable by brute force)
const { findRoomByCode } = require('./services/roomService');

const codeLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts, try again in a minute' }
});

app.get('/api/rooms/code/:code', codeLimiter, async (req, res) => {
    try {
        const room = await findRoomByCode(req.params.code);
        if (!room) return res.status(404).json({ error: 'No room with that code' });
        res.json(room);
    } catch (e) {
        console.error('[Rooms] code lookup failed:', e);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Cinema watchlist (registered accounts)
const watchlist = require('./controllers/watchlistController');
app.get('/api/cinema/watchlist', listLimiter, requireAuth, watchlist.list);
app.post('/api/cinema/watchlist', listLimiter, requireAuth, watchlist.add);
app.delete('/api/cinema/watchlist/:id', listLimiter, requireAuth, watchlist.remove);

// Cinema mode: Stremio catalogs + torrent streaming (opt-in, CINEMA_ENABLED=true)
app.use('/api/cinema', require('./controllers/cinemaController').router);

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: corsOrigin,
        methods: ["GET", "POST"]
    }
});

setupSocket(io);

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0'; // set HOST=127.0.0.1 behind a reverse proxy
server.listen(PORT, HOST, () => {
    console.log(`Server is running on ${HOST}:${PORT}`);
});
