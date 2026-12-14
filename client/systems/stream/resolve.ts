/**
 * Looks up and caches direct YouTube streams (see youtube.ts) for the music
 * library (saving and playing songs on the phone).
 */
import { timeoutSignal } from './timeout';
import { PLAYER_ENDPOINT, pickStream, playerRequest, Stream } from './youtube';

const LOOKUP_TIMEOUT_MS = 8000;

const streams = new Map<string, Promise<Stream>>();

const key = (videoId: string, audioOnly: boolean) => `${videoId}:${audioOnly ? 'a' : 'v'}`;

const lookup = async (videoId: string, audioOnly: boolean): Promise<Stream> => {
    const res = await fetch(PLAYER_ENDPOINT, { ...playerRequest(videoId), signal: timeoutSignal(LOOKUP_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Player API HTTP ${res.status}`);
    return pickStream(await res.json(), audioOnly);
};

/** The video's stream (cached until its URLs expire; concurrent calls share one lookup). */
export const resolveStream = (videoId: string, audioOnly: boolean): Promise<Stream> => {
    const k = key(videoId, audioOnly);
    const cached = streams.get(k);
    if (cached) return cached;
    const job = lookup(videoId, audioOnly).then(
        stream => {
            setTimeout(() => { if (streams.get(k) === job) streams.delete(k); }, Math.max(0, stream.expiresAt - Date.now()));
            return stream;
        },
        error => {
            streams.delete(k);
            throw error;
        }
    );
    streams.set(k, job);
    return job;
};
