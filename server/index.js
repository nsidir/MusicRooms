require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { setupSocket } = require('./socket');
require('./redisClient'); // establish the Redis connection early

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

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.post('/api/signup', authLimiter, authController.signup);
app.post('/api/login', authLimiter, authController.login);
app.get('/api/me', authController.me);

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
