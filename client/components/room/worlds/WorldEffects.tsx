import React, { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { snowflakes } from '../../../systems/room/christmas';
import type { WorldId } from '../../../systems/room/worlds';
import { DRIFT_ART } from '../decorArt';
import { useRoomStyle } from '../roomStyle';
import { WORLD_ART } from './art';
import { PARTY } from './looks';
import { loop, once } from './motion';
import { useHype } from './useHype';
import { usePassing, useRoomPlay } from './usePlay';

const COUNT = 3;
const LAUNCH_MS = 8000;

const TICK: CSSAnimationKeyframes = { '0%': { opacity: 0, transform: [{ scale: 2 }] }, '25%': { opacity: 1, transform: [{ scale: 1 }] }, '80%': { opacity: 1, transform: [{ scale: 1 }] }, '100%': { opacity: 0, transform: [{ scale: 0.6 }] } };
const FLICKER: CSSAnimationKeyframes = { from: { transform: [{ scaleY: 0.85 }] }, to: { transform: [{ scaleY: 1.2 }] } };
const PUFF: CSSAnimationKeyframes = { '0%': { opacity: 0.85, transform: [{ scale: 0.3 }] }, '100%': { opacity: 0, transform: [{ scale: 2.6 }] } };
const SHAKE: CSSAnimationKeyframes = { from: { transform: [{ translateX: -2 }] }, to: { transform: [{ translateX: 2 }] } };

/** Three, two, one, and the rocket goes up the page. */
function Launch({ by, width, height }: { by: string; width: number; height: number }) {
    const still = useReducedMotion();
    const { titleFont } = useRoomStyle();
    const fly = useMemo((): CSSAnimationKeyframes => ({
        '0%': { transform: [{ translateY: 0 }, { rotate: '0deg' }] }, '20%': { transform: [{ translateY: -height * 0.06 }, { rotate: '1deg' }] },
        '100%': { transform: [{ translateY: -height - 260 }, { rotate: '6deg' }] },
    }), [height]);
    if (still) return null;
    return (
        <>
            {[3, 2, 1].map((n, i) => (
                <Animated.View key={n} style={[{ position: 'absolute', left: 0, right: 0, top: height * 0.4, alignItems: 'center' }, once(TICK, 1, i)]}>
                    <Text style={{ color: '#FFF1B8', fontSize: 96, fontFamily: titleFont, fontWeight: titleFont ? undefined : '800', textShadowColor: 'rgba(255, 143, 163, 0.9)', textShadowRadius: 24 }}>{n}</Text>
                    <Text style={{ color: '#F4F6FF', fontSize: 14 }}>{by} is launching the rocket</Text>
                </Animated.View>
            ))}
            {[-46, -18, 12, 40].map((x, i) => (
                <Animated.View key={x} style={[{ position: 'absolute', left: width / 2 + x - 24, bottom: -20, width: 48, height: 48, borderRadius: 24, backgroundColor: '#D9DEF2' }, once(PUFF, 1.8, COUNT + i * 0.12)]} />
            ))}
            <Animated.View style={[{ position: 'absolute', left: width / 2 - 48, bottom: 10, width: 96 }, once(fly, 3.6, COUNT, 'ease-in')]}>
                <Animated.View style={loop(SHAKE, 0.07)}>
                    <Image source={WORLD_ART.orbit.rocket} style={{ width: 96, height: 126 }} />
                    <Animated.View style={[{ position: 'absolute', left: 26, top: 116, transformOrigin: [22, 0, 0] }, loop(FLICKER, 0.09)]}>
                        <Image source={WORLD_ART.orbit.flame} style={{ width: 44, height: 72 }} />
                    </Animated.View>
                </Animated.View>
            </Animated.View>
        </>
    );
}

/** Paper (or petals) raining over the page, once. */
function Rain({ petals, height }: { petals?: boolean; height: number }) {
    const still = useReducedMotion();
    const pieces = useMemo(() => snowflakes(petals ? 22 : 54).map((f, i) => {
        const at = (part: number, side: number) => ({
            transform: [{ translateX: side * f.sway * 2 }, { translateY: part * (height + 80) - 40 }, { rotate: `${part * 900 * (i % 2 ? 1 : -1)}deg` }],
        });
        const path: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(0.3, 1), '50%': at(0.55, 0), '75%': at(0.78, -1), '100%': at(1, 0) };
        return { ...f, path };
    }), [petals, height]);
    if (still) return null;
    return pieces.map((f, i) => (
        <Animated.View key={i} style={[{ position: 'absolute', top: 0, left: `${f.x * 100}%` }, once(f.path, 2.4 + f.start * 1.6, f.start * 0.7, 'linear')]}>
            {petals
                ? <Image source={DRIFT_ART.petals[i % 2]} style={{ width: 13 + f.size, height: 13 + f.size }} resizeMode="contain" />
                : <View style={{ width: 7 + (i % 3) * 2, height: 11, borderRadius: i % 4 ? 1 : 6, backgroundColor: PARTY[i % PARTY.length] }} />}
        </Animated.View>
    ));
}

const RISE: CSSAnimationKeyframes = { from: { opacity: 1, transform: [{ translateY: 260 }] }, '90%': { opacity: 1 }, to: { opacity: 0, transform: [{ translateY: 0 }] } };

/** Two rings of sparks that fly out, hang, and fall as they go out. */
const SPARKS = Array.from({ length: 30 }, (_, i) => {
    const outer = i < 18;
    const angle = (outer ? i / 18 : (i - 18) / 12) * Math.PI * 2 + (outer ? 0 : 0.2);
    const far = outer ? 130 + (i % 3) * 14 : 70 + (i % 2) * 12;
    const at = (part: number, drop: number) => [{ translateX: Math.cos(angle) * far * part }, { translateY: Math.sin(angle) * far * part + drop }, { rotate: `${angle}rad` }];
    const path: CSSAnimationKeyframes = {
        '0%': { opacity: 1, transform: at(0, 0) }, '35%': { opacity: 1, transform: at(0.8, 0) },
        '65%': { opacity: 0.9, transform: at(1, 12) }, '100%': { opacity: 0, transform: at(1.04, 46) },
    };
    return { path, outer };
});

const SHELLS = [{ x: 0.5, y: 0.3 }, { x: 0.22, y: 0.24 }, { x: 0.78, y: 0.2 }, { x: 0.36, y: 0.42 }, { x: 0.66, y: 0.4 }, { x: 0.5, y: 0.18 }, { x: 0.12, y: 0.4 }, { x: 0.88, y: 0.38 }];

/** A shell that has gone up, bursting: its sparks start when it is there. */
function Shell({ x, y, color, delay }: { x: number; y: number; color: string; delay: number }) {
    const [burst, setBurst] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setBurst(true), delay * 1000 + 700);
        return () => clearTimeout(timer);
    }, [delay]);
    return (
        <View style={{ position: 'absolute', left: x, top: y }}>
            <Animated.View style={[{ position: 'absolute', left: -2, width: 4, height: 14, borderRadius: 2, backgroundColor: color }, once(RISE, 0.7, delay)]} />
            {burst && SPARKS.map(({ path, outer }, i) => (
                <Animated.View
                    key={i}
                    style={[{
                        position: 'absolute', left: -5, top: -1.5, width: outer ? 11 : 5, height: outer ? 3 : 5, borderRadius: 3,
                        backgroundColor: outer ? color : '#FFFFFF', boxShadow: `0 0 8px 1px ${color}`,
                    }, once(path, outer ? 1.6 : 1.3)]}
                />
            ))}
        </View>
    );
}

/** What people's acts do to the whole page. Touches go through it. */
export const WorldEffects = memo(function WorldEffects({ world }: { world: WorldId }) {
    const { width, height } = useWindowDimensions();
    const still = useReducedMotion();
    const [launches, addLaunch] = usePassing<{ by: string }>(LAUNCH_MS);
    const [rains, addRain] = usePassing<{ petals?: boolean }>(4800);
    const [shows, addShow] = usePassing(4800);
    useHype(() => { if (world === 'stage') addShow({}, 1); });
    useRoomPlay(({ act, username }) => {
        if (act === 'launch') addLaunch({ by: username }, 1);
        if (act === 'confetti') addRain({}, 3);
        if (act === 'harvest') addRain({ petals: true }, 2);
    });
    return (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 55 }]}>
            {launches.map(l => <Launch key={l.key} by={l.by} width={width} height={height} />)}
            {rains.map(r => <Rain key={r.key} petals={r.petals} height={height} />)}
            {!still && shows.map(s => SHELLS.map((shell, i) => (
                <Shell key={`${s.key}-${i}`} x={shell.x * width} y={shell.y * height} color={PARTY[i % PARTY.length]} delay={i * 0.33} />
            )))}
        </View>
    );
});
