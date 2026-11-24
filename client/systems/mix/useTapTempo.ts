import { useCallback, useRef, useState } from 'react';

const RESET_AFTER_MS = 2000;
const MAX_TAPS = 12;

/** Tap along to the beat to estimate BPM (averages the last few intervals). */
export const useTapTempo = () => {
    const taps = useRef<number[]>([]);
    const [bpm, setBpm] = useState<number | null>(null);
    const [count, setCount] = useState(0);

    /** Register a tap; returns the current estimate (null until two taps). */
    const tap = useCallback((): number | null => {
        const now = Date.now();
        const last = taps.current[taps.current.length - 1];
        if (last !== undefined && now - last > RESET_AFTER_MS) taps.current = [];

        taps.current = [...taps.current, now].slice(-MAX_TAPS);
        setCount(taps.current.length);

        if (taps.current.length < 2) return null;
        const span = taps.current[taps.current.length - 1] - taps.current[0];
        const avgInterval = span / (taps.current.length - 1);
        const estimate = Math.round((60000 / avgInterval) * 10) / 10;
        setBpm(estimate);
        return estimate;
    }, []);

    const reset = useCallback(() => {
        taps.current = [];
        setCount(0);
        setBpm(null);
    }, []);

    return { bpm, taps: count, tap, reset };
};
