import React, { memo, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import type { Decoration } from '../../../systems/room/decoration';
import { shelfLayout } from '../../../systems/room/decor';
import type { WorldId } from '../../../systems/room/worlds';
import { WORLD_ART } from './art';
import { SPARKS } from './looks';
import { Hop, Sparks, loop } from './motion';

const SWAY: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-2.5deg' }] }, to: { transform: [{ rotate: '2.5deg' }] } };
const JIG: CSSAnimationKeyframes = {
    '0%': { transform: [{ translateY: 0 }, { rotate: '-3deg' }] }, '25%': { transform: [{ translateY: -4 }, { rotate: '0deg' }] },
    '50%': { transform: [{ translateY: 0 }, { rotate: '3deg' }] }, '75%': { transform: [{ translateY: -4 }, { rotate: '0deg' }] },
    '100%': { transform: [{ translateY: 0 }, { rotate: '-3deg' }] },
};
/** A slow, wrong kind of dance: a step, a stop, a step back. */
const SHUFFLE: CSSAnimationKeyframes = {
    '0%': { transform: [{ translateX: 0 }, { rotate: '0deg' }] }, '12%': { transform: [{ translateX: 5 }, { rotate: '5deg' }] }, '40%': { transform: [{ translateX: 5 }, { rotate: '4deg' }] },
    '52%': { transform: [{ translateX: -5 }, { rotate: '-5deg' }] }, '85%': { transform: [{ translateX: -5 }, { rotate: '-4deg' }] }, '100%': { transform: [{ translateX: 0 }, { rotate: '0deg' }] },
};
const THUMP: CSSAnimationKeyframes = { from: { transform: [{ scaleX: 1 }, { scaleY: 1 }] }, to: { transform: [{ scaleX: 0.985 }, { scaleY: 1.045 }] } };

/** What moves to the music, by the picker's section. */
const DANCE: Record<string, { move: CSSAnimationKeyframes; seconds: number; alternate: boolean }> = {
    'Corals & plants': { move: SWAY, seconds: 1.5, alternate: true },
    Crew: { move: JIG, seconds: 1.4, alternate: false },
    Machines: { move: THUMP, seconds: 0.4, alternate: true },
    'Neon & toys': { move: SWAY, seconds: 0.8, alternate: true },
    Friends: { move: JIG, seconds: 1.6, alternate: false },
    'The band': { move: JIG, seconds: 1, alternate: false },
    Spirits: { move: SHUFFLE, seconds: 2.6, alternate: false },
    Stage: { move: THUMP, seconds: 0.5, alternate: true },
};

const Thing = memo(function Thing({ world, item, index, scale, playing, onTap }: { world: WorldId; item: Decoration; index: number; scale: number; playing: boolean; onTap?: (id: string) => void }) {
    const still = useReducedMotion();
    const [taps, setTaps] = useState(0);
    const width = item.width * scale;
    const height = item.height * scale;
    const dance = playing && !still ? DANCE[item.group] : undefined;
    return (
        <View style={{ width, height }}>
            <Animated.View style={dance ? { transformOrigin: [width / 2, height, 0], ...loop(dance.move, dance.seconds, { alternate: dance.alternate, delay: -index * 0.17 }) } : null}>
                <Pressable onPress={() => { setTaps(n => n + 1); onTap?.(item.id); }} accessibilityRole="button" accessibilityLabel={item.name}>
                    <Hop count={taps}>
                        <Image source={WORLD_ART[world][item.id]} style={{ width, height }} resizeMode="contain" />
                    </Hop>
                </Pressable>
            </Animated.View>
            {taps > 0 && <View pointerEvents="none" style={{ position: 'absolute', left: width / 2, top: height * 0.2 }}><Sparks key={taps} colors={SPARKS[world]} /></View>}
        </View>
    );
});

/** What stands in the scene, spread along the ground. */
export const Standing = memo(function Standing({ world, items, playing, width, lift, most, onTap }: { world: WorldId; items: Decoration[]; playing: boolean; width: number; lift: number; most: number; onTap?: (id: string) => void }) {
    const room = width - 28;
    const fit = shelfLayout(items, room / most);
    const scale = Math.min(fit.scale, 1) * most;
    return (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 14, right: 14, bottom: lift, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-evenly' }}>
            {items.map((item, i) => (
                <View key={item.id} style={{ marginLeft: i && fit.gap < 0 ? fit.gap * most : 0 }}>
                    <Thing world={world} item={item} index={i} scale={scale} playing={playing} onTap={onTap} />
                </View>
            ))}
        </View>
    );
});
