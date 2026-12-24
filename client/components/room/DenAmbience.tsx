import React, { memo, useMemo } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import type { Decoration } from '../../systems/room/decoration';
import { DecorStyle } from '../../systems/room/decor';
import { isWorld } from '../../systems/room/worlds';
import { snowflakes } from '../../systems/room/christmas';
import { Snowfall, Tiles, TwinklingTiles } from './ChristmasDecor';
import { DECOR_ART, DRIFT_ART, FAIRY_GLOW } from './decorArt';
import { WORLD_ART } from './worlds/art';

/** Hung along the top of the page. */
export const Hanging = memo(function Hanging({ style, item: { id, height } }: { style: DecorStyle; item: Decoration }) {
    const { width } = useWindowDimensions();
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, overflow: 'hidden' }}>
            <Tiles source={isWorld(style) ? WORLD_ART[style][id] : DECOR_ART[id]} width={240} height={height} span={width} />
            {id === 'fairy' && FAIRY_GLOW.map((source, i) => (
                <TwinklingTiles key={i} source={source} delay={i * -1.8} width={240} height={height} span={width} />
            ))}
        </View>
    );
});

const GLOW: CSSAnimationKeyframes = { '0%': { opacity: 0 }, '35%': { opacity: 1 }, '60%': { opacity: 0.25 }, '80%': { opacity: 0.9 }, '100%': { opacity: 0 } };

/** Over the whole page; touches go through it. Few and slow, so the chat stays easy to read. */
export const DenAir = memo(function DenAir({ id }: { id: string }) {
    const { width, height } = useWindowDimensions();
    const still = useReducedMotion();
    const glowing = id === 'fireflies';
    const count = Math.round(Math.min(26, Math.max(10, width / 60)));
    const things = useMemo(() => snowflakes(count).map((f, i) => {
        const size = glowing ? 5 : 12 + f.size;
        if (glowing) {
            const y = f.start * height;
            const at = (dx: number, dy: number) => ({ transform: [{ translateX: dx * f.sway }, { translateY: y + dy * f.sway }] });
            const wander: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(1.4, -1), '50%': at(0.4, -2.2), '75%': at(-1.2, -0.8), '100%': at(0, 0) };
            return { ...f, size, path: wander, rest: at(0, 0) };
        }
        const turn = i % 2 ? 1 : -1;
        const at = (part: number, side: number) => ({
            transform: [{ translateX: side * f.sway * 1.6 }, { translateY: part * (height + 60) - 30 }, { rotate: `${turn * part * 540 + side * 25}deg` }],
        });
        const fall: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(0.25, 1), '50%': at(0.5, 0), '75%': at(0.75, -1), '100%': at(1, 0) };
        return { ...f, size, path: fall, rest: at(f.start, 0) };
    }), [count, glowing, height]);

    if (id === 'snow') return <Snowfall />;
    return (
        <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 50 }]}
        >
            {things.map((f, i) => (
                <Animated.View
                    key={i}
                    style={[
                        { position: 'absolute', top: 0, left: `${f.x * 100}%`, width: f.size, height: f.size },
                        still ? f.rest : {
                            animationName: f.path, animationDuration: `${f.seconds * 1.4}s`, animationDelay: `${-f.start * f.seconds * 1.4}s`,
                            animationIterationCount: 'infinite', animationTimingFunction: glowing ? 'ease-in-out' : 'linear',
                        },
                    ]}
                >
                    {glowing ? (
                        <Animated.View
                            style={[
                                { width: 5, height: 5, borderRadius: 3, backgroundColor: '#FFF3A8', boxShadow: '0 0 10px 4px rgba(255, 214, 92, 0.6)' },
                                still ? null : {
                                    animationName: GLOW, animationDuration: `${f.seconds / 3}s`, animationDelay: `${-f.start * 5}s`, animationIterationCount: 'infinite',
                                },
                            ]}
                        />
                    ) : (
                        <Image source={DRIFT_ART[id][i % 2]} style={{ width: f.size, height: f.size }} resizeMode="contain" />
                    )}
                </Animated.View>
            ))}
        </View>
    );
});
