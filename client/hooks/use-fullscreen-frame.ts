import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/** How long the buttons stay after the cursor moved or the screen was tapped. */
const AWAKE_MS = 3000;

/**
 * A video frame that fills the screen: on the web through the browser, frame
 * and all, so what lies over the video comes along; on phones when `turned`
 * sideways. Spread `listeners` onto the frame that `frameRef` points to.
 */
export function useFullscreenFrame(turned: boolean) {
    const frameRef = useRef<any>(null);
    const [webFullscreen, setWebFullscreen] = useState(false);
    const [awake, setAwake] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const fullscreen = turned || webFullscreen;

    const wake = useCallback(() => {
        setAwake(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setAwake(false), AWAKE_MS);
    }, []);
    useEffect(() => () => clearTimeout(timer.current), []);
    // The buttons show for a moment when the phone is turned, so they are known to be there
    useEffect(() => { if (turned) wake(); }, [turned, wake]);

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const onChange = () => {
            const full = !!document.fullscreenElement && document.fullscreenElement === frameRef.current;
            setWebFullscreen(full);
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
        webFullscreen,
        /** Not on phones, nor in browsers that only let a video element fill the screen (iPhone). */
        canToggle: Platform.OS === 'web' && typeof document !== 'undefined' && !!document.fullscreenEnabled,
        toggle,
        /** The cursor moved or the screen was tapped a moment ago: buttons show. */
        awake,
        listeners: !fullscreen ? undefined : Platform.OS === 'web' ? { onPointerMove: wake, onPointerDown: wake } : { onTouchStart: wake },
    };
}
