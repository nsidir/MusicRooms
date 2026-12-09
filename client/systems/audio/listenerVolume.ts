/**
 * This listener's own volume, for music decks, the audio engine and Cinema
 * mode alike. It sits on top of everything the room controls (mix gains,
 * preview ducking), so a crossfade still plays, just quieter. Persisted in
 * the browser on web.
 */
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export interface ListenerVolume {
    volume: number; // 0..1
    muted: boolean;
}

const STORAGE_KEY = 'musicrooms.volume';
// Where the Cinema-only control kept it before music got one
const LEGACY_KEY = 'musicrooms.cinema.volume';

const load = (): ListenerVolume => {
    if (Platform.OS !== 'web') return { volume: 1, muted: false };
    try {
        const storage = globalThis.localStorage;
        const raw = JSON.parse(storage?.getItem(STORAGE_KEY) || storage?.getItem(LEGACY_KEY) || 'null');
        if (raw && typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) {
            return { volume: raw.volume, muted: !!raw.muted };
        }
    } catch {
        // storage unavailable
    }
    return { volume: 1, muted: false };
};

let state: ListenerVolume = load();
const listeners = new Set<() => void>();

export const getListenerVolume = (): ListenerVolume => state;

/** The level to apply (0..1): 0 while muted. */
export const listenerLevel = (v: ListenerVolume = state): number => (v.muted ? 0 : v.volume);

export const setListenerVolume = (next: ListenerVolume) => {
    state = { volume: Math.min(1, Math.max(0, next.volume)), muted: next.muted };
    if (Platform.OS === 'web') {
        try {
            globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {
            // storage unavailable
        }
    }
    listeners.forEach(l => l());
};

export const subscribeListenerVolume = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useListenerVolume = (): ListenerVolume =>
    useSyncExternalStore(subscribeListenerVolume, getListenerVolume, getListenerVolume);
