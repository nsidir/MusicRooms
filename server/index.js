require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { setupSocket } = require('./socket');
require('./redisClient'); // establish the Redis connection early
const { pool } = require('./db'); // establish the PostgreSQL pool early
const { getAllUsers, getUserByIdHandler, getUserByUsernameHandler } = require('./services/userService');


const app = express();

// Behind nginx in production — trust the first proxy for correct client IPs
app.set('trust proxy', 1);

// Restrict in production via CORS_ORIGIN (comma-separated); default allows all (dev)
const corsOrigin = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(o => o.trim())
    : true;

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '10kb' }));

// Brute-force / spam protection on auth endpoints
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30, // per IP per window
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts, please try again later' }
});

const authController = require('./controllers/authController');

app.get('/api/health', async (req, res) => {
    let dbStatus = 'connected';
    try {
        await pool.query('SELECT 1');
    } catch (e) {
        dbStatus = 'disconnected';
    }
    res.json({ ok: true, postgres: dbStatus });
});

app.get('/api/users', getAllUsers);
app.get('/api/users/:id', getUserByIdHandler);
app.get('/api/users/username/:username', getUserByUsernameHandler);

app.post('/api/signup', authLimiter, authController.signup);
app.post('/api/login', authLimiter, authController.login);
app.get('/api/me', authController.me);

// YouTube Music search, proxied to the Python ytmusicapi sidecar
const SEARCH_SERVICE_URL = process.env.SEARCH_SERVICE_URL || 'http://localhost:8001';

const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30, // per IP per minute
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many searches, slow down a little' }
});

const { fetchVideoMeta } = require('./services/roomService');

app.get('/api/search', searchLimiter, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!q) return res.status(400).json({ error: 'Missing search query' });

    try {
        const upstream = await fetch(
            `${SEARCH_SERVICE_URL}/search?q=${encodeURIComponent(q)}`,
            { signal: AbortSignal.timeout(8000) }
        );
        if (!upstream.ok) return res.status(502).json({ error: 'Search is unavailable right now' });
        const data = await upstream.json();

        // Drop results the player couldn't embed anyway (verdicts are Redis-cached)
        const results = Array.isArray(data.results) ? data.results : [];
        const meta = await Promise.all(results.map(r => fetchVideoMeta(r.videoId)));
        res.json({ results: results.filter((_, i) => meta[i].embeddable) });
    } catch (e) {
        res.status(502).json({ error: 'Search is unavailable right now' });
    }
});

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
