import React, { memo, useMemo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { snowflakes } from '../../systems/room/christmas';
import { Season, windowSeason } from '../../systems/room/decor';
import { DRIFT_ART, WINDOW_ART } from './decorArt';

export const WINDOW = { width: 220, height: 136 };
/** The panes, inside the frame. */
const PANES = { left: 16, top: 9, width: 188, height: 113 };

/** What falls outside: how much, how big and how fast. */
const FALLING: Partial<Record<Season, { count: number; size: number; pace: number }>> = {
    winter: { count: 34, size: 0.42, pace: 0.45 },
    autumn: { count: 7, size: 9, pace: 0.6 },
    spring: { count: 7, size: 6, pace: 0.7 },
};

const DRIFT: CSSAnimationKeyframes = { from: { transform: [{ translateX: -64 }] }, to: { transform: [{ translateX: 200 }] } };

/** A window on the wall. Its weather moves; for less motion it is a still picture. */
export const DenWindow = memo(function DenWindow({ id, scale }: { id: string; scale: number }) {
    const still = useReducedMotion();
    const season = windowSeason(id);
    const falling = FALLING[season];
    const things = useMemo(() => (falling ? snowflakes(falling.count).map(f => {
        const at = (part: number, side: number) => ({
            transform: [{ translateX: side * f.sway * 0.3 }, { translateY: part * (PANES.height + 16) - 10 }, { rotate: `${part * 300}deg` }],
        });
        const path: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(0.25, 1), '50%': at(0.5, 0), '75%': at(0.75, -1), '100%': at(1, 0) };
        const size = season === 'winter' ? f.size * falling.size + 0.8 : falling.size;
        return { ...f, size, path, rest: at(f.start, 0), seconds: f.seconds * falling.pace };
    }) : []), [falling, season]);
    const cloudy = season === 'summer' || season === 'spring';

    return (
        <View
            accessible accessibilityRole="image" accessibilityLabel={`A window with ${season} outside`}
            style={{ width: WINDOW.width * scale, height: WINDOW.height * scale }}
        >
            <View style={{ ...WINDOW, transformOrigin: [0, 0, 0], transform: [{ scale }] }}>
                <View style={{ position: 'absolute', ...PANES, overflow: 'hidden' }}>
                    <Image source={WINDOW_ART[season]} style={{ position: 'absolute', left: -PANES.left, top: -PANES.top, ...WINDOW }} />
                    {cloudy && [0, 1].map(i => (
                        <Animated.View
                            key={i}
                            style={[
                                { position: 'absolute', top: 8 + i * 15, left: 0 },
                                still ? { transform: [{ translateX: 100 - i * 80 }] } : {
                                    animationName: DRIFT, animationDuration: `${46 + i * 22}s`, animationDelay: `${-12 - i * 34}s`,
                                    animationIterationCount: 'infinite', animationTimingFunction: 'linear',
                                },
                            ]}
                        >
                            <Image source={WINDOW_ART.cloud} style={{ width: 48 - i * 14, height: 19 - i * 5.6 }} />
                        </Animated.View>
                    ))}
                    {things.map((f, i) => (
                        <Animated.View
                            key={i}
                            style={[
                                { position: 'absolute', top: 0, left: `${f.x * 100}%`, width: f.size, height: f.size },
                                season === 'winter' ? { borderRadius: f.size / 2, backgroundColor: '#FFFFFF' } : null,
                                still ? f.rest : {
                                    animationName: f.path, animationDuration: `${f.seconds}s`, animationDelay: `${-f.start * f.seconds}s`,
                                    animationIterationCount: 'infinite', animationTimingFunction: 'linear',
                                },
                            ]}
                        >
                            {season !== 'winter' && (
                                <Image source={DRIFT_ART[season === 'autumn' ? 'leaves' : 'petals'][i % 2]} style={{ width: f.size, height: f.size }} />
                            )}
                        </Animated.View>
                    ))}
                </View>
                <Image source={WINDOW_ART.frame} style={[StyleSheet.absoluteFill, WINDOW]} />
            </View>
        </View>
    );
});
