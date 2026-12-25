/**
 * Decoded track audio: `GET /api/audio/:videoId` (AAC / m4a) → decodeAudioData,
 * kept in a small LRU (decoded PCM is big: ~110 MB for 5 min of 48 kHz stereo).
 * Any non-200 response or decode error means "unavailable" — the caller falls
 * back to the YouTube player for that track.
 */
import { API_URL } from '../../services/api';
import { BUFFER_CACHE, getAudioContext } from './context';
import { loudnessGain, measureLoudness } from './loudness';
import { AsyncLRU } from './lru';

export class AudioUnavailableError extends Error {
    constructor(message: string, public status: number | null, public failureTtlMs: number) {
        super(message);
        this.name = 'AudioUnavailableError';
    }
}

const MB = 1024 * 1024;

/** Decoded audio plus the level it plays at (see loudness.ts). */
type TrackBuffer = AudioBuffer & { level: number };

const cache = new AsyncLRU<string, TrackBuffer>({
    maxEntries: BUFFER_CACHE.maxEntries,
    maxSize: BUFFER_CACHE.maxSizeMB * MB,
    sizeOf: b => b.length * b.numberOfChannels * 4,
    failureTtlMs: 60_000
});

/** Server-wide "analysis service disabled" (503): stop asking for a while. */
let disabledUntil = 0;

export const audioUrl = (videoId: string) => `${API_URL}/api/audio/${encodeURIComponent(videoId)}`;

const fetchAndDecode = async (videoId: string): Promise<TrackBuffer> => {
    const ctx = getAudioContext();
    if (!ctx) throw new AudioUnavailableError('Audio engine not supported', null, 10 * 60_000);
    if (Date.now() < disabledUntil) throw new AudioUnavailableError('Audio service disabled', 503, 0);

    let res: Response;
    try {
        res = await fetch(audioUrl(videoId));
    } catch (e) {
        throw new AudioUnavailableError(`Audio fetch failed: ${String(e)}`, null, 30_000);
    }
    if (res.status !== 200) {
        if (res.status === 503) disabledUntil = Date.now() + 5 * 60_000;
        throw new AudioUnavailableError(`Audio unavailable (HTTP ${res.status})`, res.status, 2 * 60_000);
    }
    const data = await res.arrayBuffer();
    try {
        const buffer = await ctx.decodeAudioData(data);
        return Object.assign(buffer, { level: loudnessGain(await measureLoudness(buffer)) });
    } catch (e) {
        throw new AudioUnavailableError(`Audio decode failed: ${String(e)}`, null, 10 * 60_000);
    }
};

/** Load (or join the in-flight load of) a track's decoded audio. Rejects when unavailable. */
export const loadTrackBuffer = (videoId: string): Promise<TrackBuffer> =>
    cache.load(videoId, () => fetchAndDecode(videoId));

/** The decoded buffer if it's already loaded (keeps it fresh in the LRU). */
export const peekTrackBuffer = (videoId: string): TrackBuffer | null => cache.get(videoId) ?? null;

/** This track's audio is loaded. */
export const trackBufferLoaded = (videoId: string): boolean => cache.has(videoId);

/** Loading finished for some track (success or failure). */
export const onTrackBufferSettled = (listener: (videoId: string) => void) => cache.subscribe(listener);
