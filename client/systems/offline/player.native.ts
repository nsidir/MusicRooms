/**
 * Plays the phone's own music (the offline library) without the server: a
 * queue of songs (all downloads, or a playlist) in a native player that
 * streams from the saved file, so it starts at once. A song that isn't
 * downloaded streams straight from YouTube when there is internet, and is
 * skipped when there isn't. Audio files from the phone play from their copy
 * in the library. Shows a media notification (play / pause / seek).
 */
import { useSyncExternalStore } from 'react';
import { createVideoPlayer } from 'expo-video';
import { getDownloads } from '../../services/downloads';
import { getDeviceSongs } from '../../services/deviceSongs';
import { getConnection } from '../../services/connection';
import { resolveStream } from '../stream/resolve';
import { STREAM_USER_AGENT } from '../stream/youtube';
import { getBackgroundPlayback } from '../audio/backgroundPlayback';
import { isLocalSong, nextIndex, PlaylistSong, prevIndex } from './library';

export interface OfflinePlayerState {
    /** What is playing: the song list it came from, and where in it. */
    queue: PlaylistSong[];
    index: number;
    /** The playlist being played, or null for all downloads. */
    playlistId: string | null;
    playing: boolean;
    loading: boolean;
    error: string | null;
}

export interface OfflineProgress {
    position: number;
    duration: number;
}

const IDLE: OfflinePlayerState = { queue: [], index: -1, playlistId: null, playing: false, loading: false, error: null };

let state = IDLE;
let progress: OfflineProgress = { position: 0, duration: 0 };
const listeners = new Set<() => void>();
const progressListeners = new Set<() => void>();

const set = (next: Partial<OfflinePlayerState>) => {
    state = { ...state, ...next };
    listeners.forEach(l => l());
};
const setProgress = (next: OfflineProgress) => {
    if (next.position === progress.position && next.duration === progress.duration) return;
    progress = next;
    progressListeners.forEach(l => l());
};

/** Restart the song instead of going back, past this far in (s). */
const RESTART_AFTER_S = 3;

const player = createVideoPlayer(null);
player.timeUpdateEventInterval = 0.25;
player.showNowPlayingNotification = true;

const readDuration = () => (Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0);

player.addListener('timeUpdate', ({ currentTime }) => setProgress({ position: currentTime, duration: readDuration() }));
player.addListener('playingChange', ({ isPlaying }) => {
    // Paused from the notification, or playing again: keep the buttons in step
    if (!state.loading) set({ playing: isPlaying || (state.playing && player.status === 'loading') });
});
player.addListener('statusChange', ({ status }) => {
    if (status === 'readyToPlay') {
        set({ loading: false });
        setProgress({ position: player.currentTime, duration: readDuration() });
    } else if (status === 'error') {
        set({ loading: false, playing: false, error: 'This song could not be played' });
    }
});
player.addListener('playToEnd', () => { void next(); });

export const currentSong = (s: OfflinePlayerState = state): PlaylistSong | null => s.queue[s.index] ?? null;

/** The song's file on the phone: saved from YouTube, or one of the phone's own. */
const onPhone = (videoId: string) =>
    getDownloads().find(t => t.videoId === videoId) ?? getDeviceSongs().find(t => t.videoId === videoId);

const artwork = (videoId: string): string | undefined => onPhone(videoId)?.thumbnail
    ?? (isLocalSong(videoId) ? undefined : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);

/** Can play now: downloaded, or streamable over the internet. */
const playable = (song: PlaylistSong) => !!onPhone(song.videoId)
    || (!isLocalSong(song.videoId) && getConnection().internet);

// Bumped on every load, so a slow stream lookup for an old song is ignored
let generation = 0;

const load = async (queue: PlaylistSong[], index: number, playlistId: string | null) => {
    const gen = ++generation;
    const song = queue[index];
    if (!song) return stop();
    set({ queue, index, playlistId, loading: true, playing: true, error: null });
    setProgress({ position: 0, duration: 0 });
    player.staysActiveInBackground = getBackgroundPlayback();

    const saved = onPhone(song.videoId);
    let uri = saved?.audio ?? null;
    if (!uri && isLocalSong(song.videoId)) {
        set({ loading: false, playing: false, error: 'This file is no longer on the phone' });
        return;
    }
    if (!uri) {
        try {
            uri = (await resolveStream(song.videoId, true)).uri;
        } catch {
            if (gen === generation) set({ loading: false, playing: false, error: 'Not downloaded, and it can’t be streamed right now' });
            return;
        }
    }
    if (gen !== generation) return;
    player.replace({
        uri,
        ...(saved ? {} : { headers: { 'User-Agent': STREAM_USER_AGENT } }),
        metadata: { title: song.title, artist: 'MusicRooms', artwork: artwork(song.videoId) },
    });
    player.play();
};

/** Play `queue` from `index` (a playlist, or all downloads with playlistId null). */
export const playQueue = (queue: PlaylistSong[], index: number, playlistId: string | null = null) =>
    load(queue, index, playlistId);

export const pause = () => {
    player.pause();
    set({ playing: false });
};

export const resume = () => {
    if (!currentSong()) return;
    if (state.error) return void load(state.queue, state.index, state.playlistId);
    player.play();
    set({ playing: true });
};

export const toggle = () => (state.playing ? pause() : resume());

export const seek = (seconds: number) => {
    const duration = readDuration();
    const position = Math.max(0, duration ? Math.min(seconds, duration - 0.5) : seconds);
    player.currentTime = position;
    setProgress({ position, duration });
};

/** Step through the queue to the next song that can play now (wrapping round). */
const step = async (move: (length: number, index: number) => number) => {
    const { queue } = state;
    let i = state.index;
    for (let tries = 0; tries < queue.length; tries++) {
        i = move(queue.length, i);
        if (i >= 0 && playable(queue[i])) return load(queue, i, state.playlistId);
    }
    set({ playing: false, error: 'Nothing else in this list can play offline' });
};

export const next = () => step(nextIndex);

export const previous = () => {
    if (player.currentTime > RESTART_AFTER_S) return seek(0);
    return step(prevIndex);
};

export const stop = () => {
    generation++;
    player.pause();
    player.replace(null);
    set(IDLE);
    setProgress({ position: 0, duration: 0 });
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const subscribeProgress = (listener: () => void) => {
    progressListeners.add(listener);
    return () => { progressListeners.delete(listener); };
};

export const useOfflinePlayer = (): OfflinePlayerState => useSyncExternalStore(subscribe, () => state, () => state);
/** Position and length of the current song, updated four times a second while it plays. */
export const useOfflineProgress = (): OfflineProgress => useSyncExternalStore(subscribeProgress, () => progress, () => progress);

export const offlinePlaybackSupported = true;
