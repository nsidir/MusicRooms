/**
 * Looks up and caches direct YouTube streams (see youtube.ts), and remembers
 * which videos have no usable stream right now: those play from the server's
 * audio instead (DeckStage turns the audio engine on for them).
 */
import { useSyncExternalStore } from 'react';
import { timeoutSignal } from './timeout';
import { PLAYER_ENDPOINT, pickStream, playerRequest, Stream } from './youtube';

/** How long a video without a stream is left alone before it is tried again (ms). */
const FAILURE_TTL_MS = 10 * 60_000;
const LOOKUP_TIMEOUT_MS = 8000;

const streams = new Map<string, Promise<Stream>>();
const failures = new Map<string, number>(); // videoId → failed at
const listeners = new Set<() => void>();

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

/** Look a video's stream up ahead of time (the next song). */
export const prefetchStream = (videoId: string | undefined, audioOnly: boolean) => {
    if (videoId && !streamFailed(videoId)) resolveStream(videoId, audioOnly).catch(() => { });
};

export const streamFailed = (videoId: string): boolean => {
    const at = failures.get(videoId);
    return at !== undefined && Date.now() - at < FAILURE_TTL_MS;
};

/** This video's stream could not be looked up or played. */
export const markStreamFailed = (videoId: string) => {
    if (streamFailed(videoId)) return;
    failures.set(videoId, Date.now());
    for (const k of [key(videoId, true), key(videoId, false)]) streams.delete(k);
    listeners.forEach(l => l());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useStreamFailed = (videoId: string): boolean =>
    useSyncExternalStore(subscribe, () => streamFailed(videoId), () => false);
