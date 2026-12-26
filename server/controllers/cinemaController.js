// Cinema mode HTTP API:
//   GET /api/cinema/status                         → { enabled, metadata }
//   GET /api/cinema/search?type=movie|series&q=    → { results } (empty q = popular)
//   GET /api/cinema/meta/:type/:id                 → { meta } (id: tt… or tmdb:…)
//   GET /api/cinema/streams/:type/:id              → { streams } (id: tt… or tt…:S:E)
//   GET /api/cinema/stats/:infoHash                → peers / speeds of an active torrent
//   GET /api/cinema/stream/:infoHash/:idx/:name    → the video file (Range / 206)
//   GET /api/cinema/stream/:infoHash/:idx/:name/converted/:audioIdx?t=
//                                                  → the film from t seconds on, its sound converted for browsers
//   GET /api/cinema/subtitles?infoHash&fileIdx&type&imdbId&season&episode&fileName
//                                                  → { subtitles } for the playing file
//   GET /api/cinema/subtitle/torrent/:infoHash/:idx → a subtitle from the torrent, as WebVTT
//   GET /api/cinema/subtitle/os/:id                 → an addon subtitle, as WebVTT
// Everything answers 503 unless CINEMA_ENABLED=true.

const express = require('express');
const rateLimit = require('express-rate-limit');
const redis = require('../redisClient');
const catalog = require('../services/cinema/catalogService');
const torrentEngine = require('../services/cinema/torrentEngine');
const subtitles = require('../services/cinema/subtitles');
const audioConverter = require('../services/cinema/audioConverter');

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

/** Where this server reads a film it converts: its own stream endpoint. */
const localUrl = (streamPath) => `http://127.0.0.1:${process.env.PORT || 3000}${streamPath}`;

// Each request runs its own ffmpeg; players ask again only when they seek or lose the connection
router.get('/stream/:infoHash/:idx/:name/converted/:audioIdx', limiter(60), (req, res) => {
    const { infoHash, idx, audioIdx } = req.params;
    const start = Number(req.query.t ?? 0);
    if (!/^[0-9a-f]{40}$/.test(infoHash) || !/^\d{1,6}$/.test(idx) || !/^\d{1,3}$/.test(audioIdx) || !(start >= 0 && start < 1e6)) {
        return res.status(400).json({ error: 'Invalid stream' });
    }
    audioConverter.serve(res, { url: localUrl(`/api/cinema/stream/${infoHash}/${idx}/film`), audioIdx, start });
});

const intParam = (v) => (/^\d{1,6}$/.test(String(v ?? '')) ? Number(v) : 0);

router.get('/subtitles', limiter(30), async (req, res) => {
    const q = req.query;
    const infoHash = String(q.infoHash || '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(infoHash)) return res.status(400).json({ error: 'Invalid infoHash' });
    try {
        res.set('Cache-Control', 'private, max-age=300');
        res.json({
            subtitles: await subtitles.list({
                type: q.type === 'series' ? 'series' : 'movie',
                imdbId: typeof q.imdbId === 'string' ? q.imdbId : null,
                season: intParam(q.season),
                episode: intParam(q.episode),
                infoHash,
                fileIdx: intParam(q.fileIdx),
                fileName: typeof q.fileName === 'string' ? q.fileName.slice(0, 500) : '',
            }),
        });
    } catch (err) {
        console.error('[Cinema] subtitles:', err.message);
        res.status(502).json({ error: 'Subtitles are unavailable right now' });
    }
});

const sendVtt = (load) => async (req, res) => {
    try {
        const vtt = await load(req);
        if (vtt === null) return res.status(404).type('text').send('not found');
        res.set('Cache-Control', 'private, max-age=86400').type('text/vtt; charset=utf-8').send(vtt);
    } catch (err) {
        console.error('[Cinema] subtitle:', err.message);
        if (!res.headersSent) res.status(502).type('text').send("couldn't load the subtitle");
    }
};

router.get('/subtitle/torrent/:infoHash/:idx', limiter(60), sendVtt((req) =>
    /^\d{1,6}$/.test(req.params.idx) ? subtitles.torrentVtt(req.params.infoHash, Number(req.params.idx), magnetFor) : null));

router.get('/subtitle/os/:id', limiter(60), sendVtt((req) =>
    /^[\w.-]{1,64}$/.test(req.params.id) ? subtitles.addonVtt(req.params.id) : null));

module.exports = { router, rememberMagnet, magnetFor, localUrl };
