import React, { ReactNode, memo, useMemo } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { Flake, snowflakes } from '../../../systems/room/christmas';
import type { WorldId } from '../../../systems/room/worlds';
import { DenAir } from '../DenAmbience';
import { WORLD_ART } from './art';
import { Beam } from './Beam';
import { PARTY } from './looks';
import { loop } from './motion';

type Path = 'fall' | 'rise' | 'cross' | 'wander';

interface Kind {
    path: Path;
    /** One for this many px of page width. */
    every: number;
    /** Times as slow as snow. */
    slow: number;
    draw: (flake: Flake, i: number) => ReactNode;
}

const dot = (size: number, color: string, glow?: string, extra?: object) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, boxShadow: glow ? `0 0 ${size * 2}px ${size / 2}px ${glow}` : undefined, ...extra }} />
);
const bubble = (size: number, line: string, fill: string) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: line, backgroundColor: fill }}>
        <View style={{ position: 'absolute', left: size * 0.18, top: size * 0.14, width: size * 0.22, height: size * 0.22, borderRadius: size, backgroundColor: '#FFFFFF' }} />
    </View>
);
const FISH = ['clownfish', 'tang', 'puffer'];

const KINDS: Record<string, Kind> = {
    bubbles: { path: 'rise', every: 55, slow: 1, draw: f => bubble(f.size * 2 + 2, 'rgba(214, 245, 255, 0.75)', 'rgba(170, 230, 255, 0.14)') },
    plankton: { path: 'wander', every: 50, slow: 1.2, draw: (f, i) => dot(3 + f.size * 0.3, ['#A8FFF2', '#BFD8FF', '#E2C4FF'][i % 3], ['rgba(95, 242, 224, 0.7)', 'rgba(127, 184, 255, 0.7)', 'rgba(196, 139, 255, 0.7)'][i % 3]) },
    minnows: { path: 'cross', every: 160, slow: 1.8, draw: (f, i) => <Image source={WORLD_ART.reef[FISH[i % 3]]} style={{ width: 24 + f.size, height: 18 + f.size, opacity: 0.8 }} resizeMode="contain" /> },
    stardust: { path: 'fall', every: 32, slow: 2.4, draw: f => dot(1.5 + f.size * 0.35, '#FFFFFF', 'rgba(190, 215, 255, 0.6)') },
    dust: { path: 'wander', every: 45, slow: 1.6, draw: (f, i) => dot(3 + f.size * 0.4, ['#F0C8FF', '#BFD0FF', '#FFC8E4'][i % 3], ['rgba(196, 120, 255, 0.7)', 'rgba(110, 140, 255, 0.7)', 'rgba(255, 110, 180, 0.6)'][i % 3]) },
    pixels: { path: 'fall', every: 55, slow: 1.4, draw: (f, i) => <View style={{ width: Math.round(f.size) + 1, height: Math.round(f.size) + 1, backgroundColor: PARTY[i % PARTY.length], opacity: 0.85 }} /> },
    notes: { path: 'rise', every: 85, slow: 1.3, draw: (f, i) => <Text style={{ color: PARTY[i % PARTY.length], fontSize: 13 + f.size, opacity: 0.85 }}>{i % 2 ? '♪' : '♫'}</Text> },
    dandelions: { path: 'rise', every: 80, slow: 2, draw: f => <Text style={{ color: '#FFFFF4', fontSize: 11 + f.size, opacity: 0.8 }}>❋</Text> },
    glitter: { path: 'fall', every: 34, slow: 1.3, draw: (f, i) => <View style={{ width: 3 + f.size * 0.3, height: 5 + f.size * 0.4, backgroundColor: ['#FFE9A0', '#FFFFFF', '#FFB8DC'][i % 3], opacity: 0.85 }} /> },
    embers: { path: 'rise', every: 48, slow: 1.3, draw: (f, i) => dot(2 + f.size * 0.35, ['#FFB04A', '#FF7A2C', '#FFD98A'][i % 3], 'rgba(255, 110, 30, 0.6)') },
    mist: { path: 'cross', every: 220, slow: 6, draw: () => <View style={{ width: 1, height: 1, boxShadow: '0 0 90px 70px rgba(214, 224, 230, 0.09)' }} /> },
    soap: { path: 'rise', every: 80, slow: 1.4, draw: (f, i) => bubble(10 + f.size * 2.4, ['rgba(255, 190, 240, 0.8)', 'rgba(170, 235, 255, 0.8)'][i % 2], 'rgba(255, 255, 255, 0.07)') },
};

const LAYER = [StyleSheet.absoluteFill, { overflow: 'hidden' as const, zIndex: 50 }];

/** Many small things moving over the page. */
function Particles({ kind, width, height }: { kind: Kind; width: number; height: number }) {
    const still = useReducedMotion();
    const count = Math.round(Math.min(44, Math.max(8, width / kind.every)));
    const things = useMemo(() => snowflakes(count).map((f, i) => {
        const y = f.start * height;
        const at = (part: number, side: number) => ({
            transform: kind.path === 'cross'
                ? [{ translateX: part * (width + 120) - 60 - f.x * width }, { translateY: y + side * 14 }]
                : [{ translateX: side * f.sway }, { translateY: (kind.path === 'rise' ? 1 - part : part) * (height + 60) - 30 }, { rotate: kind.path === 'fall' ? `${part * 360 * (i % 2 ? 1 : -1)}deg` : '0deg' }],
        });
        const near = (dx: number, dy: number, opacity: number) => ({ opacity, transform: [{ translateX: dx * f.sway * 1.6 }, { translateY: y + dy * f.sway * 1.6 }] });
        const path: CSSAnimationKeyframes = kind.path === 'wander'
            ? { '0%': near(0, 0, 0.2), '25%': near(1.3, -1, 1), '50%': near(0.4, -2, 0.4), '75%': near(-1.2, -0.8, 1), '100%': near(0, 0, 0.2) }
            : { '0%': at(0, 0), '25%': at(0.25, 1), '50%': at(0.5, 0), '75%': at(0.75, -1), '100%': at(1, 0) };
        return { ...f, path, rest: kind.path === 'wander' ? near(0, 0, 0.8) : at(f.start, 0) };
    }), [count, kind, width, height]);
    return things.map((f, i) => (
        <Animated.View
            key={i}
            style={[
                { position: 'absolute', top: 0, left: `${f.x * 100}%` },
                still ? f.rest : loop(f.path, f.seconds * kind.slow, { alternate: false, delay: -f.start * f.seconds * kind.slow, timing: kind.path === 'wander' ? 'ease-in-out' : 'linear' }),
            ]}
        >
            {kind.draw(f, i)}
        </Animated.View>
    ));
}

/** Streaks of light, each seen for a moment and then not for a while. */
function Meteors({ width, height }: { width: number; height: number }) {
    const still = useReducedMotion();
    const streaks = useMemo(() => snowflakes(7).map((f, i) => {
        const at = (part: number, opacity: number) => ({ opacity, transform: [{ translateX: part * 420 }, { translateY: part * 190 }, { rotate: '24deg' }] });
        const path: CSSAnimationKeyframes = { '0%': at(0, 0), '2%': at(0.15, 1), '7%': at(0.85, 1), '9%': at(1, 0), '100%': at(1, 0) };
        return { path, left: f.x * width - 160, top: f.start * height * 0.6, seconds: 11 + i * 2.3, delay: -f.start * 12 };
    }), [width, height]);
    if (still) return null;
    return streaks.map((s, i) => (
        <Animated.View key={i} style={[{ position: 'absolute', left: s.left, top: s.top, width: 130, height: 2, alignItems: 'flex-end', justifyContent: 'center' }, loop(s.path, s.seconds, { alternate: false, delay: s.delay, timing: 'linear' })]}>
            <View style={{ position: 'absolute', right: 0, width: 130, height: 1, backgroundColor: 'rgba(200, 220, 255, 0.35)' }} />
            <View style={{ position: 'absolute', right: 0, width: 60, height: 2, backgroundColor: 'rgba(235, 243, 255, 0.8)' }} />
            {dot(5, '#FFFFFF', 'rgba(190, 215, 255, 0.9)')}
        </Animated.View>
    ));
}

const LOOK: CSSAnimationKeyframes = {
    '0%': { opacity: 0, transform: [{ scaleY: 0 }] }, '6%': { opacity: 1, transform: [{ scaleY: 1 }] }, '16%': { opacity: 1, transform: [{ scaleY: 1 }] }, '17%': { opacity: 1, transform: [{ scaleY: 0.05 }] },
    '18%': { opacity: 1, transform: [{ scaleY: 1 }] }, '30%': { opacity: 1, transform: [{ scaleY: 1 }] }, '33%': { opacity: 0, transform: [{ scaleY: 0 }] }, '100%': { opacity: 0, transform: [{ scaleY: 0 }] },
};

/** Owls that look for a while from the sides of the page, blink, and are gone. */
function Eyes({ width, height }: { width: number; height: number }) {
    const still = useReducedMotion();
    return snowflakes(9).map((f, i) => {
        const size = 11 + (i % 3) * 4;
        const side = f.x * Math.max(20, width * 0.07);
        return (
            <Animated.View
                key={i}
                style={[
                    { position: 'absolute', top: height * (0.08 + f.start * 0.84), [i % 2 ? 'right' : 'left']: side, flexDirection: 'row', gap: size * 0.35 },
                    still ? { opacity: i % 2 } : loop(LOOK, 13 + i * 1.7, { alternate: false, delay: -f.start * 15 }),
                ]}
            >
                {[0, 1].map(eye => (
                    <View key={eye} style={{ width: size, height: size, borderRadius: size, backgroundColor: '#FFC21F', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 12px 3px rgba(255, 170, 30, 0.45)' }}>
                        <View style={{ width: size * 0.5, height: size * 0.5, borderRadius: size, backgroundColor: '#120608' }} />
                    </View>
                ))}
            </Animated.View>
        );
    });
}

function ScanLine({ height }: { height: number }) {
    const still = useReducedMotion();
    const path = useMemo((): CSSAnimationKeyframes => ({ from: { transform: [{ translateY: -40 }] }, to: { transform: [{ translateY: height + 40 }] } }), [height]);
    if (still) return null;
    return <Animated.View style={[{ position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: 'rgba(93, 255, 155, 0.35)', boxShadow: '0 0 26px 10px rgba(93, 255, 155, 0.16)' }, loop(path, 7, { alternate: false, timing: 'linear' })]} />;
}

/** The one that is behind everything, where it doesn't colour the video or the chat. */
export const LIGHTS_BEHIND = 'spots';

/** Big spotlights crossing the page's picture. */
export function PageLights({ width, height }: { width: number; height: number }) {
    return PARTY.slice(0, 5).map((color, i) => (
        <Beam key={color} left={width * (0.08 + i * 0.21)} height={height} color={color} seconds={6 + i} delay={-i * 2.3} opacity={0.2} />
    ));
}

/** Over the whole page; touches go through it. */
export const WorldAir = memo(function WorldAir({ world, id }: { world: WorldId; id: string }) {
    const { width, height } = useWindowDimensions();
    if (id === LIGHTS_BEHIND) return null;
    // The garden shares these with the den
    if (world === 'garden' && !KINDS[id]) return <DenAir id={id} />;
    return (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={LAYER}>
            {id === 'meteors' ? <Meteors width={width} height={height} />
                : id === 'eyes' ? <Eyes width={width} height={height} />
                : id === 'scan' ? <ScanLine height={height} />
                    : <Particles kind={KINDS[id]} width={width} height={height} />}
        </View>
    );
});
