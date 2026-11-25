const { Readable, pipeline } = require('stream');
const redis = require('../redisClient');

/*
 * Client for the optional Python analysis service (../analysis).
 *
 * Results are cached in Redis per video; the full result (with waveform) is
 * served to the mix editor over HTTP, while a compact summary is attached to
 * queue items / the current track so it travels with room_state.
 *
 * It also caches each track's audio (AAC m4a), which proxyAudio streams to
 * the client's Web Audio engine.
 *
 * Without ANALYSIS_SERVICE_URL everything here is a no-op and the app falls
 * back to manually tagged BPM / key (and the YouTube players for playback).
 */

const ANALYSIS_URL = process.env.ANALYSIS_SERVICE_URL || null;
const RESULT_TTL = 3600 * 24 * 30; // analysis of a video never changes
const FAILURE_TTL = 3600;          // don't retry a failing video more than hourly
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

const AUDIO_HEADERS_TIMEOUT_MS = 5 * 60 * 1000; // a cache miss downloads the track first
const VIDEO_ID = /^[\w-]{11}$/;

const cacheKey = (videoId) => `analysis:${videoId}`;
const inFlight = new Map();

const isEnabled = () => !!ANALYSIS_URL;

/** Cached result only: the analysis, `{ error }` for a known failure, or null if not analysed yet. */
const getCachedAnalysis = async (videoId) => {
    const cached = await redis.get(cacheKey(videoId)).catch(() => null);
    return cached ? JSON.parse(cached) : null;
};

/** Analyse a video (once, cached, de-duplicated across concurrent callers). */
const analyzeVideo = async (videoId) => {
    if (!isEnabled() || !/^[\w-]{11}$/.test(videoId || '')) return null;

    const cached = await getCachedAnalysis(videoId);
    if (cached) return cached.error ? null : cached;
    if (inFlight.has(videoId)) return inFlight.get(videoId);

    const job = (async () => {
        try {
            const res = await fetch(`${ANALYSIS_URL}/analyze/${videoId}`, {
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                const error = body.detail || `HTTP ${res.status}`;
                console.warn(`[Analysis] ${videoId} failed: ${error}`);
                await redis.set(cacheKey(videoId), JSON.stringify({ error }), 'EX', FAILURE_TTL).catch(() => {});
                return null;
            }
            const result = await res.json();
            await redis.set(cacheKey(videoId), JSON.stringify(result), 'EX', RESULT_TTL).catch(() => {});
            return result;
        } catch (e) {
            // Service down / timeout: not cached, so a later request retries
            console.warn(`[Analysis] ${videoId} unavailable: ${e.message}`);
            return null;
        } finally {
            inFlight.delete(videoId);
        }
    })();

    inFlight.set(videoId, job);
    return job;
};

/** The part of an analysis that rides along on queue items and the current track. */
const summarize = (analysis) => analysis && {
    duration: analysis.duration,
    audioStart: analysis.audioStart,
    audioEnd: analysis.audioEnd,
    bpm: analysis.bpm ?? null,
    beatOffset: analysis.beatOffset ?? null,
    key: analysis.key ?? null
};

const sendJson = (res, status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
};

// Upstream response headers relayed to the client
const PASSED_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'];
// Client request headers relayed upstream
const FORWARDED_HEADERS = ['range', 'if-range'];

/**
 * Stream a track's cached audio from the analysis service to an HTTP client
 * (plain Node req/res, so it works under Express and in tests).
 * Range requests pass through (206 / 416); the body is piped, never buffered,
 * and the upstream request is aborted if the client goes away.
 */
const proxyAudio = async (videoId, req, res) => {
    if (!VIDEO_ID.test(videoId || '')) return sendJson(res, 400, { error: 'Invalid video id' });
    if (!isEnabled()) return sendJson(res, 503, { error: 'Track audio is not available' });

    const controller = new AbortController();
    const onClose = () => controller.abort();
    res.on('close', onClose);
    // Bounds the wait for headers only: a long download to a slow client is fine
    const headersTimer = setTimeout(() => controller.abort(), AUDIO_HEADERS_TIMEOUT_MS);

    const headers = {};
    for (const name of FORWARDED_HEADERS) {
        if (req.headers[name]) headers[name] = req.headers[name];
    }

    let upstream;
    try {
        upstream = await fetch(`${ANALYSIS_URL}/audio/${videoId}`, { headers, signal: controller.signal });
    } catch (e) {
        res.off('close', onClose);
        if (res.destroyed || res.writableEnded) return; // client already gone
        console.warn(`[Audio] ${videoId} unavailable: ${e.message}`);
        return sendJson(res, 502, { error: 'Track audio is unavailable right now' });
    } finally {
        clearTimeout(headersTimer);
    }

    if (upstream.status !== 200 && upstream.status !== 206) {
        // 4xx/5xx from the service: same status, FastAPI's { detail } as { error }
        const body = await upstream.json().catch(() => ({}));
        if (upstream.headers.get('content-range')) res.setHeader('Content-Range', upstream.headers.get('content-range'));
        return sendJson(res, upstream.status, { error: body.detail || `HTTP ${upstream.status}` });
    }

    res.statusCode = upstream.status;
    for (const name of PASSED_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) res.setHeader(name, value);
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    // Let cross-origin clients (native / dev web) read the range headers
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

    if (!upstream.body) return res.end();
    pipeline(Readable.fromWeb(upstream.body), res, (err) => {
        if (err && !controller.signal.aborted) console.warn(`[Audio] ${videoId} stream failed: ${err.message}`);
    });
};

module.exports = { isEnabled, analyzeVideo, getCachedAnalysis, summarize, proxyAudio };
