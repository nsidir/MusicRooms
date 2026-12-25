import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/** How long the buttons stay after the cursor moved or the screen was tapped. */
const AWAKE_MS = 3000;

/**
 * Web: a video frame that fills the screen, frame and all, so what lies over
 * the video comes along. Spread `listeners` onto the frame that `frameRef`
 * points to.
 */
export function useFullscreenFrame() {
    const frameRef = useRef<any>(null);
    const [fullscreen, setFullscreen] = useState(false);
    const [awake, setAwake] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const wake = useCallback(() => {
        setAwake(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setAwake(false), AWAKE_MS);
    }, []);
    useEffect(() => () => clearTimeout(timer.current), []);

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const onChange = () => {
            const full = !!document.fullscreenElement && document.fullscreenElement === frameRef.current;
            setFullscreen(full);
            if (full) wake();
        };
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, [wake]);

    const toggle = () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else frameRef.current?.requestFullscreen?.();
    };

    return {
        frameRef,
        fullscreen,
        /** Not in the app, nor in browsers that only let a video element fill the screen (iPhone). */
        canToggle: Platform.OS === 'web' && typeof document !== 'undefined' && !!document.fullscreenEnabled,
        toggle,
        /** The cursor moved or the screen was tapped a moment ago: buttons show. */
        awake,
        listeners: fullscreen ? { onPointerMove: wake, onPointerDown: wake } : undefined,
    };
}
