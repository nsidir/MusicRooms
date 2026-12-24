import React, { memo, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { LIGHTS } from '../../../systems/room/worlds/play';
import { WORLD_ART } from './art';
import { Beam } from './Beam';
import { loop, once } from './motion';
import { Scene, WorldProps } from './Scene';
import { play, usePassing, useRoomPlay } from './usePlay';

const CROWD = { width: 480, height: 56 };
const PARTS = 10;
/** What sets off flames and phones; the rest throws confetti. */
const FLAMES = ['firepot', 'amps', 'drummer'];
const PHONES = ['fan', 'palm', 'bigstar', 'singer'];

const JUMP: CSSAnimationKeyframes = { from: { transform: [{ translateY: 5 }] }, to: { transform: [{ translateY: -4 }] } };
const WAVE: CSSAnimationKeyframes = { '0%': { transform: [{ translateY: 0 }] }, '45%': { transform: [{ translateY: -24 }] }, '100%': { transform: [{ translateY: 0 }] } };
const FLAME: CSSAnimationKeyframes = {
    '0%': { opacity: 0, transform: [{ scaleX: 0.5 }, { scaleY: -0.2 }] }, '20%': { opacity: 1, transform: [{ scaleX: 1.1 }, { scaleY: -1.25 }] },
    '50%': { opacity: 1, transform: [{ scaleX: 0.85 }, { scaleY: -0.95 }] }, '70%': { opacity: 1, transform: [{ scaleX: 1.05 }, { scaleY: -1.2 }] },
    '100%': { opacity: 0, transform: [{ scaleX: 0.5 }, { scaleY: -0.3 }] },
};
const PHONE: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-18deg' }] }, to: { transform: [{ rotate: '18deg' }] } };
const SHOW: CSSAnimationKeyframes = { '0%': { opacity: 0 }, '12%': { opacity: 1 }, '80%': { opacity: 1 }, '100%': { opacity: 0 } };

/** The first rows: in parts, so a wave can go through them. */
const Crowd = memo(function Crowd({ width, playing, wave, onPress }: { width: number; playing: boolean; wave: number; onPress: () => void }) {
    const still = useReducedMotion();
    const part = width / PARTS;
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="The crowd" style={{ position: 'absolute', left: 0, right: 0, bottom: -16, height: CROWD.height }}>
            {Array.from({ length: PARTS }, (_, i) => (
                <Animated.View key={`${i}-${wave}`} style={[{ position: 'absolute', left: i * part, width: part + 0.5, height: CROWD.height }, wave && !still ? once(WAVE, 0.6, i * 0.11) : null]}>
                    <Animated.View style={playing && !still ? loop(JUMP, 0.32, { delay: -(i % 3) * 0.09 }) : null}>
                        <View style={{ width: part + 0.5, height: CROWD.height, overflow: 'hidden' }}>
                            {[0, 1].map(tile => (
                                <Image key={tile} source={WORLD_ART.stage.crowd} style={{ position: 'absolute', left: tile * CROWD.width - ((i * part) % CROWD.width), ...CROWD }} />
                            ))}
                        </View>
                    </Animated.View>
                </Animated.View>
            ))}
        </Pressable>
    );
});

/** Tap the band, the fire, the crowd or the backdrop. Every tap makes the crowd louder, and at the top there are fireworks (WorldEffects). */
export function Stage(props: WorldProps) {
    const still = useReducedMotion();
    const [light, setLight] = useState(0);
    const [wave, setWave] = useState(0);
    const [flames, addFlames] = usePassing(1300);
    const [phones, addPhones] = usePassing(6000);
    useRoomPlay(event => {
        if (event.act === 'light') setLight(event.color!);
        if (event.act === 'wave') setWave(n => n + 1);
        if (event.act === 'flames') addFlames({}, 1);
        if (event.act === 'phones') addPhones({}, 1);
    });
    return (
        <Scene
            {...props}
            world="stage"
            lift={26}
            back={({ width, height }) => [0.14, 0.38, 0.62, 0.86].map((x, i) => (
                <Beam key={x} left={x * width} height={height} color={LIGHTS[light]} seconds={props.playing ? 1.6 + i * 0.25 : 5} delay={-i * 1.1} opacity={0.32} />
            ))}
            front={({ width, phone }) => (
                <>
                    {flames.map(f => (
                        <View key={f.key} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 14 }}>
                            {[0.05, 0.27, 0.5, 0.73, 0.95].map(x => (
                                <Animated.View key={x} style={[{ position: 'absolute', bottom: -78, left: x * width - 26, transformOrigin: [26, 0, 0] }, still ? { transform: [{ scaleY: -1 }] } : once(FLAME, 1.2, Math.abs(x - 0.5) * 0.4)]}>
                                    <Image source={WORLD_ART.orbit.flame} style={{ width: 52, height: 78 }} />
                                </Animated.View>
                            ))}
                        </View>
                    ))}
                    <Crowd width={width} playing={props.playing} wave={wave} onPress={() => play(props.roomId, 'wave')} />
                    {phones.map(p => (
                        <Animated.View key={p.key} pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 44 }, once(SHOW, 6, 0, 'linear')]}>
                            {Array.from({ length: phone ? 12 : 26 }, (_, i) => (
                                <Animated.View key={i} style={[{ position: 'absolute', left: ((i + 0.5) / (phone ? 12 : 26)) * width, bottom: 10 + (i * 7) % 18, height: 18, transformOrigin: [2.5, 18, 0] }, still ? null : loop(PHONE, 0.9, { delay: -(i % 4) * 0.12 })]}>
                                    <View style={{ width: 5, height: 8, borderRadius: 1.5, backgroundColor: '#F4FBFF', boxShadow: '0 0 10px 4px rgba(190, 230, 255, 0.85)' }} />
                                </Animated.View>
                            ))}
                        </Animated.View>
                    ))}
                </>
            )}
            onPress={() => play(props.roomId, 'light', { color: (light + 1) % LIGHTS.length })}
            pressLabel="Change the lights"
            onTap={id => play(props.roomId, FLAMES.includes(id) ? 'flames' : PHONES.includes(id) ? 'phones' : 'confetti')}
        />
    );
}
