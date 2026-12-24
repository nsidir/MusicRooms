import React, { memo, useEffect, useRef, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import type { Decoration } from '../../../systems/room/decoration';
import type { WorldId } from '../../../systems/room/worlds';
import { WORLD_ART } from './art';
import { SPARKS } from './looks';
import { Hop, Sparks, loop } from './motion';

/** How things move about in each world: px per second, seconds of rest between two ways, and the part of the scene they use. */
const HABITS: Record<WorldId, { speed: number; rest: number; top: number; bottom: number; bob: number }> = {
    reef: { speed: 42, rest: 2.5, top: 0.04, bottom: 0.78, bob: 1.7 },
    orbit: { speed: 16, rest: 4, top: 0.02, bottom: 0.6, bob: 3.2 },
    arcade: { speed: 60, rest: 1.2, top: 0.04, bottom: 0.62, bob: 0.5 },
    garden: { speed: 70, rest: 3, top: 0.02, bottom: 0.45, bob: 0.8 },
    stage: { speed: 28, rest: 2, top: 0.02, bottom: 0.4, bob: 1.4 },
    lodge: { speed: 22, rest: 5, top: 0.02, bottom: 0.55, bob: 2.8 },
};

/** Drawn looking left; the others look right. */
const LOOKS_LEFT = ['spacecat', 'pixelcat'];

const BOB: CSSAnimationKeyframes = { from: { transform: [{ translateY: -3 }, { rotate: '-3deg' }] }, to: { transform: [{ translateY: 3 }, { rotate: '3deg' }] } };

interface Props {
    world: WorldId;
    item: Decoration;
    index: number;
    scale: number;
    width: number;
    height: number;
    /** Something to come to, 0..1 across (food), while it is there. */
    call?: number;
    onTap?: (id: string) => void;
}

/** Goes from place to place by itself, comes when called, and turns over when tapped. */
export const Mover = memo(function Mover({ world, item, index, scale, width, height, call, onTap }: Props) {
    const still = useReducedMotion();
    const { speed, rest, top, bottom, bob } = HABITS[world];
    const w = item.width * scale;
    const h = item.height * scale;
    // Spread out when the page opens
    const [spot, setSpot] = useState({ x: (0.1 + index * 0.381966) % 1, y: (0.15 + index * 0.618034) % 1, left: index % 2 === 1, seconds: 0 });
    const at = useRef(spot);
    const [taps, setTaps] = useState(0);

    useEffect(() => {
        if (still) return;
        const goTo = (x: number, y: number, fast: number) => {
            const far = Math.hypot((x - at.current.x) * width, (y - at.current.y) * height);
            const seconds = Math.max(0.7, far / (speed * fast));
            at.current = { x, y, left: x < at.current.x, seconds };
            setSpot(at.current);
            return seconds;
        };
        let timer: ReturnType<typeof setTimeout>;
        const wander = () => {
            const seconds = goTo(Math.random(), Math.random(), 0.8 + Math.random() * 0.5);
            timer = setTimeout(wander, (seconds + Math.random() * rest) * 1000);
        };
        const come = () => { goTo(Math.min(1, Math.max(0, call! + ((index % 5) - 2) * 0.05)), 0.35 + (index % 3) * 0.2, 4); };
        timer = call === undefined ? setTimeout(wander, Math.random() * rest * 1000) : setTimeout(come, index * 90);
        return () => clearTimeout(timer);
    }, [still, call, index, speed, rest, width, height]);

    const highest = height * top;
    const lowest = Math.max(highest, height * bottom - h);
    const mirrored = spot.left !== LOOKS_LEFT.includes(item.id);
    return (
        <Animated.View
            style={{
                position: 'absolute', left: 0, top: 0, width: w, height: h,
                transform: [{ translateX: spot.x * Math.max(0, width - w) }, { translateY: highest + spot.y * (lowest - highest) }],
                transitionProperty: 'transform', transitionDuration: `${spot.seconds}s`, transitionTimingFunction: world === 'arcade' ? 'linear' : 'ease-in-out',
            }}
        >
            <Animated.View style={still ? null : loop(BOB, bob, { delay: -index * 0.6 })}>
                <Pressable onPress={() => { setTaps(n => n + 1); onTap?.(item.id); }} accessibilityRole="button" accessibilityLabel={item.name}>
                    <Hop count={taps} flip>
                        <Image source={WORLD_ART[world][item.id]} style={{ width: w, height: h, transform: [{ scaleX: mirrored ? -1 : 1 }] }} resizeMode="contain" />
                    </Hop>
                </Pressable>
            </Animated.View>
            {taps > 0 && <View pointerEvents="none" style={{ position: 'absolute', left: w / 2, top: h / 2 }}><Sparks key={taps} colors={SPARKS[world]} /></View>}
        </Animated.View>
    );
});
