import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { pushRecent } from './reactions';

const KEY = 'recentEmoji';

// Shared across hook instances (picker + reaction sheet) within the session
let cache: string[] | null = null;
const listeners = new Set<(list: string[]) => void>();

/** Recently used emoji (most recent first), persisted per device. */
export const useRecentEmoji = () => {
    const [recent, setRecent] = useState<string[]>(cache ?? []);

    useEffect(() => {
        listeners.add(setRecent);
        if (cache === null) {
            AsyncStorage.getItem(KEY)
                .then(raw => {
                    const list = raw ? JSON.parse(raw) : [];
                    cache = Array.isArray(list) ? list.filter((e: unknown) => typeof e === 'string') : [];
                    listeners.forEach(l => l(cache!));
                })
                .catch(() => { cache = []; });
        }
        return () => { listeners.delete(setRecent); };
    }, []);

    const remember = useCallback((emoji: string) => {
        cache = pushRecent(cache ?? [], emoji);
        listeners.forEach(l => l(cache!));
        AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => { });
    }, []);

    return { recent, remember };
};
