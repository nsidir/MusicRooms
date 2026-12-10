/**
 * Plays songs saved for offline listening (services/downloads) straight from
 * the phone, without the server: one decoded song at a time on the shared
 * audio context, moving on to the next saved song when one ends. Shows its
 * own media notification with play / pause / next.
 */
import { useSyncExternalStore } from 'react';
import { PlaybackNotificationManager } from 'react-native-audio-api';
import { getAudioContext, resumeAudioContext } from '../audio/context.native';
// Registers the "background playback off" handling (suspend while the app is away)
import '../audio/background';
import { getDownloads } from '../../services/downloads';
import { DownloadedTrack, nextIndex } from './library';

export interface OfflinePlayerState {
    track: DownloadedTrack | null;
    playing: boolean;
    loading: boolean;
    /** Position (s) at `since`; while playing it advances from there. */
    position: number;
    since: number;
    duration: number;
    error: string | null;
}

const IDLE: OfflinePlayerState = { track: null, playing: false, loading: false, position: 0, since: 0, duration: 0, error: null };

let state = IDLE;
const listeners = new Set<() => void>();
const set = (next: Partial<OfflinePlayerState>) => {
    state = { ...state, ...next };
    listeners.forEach(l => l());
};

let buffer: AudioBuffer | null = null;
let source: AudioBufferSourceNode | null = null;
// Bumped on every start / stop, so a stale source's `ended` (or a slow decode) is ignored
let generation = 0;

/** Where playback is now (s). */
export const offlinePosition = (s: OfflinePlayerState = state): number =>
    s.playing ? Math.min(s.duration, s.position + (Date.now() - s.since) / 1000) : s.position;

const stopSource = () => {
    generation++;
    try { source?.stop(); } catch { /* not started */ }
    source?.disconnect();
    source = null;
};

const startAt = async (offset: number) => {
    const ctx = getAudioContext();
    if (!ctx || !buffer) return;
    stopSource();
    const gen = generation;
    await resumeAudioContext();
    if (gen !== generation) return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    node.onended = () => {
        // Ran out by itself (not paused, sought or replaced): next saved song
        if (gen === generation) void next();
    };
    node.start(0, Math.max(0, Math.min(offset, buffer.duration - 0.05)));
    source = node;
    set({ playing: true, position: offset, since: Date.now() });
};

const notify = () => {
    const { track, playing } = state;
    if (!track) {
        PlaybackNotificationManager.hide().catch(() => { });
        return;
    }
    PlaybackNotificationManager.show({
        title: track.title,
        artist: 'MusicRooms · Offline',
        ...(track.thumbnail ? { artwork: track.thumbnail } : {}),
        state: playing ? 'playing' : 'paused',
        duration: state.duration,
        elapsedTime: offlinePosition(),
    })
        .then(async () => {
            for (const c of ['stop', 'previousTrack', 'skipForward', 'skipBackward', 'seekTo'] as const) {
                await PlaybackNotificationManager.enableControl(c, false);
            }
            for (const c of ['play', 'pause', 'nextTrack'] as const) await PlaybackNotificationManager.enableControl(c, true);
        })
        .catch(() => { });
};

/** Play a saved song from the start. */
export const playTrack = async (track: DownloadedTrack) => {
    const ctx = getAudioContext();
    stopSource();
    const gen = generation;
    buffer = null;
    set({ track, playing: false, loading: true, position: 0, since: Date.now(), duration: 0, error: null });
    if (!ctx) {
        set({ loading: false, error: 'Audio playback is not available' });
        return;
    }
    try {
        // react-native-audio-api decodes a file:// URI directly (the Web Audio type only allows ArrayBuffer)
        const decoded = await ctx.decodeAudioData(track.audio as unknown as ArrayBuffer);
        if (gen !== generation) return;
        buffer = decoded;
        set({ loading: false, duration: decoded.duration });
        await startAt(0);
    } catch {
        if (gen === generation) set({ loading: false, error: 'This file could not be played' });
    }
    notify();
};

export const pause = () => {
    if (!state.playing) return;
    const position = offlinePosition();
    stopSource();
    set({ playing: false, position, since: Date.now() });
    notify();
};

export const resume = async () => {
    if (state.playing || !buffer) return;
    await startAt(state.position);
    notify();
};

export const toggle = () => (state.playing ? pause() : void resume());

export const seek = async (seconds: number) => {
    if (!buffer) return;
    const position = Math.max(0, Math.min(seconds, buffer.duration));
    if (state.playing) await startAt(position);
    else set({ position, since: Date.now() });
    notify();
};

/** The next saved song (wrapping round to the first). */
export const next = async () => {
    const list = getDownloads();
    const i = nextIndex(list.length, list.findIndex(t => t.videoId === state.track?.videoId));
    if (i < 0) return stop();
    await playTrack(list[i]);
};

export const stop = () => {
    stopSource();
    buffer = null;
    set(IDLE);
    notify();
};

PlaybackNotificationManager.addEventListener('playbackNotificationPlay', () => { void resume(); });
PlaybackNotificationManager.addEventListener('playbackNotificationPause', pause);
// Only while a saved song is loaded: in a room, the notification belongs to the room
PlaybackNotificationManager.addEventListener('playbackNotificationNextTrack', () => { if (state.track) void next(); });

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useOfflinePlayer = (): OfflinePlayerState => useSyncExternalStore(subscribe, () => state, () => state);

export const offlinePlaybackSupported = true;
