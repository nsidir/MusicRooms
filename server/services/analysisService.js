const redis = require('../redisClient');

/*
 * Client for the optional Python analysis service (../analysis).
 *
 * Results are cached in Redis per video; the full result (with waveform) is
 * served to the mix editor over HTTP, while a compact summary is attached to
 * queue items / the current track so it travels with room_state.
 *
 * Without ANALYSIS_SERVICE_URL everything here is a no-op and the app falls
 * back to manually tagged BPM / key.
 */

const ANALYSIS_URL = process.env.ANALYSIS_SERVICE_URL || null;
const RESULT_TTL = 3600 * 24 * 30; // analysis of a video never changes
const FAILURE_TTL = 3600;          // don't retry a failing video more than hourly
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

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

module.exports = { isEnabled, analyzeVideo, getCachedAnalysis, summarize };
