import React from 'react';
import { Image, Pressable, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { BLOOM, EMPTY_GARDEN, SEEDS, WET_MS } from '../../../systems/room/worlds/play';
import { WORLD_ART } from './art';
import { SPARKS } from './looks';
import { Sparks, loop, once } from './motion';
import { Scene, Size, WorldProps } from './Scene';
import { play, usePassing, useRoomPlay } from './usePlay';

const ART = WORLD_ART.garden;
const BED = { width: 56, height: 70 };

const anySeed = () => SEEDS[Math.floor(Math.random() * SEEDS.length)];

const POUR: CSSAnimationKeyframes = {
    '0%': { opacity: 0, transform: [{ rotate: '0deg' }] }, '15%': { opacity: 1, transform: [{ rotate: '-28deg' }] },
    '80%': { opacity: 1, transform: [{ rotate: '-28deg' }] }, '100%': { opacity: 0, transform: [{ rotate: '0deg' }] },
};
const DROP: CSSAnimationKeyframes = { '0%': { opacity: 0.9, transform: [{ translateY: 0 }] }, '100%': { opacity: 0, transform: [{ translateY: 34 }] } };
const GROW: CSSAnimationKeyframes = { from: { transform: [{ scaleX: 0.8 }, { scaleY: 0.4 }] }, '70%': { transform: [{ scaleX: 1.05 }, { scaleY: 1.12 }] }, to: { transform: [{ scaleX: 1 }, { scaleY: 1 }] } };
const READY: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-3deg' }] }, to: { transform: [{ rotate: '3deg' }] } };

function Watering({ scale }: { scale: number }) {
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: 26 * scale, top: -26 * scale }}>
            <Animated.View style={once(POUR, 1.6)}>
                <Image source={ART.can} style={{ width: 52 * scale, height: 44 * scale }} resizeMode="contain" />
            </Animated.View>
            {[0, 1, 2].map(i => (
                <Animated.View key={i} style={[{ position: 'absolute', left: (i * 5 - 8) * scale, top: 26 * scale, width: 4, height: 7, borderRadius: 3, backgroundColor: '#9FDCFF' }, { ...once(DROP, 0.5, 0.25 + i * 0.12, 'linear'), animationIterationCount: 2 }]} />
            ))}
        </View>
    );
}

/** Six beds everyone looks after. Tap one: something is planted, watered, and picked when it blooms. They stay in the room. */
export function Garden(props: WorldProps) {
    const still = useReducedMotion();
    const { plots } = props.garden || EMPTY_GARDEN;
    const [watered, addWatered] = usePassing<{ plot: number }>(1700);
    const [wet, addWet] = usePassing<{ plot: number }>(WET_MS);
    const [picked, addPicked] = usePassing<{ plot: number }>(900);
    useRoomPlay(event => {
        const { act, plot } = event;
        if (plot === undefined) return;
        if (act === 'water') {
            addWatered({ plot });
            addWet({ plot });
        }
        if (act === 'harvest') addPicked({ plot });
    });
    const tap = (plot: number) => {
        const bed = plots[plot];
        if (!bed) play(props.roomId, 'plant', { plot, seed: anySeed() });
        else if (bed.stage >= BLOOM) play(props.roomId, 'harvest', { plot });
        else if (!wet.some(w => w.plot === plot)) play(props.roomId, 'water', { plot });
    };

    const beds = ({ width, phone }: Size) => {
        const scale = phone ? 0.86 : 1;
        return (
            <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: width * 0.03 }}>
                {plots.map((bed, plot) => {
                    const isWet = wet.some(w => w.plot === plot);
                    const ready = bed?.stage === BLOOM;
                    return (
                        <Pressable
                            key={plot}
                            onPress={() => tap(plot)}
                            accessibilityRole="button"
                            accessibilityLabel={`Bed ${plot + 1}: ${!bed ? 'empty' : ready ? `${bed.seed}, ready to pick` : `${bed.seed}, water it`}`}
                            style={{ width: BED.width * scale, height: BED.height * scale, justifyContent: 'flex-end' }}
                        >
                            {/* The earth, darker when wet */}
                            <View style={{ position: 'absolute', left: -4, right: -4, bottom: 0, height: 15 * scale, borderRadius: 8, borderWidth: 2, borderColor: '#4F331D', backgroundColor: isWet ? '#5A3A22' : '#8A5F3A' }} />
                            {bed ? (
                                <Animated.View key={bed.stage} style={[{ transformOrigin: [BED.width * scale / 2, BED.height * scale, 0] }, still ? null : ready ? loop(READY, 1.1, { delay: -plot * 0.3 }) : once(GROW, 0.6)]}>
                                    <Image source={ready ? ART[`grow-${bed.seed}`] : ART[`grow-${bed.stage}`]} style={{ width: BED.width * scale, height: BED.height * scale }} />
                                </Animated.View>
                            ) : null}
                            {!still && watered.filter(w => w.plot === plot).map(w => <Watering key={w.key} scale={scale} />)}
                            {picked.filter(p => p.plot === plot).map(p => (
                                <View key={p.key} pointerEvents="none" style={{ position: 'absolute', left: BED.width * scale / 2, top: 20 }}><Sparks colors={SPARKS.garden} scale={1.7} seconds={0.9} /></View>
                            ))}
                        </Pressable>
                    );
                })}
            </View>
        );
    };
    return (
        <Scene
            {...props}
            world="garden"
            lift={56}
            front={beds}
        />
    );
}
