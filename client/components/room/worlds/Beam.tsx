import React from 'react';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { loop } from './motion';

const SWING: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-16deg' }] }, to: { transform: [{ rotate: '16deg' }] } };

/** A spotlight's beam from above, swinging slowly. */
export function Beam({ left, height, color, seconds, delay = 0, opacity = 0.3 }: { left: number; height: number; color: string; seconds: number; delay?: number; opacity?: number }) {
    const still = useReducedMotion();
    const half = height * 0.24;
    return (
        <Animated.View
            pointerEvents="none"
            style={[{
                position: 'absolute', left: left - half, top: -6, width: 0, height: 0, opacity,
                borderLeftWidth: half, borderRightWidth: half, borderBottomWidth: height * 1.15,
                borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
                transformOrigin: [half, 0, 0],
            }, still ? null : loop(SWING, seconds, { delay })]}
        />
    );
}
