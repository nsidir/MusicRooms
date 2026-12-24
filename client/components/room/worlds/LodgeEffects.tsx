import React, { useMemo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { WORLDS } from '../../../systems/room/worlds';
import { WORLD_ART } from './art';
import { loop, once } from './motion';
import { useCircle } from './useCircle';
import { usePassing, useRoomPlay } from './usePlay';

const VISIT = 7;
const FLIGHT = 5;

const NIGHT: CSSAnimationKeyframes = { '0%': { opacity: 0 }, '14%': { opacity: 0.92 }, '80%': { opacity: 0.92 }, '100%': { opacity: 0 } };
const DUSK: CSSAnimationKeyframes = { '0%': { opacity: 0 }, '25%': { opacity: 0.5 }, '75%': { opacity: 0.5 }, '100%': { opacity: 0 } };
/** Comes closer in jerks, as if the film ran the other way. */
const COME: CSSAnimationKeyframes = {
    '0%': { opacity: 0, transform: [{ scale: 0.7 }, { rotate: '0deg' }] }, '26%': { opacity: 0, transform: [{ scale: 0.7 }, { rotate: '0deg' }] }, '32%': { opacity: 1, transform: [{ scale: 0.74 }, { rotate: '-3deg' }] },
    '42%': { opacity: 1, transform: [{ scale: 0.76 }, { rotate: '-2deg' }] }, '45%': { opacity: 1, transform: [{ scale: 0.88 }, { rotate: '3deg' }] }, '56%': { opacity: 1, transform: [{ scale: 0.9 }, { rotate: '2deg' }] },
    '59%': { opacity: 1, transform: [{ scale: 1.02 }, { rotate: '-2deg' }] }, '78%': { opacity: 1, transform: [{ scale: 1.05 }, { rotate: '1deg' }] }, '88%': { opacity: 0, transform: [{ scale: 1.15 }, { rotate: '0deg' }] }, '100%': { opacity: 0, transform: [{ scale: 1.15 }, { rotate: '0deg' }] },
};
const FLAP: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-26deg' }, { scaleY: 1 }] }, to: { transform: [{ rotate: '24deg' }, { scaleY: 0.8 }] } };

interface Size { width: number; height: number }

/** The curtain closes over the scene, opens on whoever came, and leaves with them. */
function Visit({ spirit, width, height }: { spirit: string } & Size) {
    const half = width / 2 + 8;
    const curtain = useMemo(() => [-1, 1].map((side): CSSAnimationKeyframes => {
        const at = (open: number) => ({ transform: [{ translateX: side * open * half }] });
        return { '0%': at(1), '16%': at(0), '24%': at(0), '42%': at(0.62), '78%': at(0.62), '96%': at(1), '100%': at(1) };
    }), [half]);
    const { width: w, height: h } = WORLDS.lodge.decorations.find(d => d.id === spirit)!;
    const scale = (height * 0.84) / h;
    return (
        <>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0C0103' }, once(NIGHT, VISIT, 0, 'linear')]} />
            <Animated.View style={[{ position: 'absolute', left: (width - w * scale) / 2, top: height * 0.08 }, once(COME, VISIT, 0, 'linear')]}>
                <View style={{ position: 'absolute', left: w * scale * 0.5, top: h * scale * 0.5, width: 0, height: 0, boxShadow: '0 0 60px 45px rgba(255, 60, 70, 0.35)' }} />
                <Image source={WORLD_ART.lodge[spirit]} style={{ width: w * scale, height: h * scale }} resizeMode="contain" />
            </Animated.View>
            {curtain.map((path, i) => (
                <Animated.View key={i} style={[{ position: 'absolute', top: 0, [i ? 'right' : 'left']: -8, width: half + 8, height }, once(path, VISIT)]}>
                    <Image source={WORLD_ART.lodge.drape} style={{ width: half + 8, height, transform: [{ scaleX: i ? -1 : 1 }] }} resizeMode="stretch" />
                </Animated.View>
            ))}
        </>
    );
}

/** A big owl through the dark, across the scene. */
function Flight({ width, height }: Size) {
    const size = height / 210;
    const fly = useMemo((): CSSAnimationKeyframes => {
        const at = (x: number, y: number, scale: number, tilt: number) => ({ transform: [{ translateX: x * (width + 520) - 260 }, { translateY: y * height }, { scale }, { rotate: `${tilt}deg` }] });
        return { '0%': at(0, -0.2, 0.7, 14), '30%': at(0.3, 0.06, 1, 6), '50%': at(0.5, 0.12, 1.12, 0), '70%': at(0.7, 0.05, 1, -8), '100%': at(1, -0.3, 0.75, -16) };
    }, [width, height]);
    const wing = { position: 'absolute' as const, top: 34, width: 150, height: 70 };
    return (
        <>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0C0103' }, once(DUSK, FLIGHT, 0, 'linear')]} />
            <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, once(fly, FLIGHT, 0, 'linear')]}>
                <View style={{ width: 96, height: 120, marginLeft: -48, transform: [{ scale: size }] }}>
                    <View style={{ position: 'absolute', left: 76, top: 0, transformOrigin: 'left' }}>
                        <Animated.View style={[wing, { left: 0, transformOrigin: [4, 30, 0] }, loop(FLAP, 0.42)]}><Image source={WORLD_ART.lodge['owl-wing']} style={{ width: 150, height: 70 }} /></Animated.View>
                    </View>
                    <View style={{ position: 'absolute', left: 20, top: 0, width: 0, transform: [{ scaleX: -1 }] }}>
                        <Animated.View style={[wing, { left: 0, transformOrigin: [4, 30, 0] }, loop(FLAP, 0.42)]}><Image source={WORLD_ART.lodge['owl-wing']} style={{ width: 150, height: 70 }} /></Animated.View>
                    </View>
                    <Image source={WORLD_ART.lodge['owl-body']} style={{ width: 96, height: 120 }} />
                </View>
            </Animated.View>
        </>
    );
}

/** Who comes to the Black Lodge. */
export function LodgeEffects({ width, height }: Size) {
    const still = useReducedMotion();
    const [visits, addVisit] = usePassing<{ spirit: string }>(VISIT * 1000);
    const [flights, addFlight] = usePassing(FLIGHT * 1000);
    useCircle(spirit => addVisit({ spirit }, 1));
    useRoomPlay(({ act }) => { if (act === 'owl') addFlight({}, 1); });
    return (
        <>
            {!still && flights.map(f => <Flight key={f.key} width={width} height={height} />)}
            {visits.map(({ key, spirit }) => still
                ? <Image key={key} source={WORLD_ART.lodge[spirit]} style={{ position: 'absolute', left: 0, right: 0, top: 8, width: '100%', height: height - 16 }} resizeMode="contain" />
                : <Visit key={key} spirit={spirit} width={width} height={height} />)}
        </>
    );
}
