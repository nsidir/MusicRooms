import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { WORLDS } from '../../../systems/room/worlds';
import { Link, STARS, constellations } from '../../../systems/room/worlds/constellations';
import { useRoomStyle } from '../roomStyle';
import { loop, once } from './motion';
import { BarButton, BarText, Scene, Size, WorldProps } from './Scene';
import { play, usePassing, useRoomPlay } from './usePlay';

const LINE_MS = 45000;
const LAUNCH_MS = 9000;
const MOST_LINES = 40;

const TWINKLE: CSSAnimationKeyframes = { from: { opacity: 1, transform: [{ scale: 1 }] }, to: { opacity: 0.45, transform: [{ scale: 0.75 }] } };
const DRAW: CSSAnimationKeyframes = { from: { opacity: 0 }, to: { opacity: 1 } };

/** Joined stars. Touches go through it. */
function Lines({ links, width, height }: { links: Link[] } & Size) {
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
            {links.map(([a, b]) => {
                const from = { x: STARS[a].x * width, y: STARS[a].y * height };
                const to = { x: STARS[b].x * width, y: STARS[b].y * height };
                const length = Math.hypot(to.x - from.x, to.y - from.y);
                return (
                    <Animated.View
                        key={`${a}-${b}`}
                        style={[{
                            position: 'absolute', left: (from.x + to.x - length) / 2, top: (from.y + to.y) / 2 - 1, width: length, height: 2, borderRadius: 1,
                            backgroundColor: '#BFD4FF', boxShadow: '0 0 6px 1px rgba(127, 170, 255, 0.8)',
                            transform: [{ rotate: `${Math.atan2(to.y - from.y, to.x - from.x)}rad` }],
                        }, once(DRAW, 0.5)]}
                    />
                );
            })}
        </View>
    );
}

/** What the joined stars are, under them. */
function Names({ found, width, height, font }: { found: ReturnType<typeof constellations>; font?: string } & Size) {
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
            {found.map(({ stars, name }) => {
                const middle = stars.reduce((sum, i) => sum + STARS[i].x, 0) / stars.length * width;
                const low = Math.max(...stars.map(i => STARS[i].y)) * height;
                return (
                    <View key={name} style={{ position: 'absolute', left: Math.min(Math.max(0, middle - 110), Math.max(0, width - 220)), width: 220, top: Math.min(low + 10, height - 30), alignItems: 'center' }}>
                        <Text style={{ color: '#FFF1B8', fontSize: 12, fontFamily: font, fontWeight: font ? undefined : '700', backgroundColor: 'rgba(10, 11, 44, 0.75)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}>{name}</Text>
                    </View>
                );
            })}
        </View>
    );
}

/** Join stars into constellations, and launch the rocket over the page (WorldEffects draws it). */
export function Orbit(props: WorldProps) {
    const still = useReducedMotion();
    const { titleFont } = useRoomStyle();
    const [picked, setPicked] = useState<number | null>(null);
    const [lines, addLine] = usePassing<{ a: number; b: number }>(LINE_MS);
    const [launches, addLaunch] = usePassing<{ by: string }>(LAUNCH_MS);
    useRoomPlay(event => {
        if (event.act === 'link') addLine({ a: Math.min(event.a!, event.b!), b: Math.max(event.a!, event.b!) }, MOST_LINES);
        if (event.act === 'launch') addLaunch({ by: event.username });
    });
    // Drawn twice, a line is still one
    const links = [...new Map(lines.map(({ a, b }) => [`${a}-${b}`, [a, b] as Link])).values()];
    const named = constellations(links);

    const tap = (star: number) => {
        if (picked !== null && picked !== star) play(props.roomId, 'link', { a: picked, b: star });
        // The line goes on from here; the same star again puts the pencil down
        setPicked(picked === star ? null : star);
    };
    return (
        <Scene
            {...props}
            world="orbit"
            back={size => (
                <>
                    <Lines links={links} {...size} />
                    {STARS.map((star, i) => (
                        <Pressable
                            key={i}
                            onPress={() => tap(i)}
                            accessibilityRole="button"
                            accessibilityLabel={`Star ${i + 1}`}
                            accessibilityState={{ selected: picked === i }}
                            style={{ position: 'absolute', left: star.x * size.width - 14, top: star.y * size.height - 14, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
                        >
                            {picked === i && <View style={{ position: 'absolute', width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#FFF1B8' }} />}
                            <Animated.View
                                style={[
                                    { width: star.size, height: star.size, borderRadius: star.size, backgroundColor: '#FFF8DC', boxShadow: '0 0 8px 2px rgba(255, 241, 184, 0.75)' },
                                    still ? null : loop(TWINKLE, 1.6 + (i % 5) * 0.4, { delay: -i * 0.37 }),
                                ]}
                            />
                        </Pressable>
                    ))}
                </>
            )}
            front={size => <Names found={named} font={titleFont} {...size} />}
            bar={
                <>
                    <BarButton label="Launch the rocket" icon="rocket" color="#FF8FA3" disabled={launches.length > 0} onPress={() => play(props.roomId, 'launch')} />
                    <BarText>
                        {launches.length ? `${launches[0].by} started the countdown`
                            : named.length ? `Found: ${named.map(c => c.name).join(', ')}`
                                : picked !== null ? 'Now tap another star. Join five to name them' : WORLDS.orbit.hint}
                    </BarText>
                </>
            }
        />
    );
}
