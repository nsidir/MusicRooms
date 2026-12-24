import React, { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { snowflakes } from '../../../systems/room/christmas';
import type { WorldId } from '../../../systems/room/worlds';
import { DRIFT_ART } from '../decorArt';
import { WORLD_ART } from './art';
import { PARTY } from './looks';
import { loop, once } from './motion';
import { LodgeEffects } from './LodgeEffects';
import { useHype } from './useHype';
import { usePassing, useRoomPlay } from './usePlay';

const FLIGHT = 3;
/** Fireworks are drawn for a page; in the scene they are this much smaller. */
const SHELL_SCALE = 0.36;

const FLICKER: CSSAnimationKeyframes = { from: { transform: [{ scaleY: 0.85 }] }, to: { transform: [{ scaleY: 1.2 }] } };
const PUFF: CSSAnimationKeyframes = { '0%': { opacity: 0.85, transform: [{ scale: 0.3 }] }, '100%': { opacity: 0, transform: [{ scale: 2.6 }] } };
const SHAKE: CSSAnimationKeyframes = { from: { transform: [{ translateX: -2 }] }, to: { transform: [{ translateX: 2 }] } };

/** A rocket goes up through the scene. */
function Launch({ width, height }: { width: number; height: number }) {
    const still = useReducedMotion();
    const fly = useMemo((): CSSAnimationKeyframes => ({
        '0%': { transform: [{ translateY: 110 }, { rotate: '0deg' }] }, '25%': { transform: [{ translateY: 20 }, { rotate: '1deg' }] },
        '100%': { transform: [{ translateY: -height - 120 }, { rotate: '6deg' }] },
    }), [height]);
    if (still) return null;
    return (
        <>
            {[-24, -9, 6, 20].map((x, i) => (
                <Animated.View key={x} style={[{ position: 'absolute', left: width / 2 + x - 12, bottom: -8, width: 24, height: 24, borderRadius: 12, backgroundColor: '#D9DEF2' }, once(PUFF, 1.8, 0.3 + i * 0.12)]} />
            ))}
            <Animated.View style={[{ position: 'absolute', left: width / 2 - 24, bottom: 0, width: 48 }, once(fly, FLIGHT, 0, 'ease-in')]}>
                <Animated.View style={loop(SHAKE, 0.07)}>
                    <Image source={WORLD_ART.orbit.rocket} style={{ width: 48, height: 63 }} />
                    <Animated.View style={[{ position: 'absolute', left: 13, top: 58, transformOrigin: [11, 0, 0] }, loop(FLICKER, 0.09)]}>
                        <Image source={WORLD_ART.orbit.flame} style={{ width: 22, height: 36 }} />
                    </Animated.View>
                </Animated.View>
            </Animated.View>
        </>
    );
}

type Shower = 'paper' | 'petals' | 'coins';

/** Something raining through the scene, once. */
function Rain({ of, height }: { of: Shower; height: number }) {
    const still = useReducedMotion();
    const pieces = useMemo(() => snowflakes(of === 'petals' ? 14 : 34).map((f, i) => {
        const at = (part: number, side: number) => ({
            transform: [{ translateX: side * f.sway * 2 }, { translateY: part * (height + 40) - 20 }, { rotate: `${part * 900 * (i % 2 ? 1 : -1)}deg` }],
        });
        const path: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(0.3, 1), '50%': at(0.55, 0), '75%': at(0.78, -1), '100%': at(1, 0) };
        return { ...f, path };
    }), [of, height]);
    if (still) return null;
    return pieces.map((f, i) => (
        <Animated.View key={i} style={[{ position: 'absolute', top: 0, left: `${f.x * 100}%` }, once(f.path, 1.6 + f.start, f.start * 0.7, 'linear')]}>
            {of === 'petals'
                ? <Image source={DRIFT_ART.petals[i % 2]} style={{ width: 9 + f.size, height: 9 + f.size }} resizeMode="contain" />
                : of === 'coins' ? <View style={{ width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: '#D9902A', backgroundColor: '#FFE14D' }} />
                : <View style={{ width: 4 + (i % 3) * 2, height: 7, borderRadius: i % 4 ? 1 : 6, backgroundColor: PARTY[i % PARTY.length] }} />}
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
        <View style={{ position: 'absolute', left: x, top: y, transform: [{ scale: SHELL_SCALE }] }}>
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

/** What people's acts bring into the scene. Touches go through it. */
export const WorldEffects = memo(function WorldEffects({ world, width, height }: { world: WorldId; width: number; height: number }) {
    const still = useReducedMotion();
    const [launches, addLaunch] = usePassing(FLIGHT * 1000 + 200);
    const [rains, addRain] = usePassing<{ of: Shower }>(3400);
    const [shows, addShow] = usePassing(4800);
    useHype(() => { if (world === 'stage') addShow({}, 1); });
    useRoomPlay(({ act }) => {
        if (act === 'launch') addLaunch({}, 1);
        if (act === 'confetti') addRain({ of: 'paper' }, 3);
        if (act === 'harvest') addRain({ of: 'petals' }, 2);
        if (act === 'coins') addRain({ of: 'coins' }, 3);
    });
    return (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
            {launches.map(l => <Launch key={l.key} width={width} height={height} />)}
            {rains.map(r => <Rain key={r.key} of={r.of} height={height} />)}
            {!still && shows.map(s => SHELLS.map((shell, i) => (
                <Shell key={`${s.key}-${i}`} x={shell.x * width} y={shell.y * height} color={PARTY[i % PARTY.length]} delay={i * 0.33} />
            )))}
            {world === 'lodge' && <LodgeEffects width={width} height={height} />}
        </View>
    );
});
