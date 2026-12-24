import React, { ReactNode, memo } from 'react';
import { View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';

/** Again and again, there and back unless `alternate` is false. */
export const loop = (animationName: CSSAnimationKeyframes, seconds: number, { delay = 0, alternate = true, timing = 'ease-in-out' as const }: { delay?: number; alternate?: boolean; timing?: 'ease-in-out' | 'linear' } = {}) => ({
    animationName, animationDuration: `${seconds}s` as const, animationDelay: `${delay}s` as const,
    animationIterationCount: 'infinite' as const, animationTimingFunction: timing,
    animationDirection: alternate ? 'alternate' as const : 'normal' as const,
});

/** Once, and it stays as it ends. */
export const once = (animationName: CSSAnimationKeyframes, seconds: number, delay = 0, timing: 'ease-out' | 'ease-in' | 'linear' = 'ease-out') => ({
    animationName, animationDuration: `${seconds}s` as const, animationDelay: `${delay}s` as const,
    animationTimingFunction: timing, animationFillMode: 'both' as const,
});

const HOP: CSSAnimationKeyframes = {
    '0%': { transform: [{ translateY: 0 }, { rotate: '0deg' }] }, '30%': { transform: [{ translateY: -14 }, { rotate: '-8deg' }] },
    '55%': { transform: [{ translateY: 0 }, { rotate: '6deg' }] }, '75%': { transform: [{ translateY: -5 }, { rotate: '-3deg' }] },
    '100%': { transform: [{ translateY: 0 }, { rotate: '0deg' }] },
};
const FLIP: CSSAnimationKeyframes = { from: { transform: [{ rotate: '0deg' }, { scale: 1 }] }, '50%': { transform: [{ rotate: '180deg' }, { scale: 1.25 }] }, to: { transform: [{ rotate: '360deg' }, { scale: 1 }] } };

/** A jump (or a somersault) each time `count` goes up. */
export function Hop({ count, flip, children }: { count: number; flip?: boolean; children: ReactNode }) {
    const still = useReducedMotion();
    return <Animated.View key={count} style={count && !still ? once(flip ? FLIP : HOP, 0.6) : null}>{children}</Animated.View>;
}

const RAYS = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * Math.PI * 2;
    const far = 24 + (i % 3) * 9;
    const keyframes: CSSAnimationKeyframes = {
        from: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
        to: { opacity: 0, transform: [{ translateX: Math.cos(angle) * far }, { translateY: Math.sin(angle) * far }, { scale: 0.4 }] },
    };
    return keyframes;
});

/** Sparks flying off a point, once. */
export const Sparks = memo(function Sparks({ colors, scale = 1, seconds = 0.7 }: { colors: string[]; scale?: number; seconds?: number }) {
    const still = useReducedMotion();
    if (still) return null;
    return (
        <View pointerEvents="none" style={{ width: 0, height: 0, transform: [{ scale }] }}>
            {RAYS.map((ray, i) => (
                <Animated.View
                    key={i}
                    style={[{ position: 'absolute', left: -3, top: -3, width: 6, height: 6, borderRadius: 3, backgroundColor: colors[i % colors.length] }, once(ray, seconds)]}
                />
            ))}
        </View>
    );
});
