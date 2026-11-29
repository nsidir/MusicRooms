// Cinema mode HTTP API:
//   GET /api/cinema/status                         → { enabled, metadata }
//   GET /api/cinema/search?type=movie|series&q=    → { results } (empty q = popular)
//   GET /api/cinema/meta/:type/:id                 → { meta } (id: tt… or tmdb:…)
//   GET /api/cinema/streams/:type/:id              → { streams } (id: tt… or tt…:S:E)
//   GET /api/cinema/stats/:infoHash                → peers / speeds of an active torrent
//   GET /api/cinema/stream/:infoHash/:idx/:name    → the video file (Range / 206)
// Everything answers 503 unless CINEMA_ENABLED=true.

const express = require('express');
const rateLimit = require('express-rate-limit');
const redis = require('../redisClient');
const catalog = require('../services/cinema/catalogService');
const torrentEngine = require('../services/cinema/torrentEngine');

const MAGNET_TTL = 24 * 3600;

/** Magnets of torrents put on screen, so a reaped torrent can be re-added on demand. */
const rememberMagnet = (infoHash, magnet) =>
    redis.set(`cinema:magnet:${infoHash}`, magnet, 'EX', MAGNET_TTL).catch(() => {});
const magnetFor = (infoHash) => redis.get(`cinema:magnet:${infoHash}`).catch(() => null);

const limiter = (limit) => rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests, slow down a little' }
});

const router = express.Router();

router.get('/status', (req, res) => {
    res.json({ enabled: catalog.isEnabled(), metadata: catalog.metadataSource() });
});

router.use((req, res, next) => {
    if (!catalog.isEnabled()) return res.status(503).json({ error: 'Cinema mode is not enabled on this server' });
    next();
});

const sendJSON = (load) => async (req, res) => {
    try {
        res.set('Cache-Control', 'private, max-age=300');
        res.json(await load(req));
    } catch (err) {
        if (!err.status) console.error('[Cinema]', err.message);
        res.status(err.status || 502).json({ error: err.status ? err.message : 'The catalog is unavailable right now' });
    }
};

router.get('/search', limiter(60), sendJSON(async (req) => ({
    results: await catalog.search(String(req.query.type || 'movie'), req.query.q),
})));

router.get('/meta/:type/:id', limiter(60), sendJSON(async (req) => ({
    meta: await catalog.meta(req.params.type, req.params.id),
})));

router.get('/streams/:type/:id', limiter(30), sendJSON(async (req) => ({
    streams: await catalog.streams(req.params.type, req.params.id),
})));

router.get('/stats/:infoHash', limiter(120), (req, res) => {
    const stats = torrentEngine.stats(req.params.infoHash);
    if (!stats) return res.status(404).json({ error: 'Not active' });
    res.json(stats);
});

// Players make many range requests while seeking: generous limit (GET also answers HEAD)
const streamHandler = (req, res) =>
    torrentEngine.serve(req, res, { infoHash: req.params.infoHash, idx: req.params.idx, magnetFor })
        .catch((err) => {
            console.error('[Cinema] stream error:', err.message);
            if (!res.headersSent) res.status(500).end();
        });
router.get('/stream/:infoHash/:idx/:name', limiter(600), streamHandler);

module.exports = { router, rememberMagnet, magnetFor };
