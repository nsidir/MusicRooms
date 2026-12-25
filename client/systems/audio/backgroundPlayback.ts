/**
 * This device's choice to keep the room's music playing while the app is in
 * the background (native). On by default; remembered on the device.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'musicrooms.backgroundPlayback';

let enabled = true;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
        if (raw === 'false' && enabled) {
            enabled = false;
            notify();
        }
    })
    .catch(() => { /* storage unavailable: keep the default */ });

export const getBackgroundPlayback = (): boolean => enabled;

export const setBackgroundPlayback = (next: boolean) => {
    enabled = next;
    AsyncStorage.setItem(STORAGE_KEY, String(next)).catch(() => { });
    notify();
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useBackgroundPlayback = (): boolean => useSyncExternalStore(subscribe, getBackgroundPlayback, getBackgroundPlayback);
