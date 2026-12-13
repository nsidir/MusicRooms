import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

/** A phone's shorter side is at most this (dp); tablets keep their layout and orientation. */
export const PHONE_MAX_SHORT_SIDE = 600;

/**
 * Phones: while `enabled` (a video shows), the screen turns with the phone
 * (when the phone's auto-rotate is on), and sideways the video goes full
 * screen. Otherwise the app stays upright. Returns whether it's full screen.
 */
export const useRotateToFullscreen = (enabled: boolean): boolean => {
    const { width, height } = useWindowDimensions();
    const turnable = enabled && Math.min(width, height) <= PHONE_MAX_SHORT_SIDE;

    useEffect(() => {
        if (!turnable) return;
        // DEFAULT: as the phone's own rotation setting says
        ScreenOrientation.unlockAsync().catch(() => { });
        return () => {
            ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => { });
        };
    }, [turnable]);

    return turnable && width > height;
};
