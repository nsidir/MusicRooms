import React, { memo } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { WORLDS, WorldId } from '../../../systems/room/worlds';
import type { Palette } from '../../../systems/room/palette';
import { WORLD_ART } from './art';
import { LIGHTS_BEHIND, PageLights } from './WorldAir';
import { CABINET } from './looks';
import { loop } from './motion';

/** Room beside the player for the stage's speakers, on wide pages, px. */
const SPEAKERS = 74;
/** And for the Lodge's curtains. */
const CURTAINS = 44;

/** The cabinet around the player, under the scene. */
export const frameStyle = (world: WorldId, desktop: boolean) => {
    const { fill, edge, radius } = CABINET[world];
    const side = !desktop ? 10 : world === 'stage' ? SPEAKERS : world === 'lodge' ? CURTAINS : world === 'orbit' ? 34 : world === 'reef' ? 24 : 16;
    return {
        padding: 14, paddingHorizontal: side, paddingBottom: world === 'garden' ? 40 : world === 'lodge' ? 30 : 18, borderWidth: 4, borderTopWidth: 0, borderColor: edge,
        borderBottomLeftRadius: radius, borderBottomRightRadius: radius, backgroundColor: fill,
        boxShadow: world === 'arcade' ? '0 0 24px 2px rgba(255, 47, 143, 0.55)' : '0 8px 24px rgba(0, 0, 0, 0.35)',
    };
};

/** The chat: the page shows a little through it. */
export const worldChat = (world: WorldId) => ({ backgroundColor: `${WORLDS[world].colors.surface}EB`, borderColor: `${WORLDS[world].colors.primary}80`, borderRadius: world === 'arcade' || world === 'lodge' ? 4 : 16 });

const PULSE: CSSAnimationKeyframes = { from: { transform: [{ scale: 0.94 }] }, to: { transform: [{ scale: 1.06 }] } };
const LEVEL: CSSAnimationKeyframes = { '0%': { transform: [{ scaleY: 0.2 }] }, '30%': { transform: [{ scaleY: 0.95 }] }, '55%': { transform: [{ scaleY: 0.4 }] }, '80%': { transform: [{ scaleY: 0.75 }] }, '100%': { transform: [{ scaleY: 0.25 }] } };
const BLINK: CSSAnimationKeyframes = { from: { opacity: 1 }, to: { opacity: 0.25 } };

function Rivet() {
    return (
        <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#E9BC6A', borderWidth: 1.5, borderColor: '#5C3A1A' }}>
            <View style={{ position: 'absolute', left: 1.5, top: 1.5, width: 3, height: 3, borderRadius: 2, backgroundColor: '#FFF0C8' }} />
        </View>
    );
}

/** Brass plates with rivets along the edges. */
function Hull({ desktop }: { desktop: boolean }) {
    const column = (side: 'left' | 'right') => (
        <View key={side} style={{ position: 'absolute', [side]: 5, top: 12, bottom: 30, justifyContent: 'space-between' }}>
            {Array.from({ length: 7 }, (_, i) => <Rivet key={i} />)}
        </View>
    );
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { borderWidth: 2, borderTopWidth: 0, borderColor: CABINET.reef.trim, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 }]} />
            {desktop && (['left', 'right'] as const).map(column)}
            <View style={{ position: 'absolute', left: 34, right: 34, bottom: 4, flexDirection: 'row', justifyContent: 'space-between' }}>
                {Array.from({ length: desktop ? 12 : 7 }, (_, i) => <Rivet key={i} />)}
            </View>
        </>
    );
}

/** A console: level meters at both sides, lamps along the bottom. */
function Console({ desktop, playing }: { desktop: boolean; playing: boolean }) {
    const still = useReducedMotion();
    const meters = (side: 'left' | 'right') => (
        <View key={side} style={{ position: 'absolute', [side]: 8, top: 14, bottom: 26, width: 18, justifyContent: 'space-between', alignItems: 'center' }}>
            {Array.from({ length: 5 }, (_, i) => (
                <View key={i} style={{ width: 16, height: '17%', borderRadius: 4, backgroundColor: '#12153A', borderWidth: 1, borderColor: '#4C5494', overflow: 'hidden', justifyContent: 'flex-end' }}>
                    <Animated.View
                        style={[
                            { height: '100%', transformOrigin: 'bottom', backgroundColor: ['#5DE0FF', '#7C8CFF', '#C48BFF', '#FF8FA3', '#FFD36B'][i], opacity: 0.9, transform: [{ scaleY: 0.12 }] },
                            playing && !still ? loop(LEVEL, 0.9 + i * 0.13, { delay: -i * 0.31 - (side === 'left' ? 0 : 0.4) }) : null,
                        ]}
                    />
                </View>
            ))}
        </View>
    );
    return (
        <>
            {desktop && (['left', 'right'] as const).map(meters)}
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 6, flexDirection: 'row', justifyContent: 'center', gap: 14 }}>
                {['#5DFF9B', '#FFD36B', '#5DE0FF', '#FF8FA3', '#C48BFF'].map((color, i) => (
                    <Animated.View key={color} style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, still ? null : loop(BLINK, 1.1 + i * 0.35)]} />
                ))}
            </View>
        </>
    );
}

/** A neon tube round the screen, and the coin slots under it. */
function Neon({ playing }: { playing: boolean }) {
    const still = useReducedMotion();
    return (
        <>
            <Animated.View
                style={[
                    { position: 'absolute', left: 5, right: 5, top: 4, bottom: 5, borderWidth: 2, borderColor: '#3BE8FF', borderRadius: 10, boxShadow: '0 0 12px 1px rgba(59, 232, 255, 0.8), inset 0 0 12px 1px rgba(59, 232, 255, 0.5)' },
                    playing && !still ? loop(BLINK, 0.9) : null,
                ]}
            />
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
                {['#FF2F8F', '#FFE14D', '#5DFF9B'].map(color => <View key={color} style={{ width: 22, height: 5, borderRadius: 3, backgroundColor: color, boxShadow: `0 0 8px 1px ${color}` }} />)}
            </View>
        </>
    );
}

/** Planks, with roses along the foot. */
function Trellis() {
    return (
        <>
            {[0.2, 0.4, 0.6, 0.8].map(y => <View key={y} style={{ position: 'absolute', left: 0, right: 0, top: `${y * 100}%`, height: 2, backgroundColor: '#5E3E25', opacity: 0.6 }} />)}
            <View style={{ position: 'absolute', left: 6, right: 6, bottom: 2, height: 36, flexDirection: 'row', overflow: 'hidden' }}>
                {Array.from({ length: 6 }, (_, i) => <Image key={i} source={WORLD_ART.garden['top-roses']} style={{ width: 216, height: 36, flexShrink: 0 }} />)}
            </View>
        </>
    );
}

function Cone({ size, seconds, playing }: { size: number; seconds: number; playing: boolean }) {
    const still = useReducedMotion();
    return (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#07050D', borderWidth: 3, borderColor: '#5A5278', alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View
                style={[
                    { width: size * 0.74, height: size * 0.74, borderRadius: size, backgroundColor: '#262038', borderWidth: 2, borderColor: '#3D3558', alignItems: 'center', justifyContent: 'center' },
                    playing && !still ? loop(PULSE, seconds) : null,
                ]}
            >
                <View style={{ width: size * 0.26, height: size * 0.26, borderRadius: size, backgroundColor: '#8A80AC' }} />
            </Animated.View>
        </View>
    );
}

/** Speakers beside the screen, beating with the music. */
function Speakers({ desktop, playing }: { desktop: boolean; playing: boolean }) {
    if (!desktop) return <View style={{ position: 'absolute', left: 10, right: 10, bottom: 6, height: 4, borderRadius: 2, backgroundColor: '#FFE14D', opacity: 0.8 }} />;
    return (['left', 'right'] as const).map(side => (
        <View key={side} style={{ position: 'absolute', [side]: 5, top: 10, bottom: 14, width: SPEAKERS - 14, borderRadius: 6, backgroundColor: '#1E182D', borderWidth: 2, borderColor: '#4B4366', alignItems: 'center', justifyContent: 'space-evenly' }}>
            <Cone size={26} seconds={0.21} playing={playing} />
            <Cone size={50} seconds={0.42} playing={playing} />
            <Cone size={50} seconds={0.42} playing={playing} />
        </View>
    ));
}

/** Curtains beside the screen, and the zigzag floor under it. */
function RedRoom({ desktop }: { desktop: boolean }) {
    return (
        <>
            {desktop && (['left', 'right'] as const).map(side => (
                <View key={side} style={{ position: 'absolute', [side]: 0, top: 0, bottom: 20, width: CURTAINS - 8, overflow: 'hidden' }}>
                    <Image source={WORLD_ART.lodge.drape} style={{ width: 200, height: '100%' }} resizeMode="stretch" />
                </View>
            ))}
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 20, flexDirection: 'row', overflow: 'hidden', borderTopWidth: 2, borderColor: '#120103' }}>
                {Array.from({ length: 14 }, (_, i) => <Image key={i} source={WORLD_ART.lodge.zigzag} style={{ width: 90, height: 18, flexShrink: 0 }} />)}
            </View>
        </>
    );
}

export const WorldFrame = memo(function WorldFrame({ world, desktop, playing }: { world: WorldId; desktop: boolean; playing: boolean }) {
    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {world === 'reef' ? <Hull desktop={desktop} />
                : world === 'orbit' ? <Console desktop={desktop} playing={playing} />
                    : world === 'arcade' ? <Neon playing={playing} />
                        : world === 'garden' ? <Trellis />
                            : world === 'lodge' ? <RedRoom desktop={desktop} />
                                : <Speakers desktop={desktop} playing={playing} />}
        </View>
    );
});

/** Behind the room: the world's picture, tinted by the palette, or the room's own background image. */
export function WorldPage({ world, palette, hasBackground, air }: { world: WorldId; palette: Palette; hasBackground: boolean; air?: string }) {
    const { width, height } = useWindowDimensions();
    return (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
            {!hasBackground && <Image source={WORLD_ART[world].page} style={{ width, height }} resizeMode="cover" />}
            {palette.id !== 'default' && <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dark, opacity: 0.5 }]} />}
            {air === LIGHTS_BEHIND && <PageLights width={width} height={height} />}
        </View>
    );
}
