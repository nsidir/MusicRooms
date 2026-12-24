import React, { memo, useEffect, useState } from 'react';
import { Image, ImageSourcePropType, StyleSheet, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import type { Decoration } from '../../systems/room/decoration';
import { shelfLayout } from '../../systems/room/decor';
import { DenWindow, WINDOW } from './DenWindow';
import { CAT_ART, DECOR_ART, STEAM_ART } from './decorArt';

/** How far the feet of things reach over the radio's edge, px. */
const SINK = 6;

const CAT = { width: 126, height: 74 };
const NOD: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-2.5deg' }] }, to: { transform: [{ rotate: '3deg' }, { translateY: 1.5 }] } };
const WAG: CSSAnimationKeyframes = { from: { transform: [{ rotate: '-5deg' }] }, to: { transform: [{ rotate: '9deg' }] } };
const BLINK: CSSAnimationKeyframes = { '0%': { opacity: 0 }, '94%': { opacity: 0 }, '95%': { opacity: 1 }, '98%': { opacity: 1 }, '99%': { opacity: 0 }, '100%': { opacity: 0 } };
const BAT: CSSAnimationKeyframes = {
    '0%': { transform: [{ rotate: '22deg' }] }, '18%': { transform: [{ rotate: '-4deg' }] },
    '40%': { transform: [{ rotate: '16deg' }] }, '100%': { transform: [{ rotate: '22deg' }] },
};
// Hit by the paw, it rolls off to the left and comes back
const ROLL: CSSAnimationKeyframes = {
    '0%': { transform: [{ translateX: 0 }, { rotate: '0deg' }] }, '15%': { transform: [{ translateX: 0 }, { rotate: '0deg' }] },
    '55%': { transform: [{ translateX: -26 }, { rotate: '-130deg' }] }, '100%': { transform: [{ translateX: 0 }, { rotate: '0deg' }] },
};
const APPEAR: CSSAnimationKeyframes = { from: { opacity: 0 }, to: { opacity: 1 } };

const PLAY_MS = 9000;
/** Awake, it plays every 12 to 40 seconds. */
const nextPlay = () => 12000 + Math.random() * 28000;

const loop = (animationName: CSSAnimationKeyframes, seconds: number, alternate = true) => ({
    animationName, animationDuration: `${seconds}s` as const, animationIterationCount: 'infinite' as const,
    animationTimingFunction: 'ease-in-out' as const, animationDirection: alternate ? 'alternate' as const : 'normal' as const,
});

/** Asleep in silence; with music on it is up, nods along, and now and then plays with a ball of yarn. */
const DenCat = memo(function DenCat({ awake, scale }: { awake: boolean; scale: number }) {
    const still = useReducedMotion();
    const [playing, setPlaying] = useState(false);

    useEffect(() => {
        if (!awake || still) return;
        let timer: ReturnType<typeof setTimeout>;
        const rest = () => { setPlaying(false); timer = setTimeout(play, nextPlay()); };
        const play = () => { setPlaying(true); timer = setTimeout(rest, PLAY_MS); };
        timer = setTimeout(play, nextPlay());
        return () => { clearTimeout(timer); setPlaying(false); };
    }, [awake, still]);

    const width = CAT.width * scale;
    const height = CAT.height * scale;
    if (!awake) {
        return (
            <View style={{ width, height, justifyContent: 'flex-end', alignItems: 'flex-end' }}>
                <Image source={DECOR_ART.cat} style={{ width: 104 * scale, height: 58 * scale }} resizeMode="contain" accessibilityLabel="A sleeping cat" />
            </View>
        );
    }
    const at = (x: number, y: number) => ({ transformOrigin: [x * scale, y * scale, 0] });
    const layer = (source: ImageSourcePropType, motion?: object) => (
        <Animated.View style={[StyleSheet.absoluteFill, still ? null : motion]}>
            <Image source={source} style={{ width, height }} />
        </Animated.View>
    );
    return (
        <View accessible accessibilityRole="image" accessibilityLabel={playing ? 'A cat playing with a ball of yarn' : 'A cat listening to the music'} style={{ width, height }}>
            {layer(CAT_ART.tail, { ...at(108, 62), ...loop(WAG, playing ? 0.5 : 1.6) })}
            {layer(CAT_ART.body)}
            {!playing && layer(CAT_ART.rest)}
            <Animated.View style={[StyleSheet.absoluteFill, still ? null : { ...at(52, 48), ...loop(NOD, playing ? 0.7 : 0.95) }]}>
                <Image source={CAT_ART.head} style={{ width, height }} />
                {!still && <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0 }, loop(BLINK, 4.6, false)]}>
                    <Image source={CAT_ART.lids} style={{ width, height }} />
                </Animated.View>}
            </Animated.View>
            {playing && (
                <Animated.View style={[StyleSheet.absoluteFill, { animationName: APPEAR, animationDuration: '0.3s' }]}>
                    <Animated.View style={[{ position: 'absolute', left: 0, top: 44 * scale, width: 26 * scale, height: 26 * scale }, loop(ROLL, 1.5, false)]}>
                        <Image source={CAT_ART.yarn} style={{ width: 26 * scale, height: 26 * scale }} />
                    </Animated.View>
                    {layer(CAT_ART.paw, { ...at(50, 58), ...loop(BAT, 1.5, false) })}
                </Animated.View>
            )}
        </View>
    );
});

/** Where steam leaves a hot drink: wisps by their middle, and the height they start from (px in the picture). */
const STEAM: Record<string, { from: number[]; y: number }> = { mug: { from: [18, 27, 35], y: 27 }, teapot: { from: [7, 11], y: 16 } };
const WISP = { width: 18, height: 34 };

/** Wisps that rise, sway and fade, one after the other. */
function Steam({ id, scale }: { id: string; scale: number }) {
    const still = useReducedMotion();
    const { from, y } = STEAM[id];
    const width = WISP.width * scale;
    const height = WISP.height * scale;
    const at = (up: number, side: number, wide: number, opacity: number) =>
        ({ opacity, transform: [{ translateX: side * scale }, { translateY: -up * scale }, { scaleX: wide }, { scaleY: 0.7 + wide * 0.3 }] });
    return from.map((x, i) => {
        const side = i % 2 ? -1 : 1;
        const rise: CSSAnimationKeyframes = {
            '0%': at(-8, 0, 0.6, 0), '25%': at(0, 1.5 * side, 0.8, 0.85), '60%': at(11, -2 * side, 1.1, 0.5), '100%': at(24, 3 * side, 1.5, 0),
        };
        return (
            <Animated.View
                key={x}
                style={[
                    { position: 'absolute', left: x * scale - width / 2, top: y * scale - height, width, height },
                    still ? at(0, 0, 0.8, 0.6) : {
                        animationName: rise, animationDuration: `${3.2 + i * 0.5}s`, animationDelay: `${-i * 1.3}s`,
                        animationIterationCount: 'infinite', animationTimingFunction: 'linear',
                    },
                ]}
            >
                <Image source={STEAM_ART} style={{ width, height }} />
            </Animated.View>
        );
    });
}

/** What stands on the radio, before the window (`view`: which one). `playing`: there is music, so the cat is awake. */
export const DenShelf = memo(function DenShelf({ items, playing, view }: { items: Decoration[]; playing: boolean; view?: string }) {
    const [width, setWidth] = useState(0);
    const { scale, gap } = shelfLayout(items, width);
    // Smaller on a phone, where the player has less room under it
    const windowScale = width && width < 500 ? 0.75 : 1;
    if (!items.length && !view) return <View style={{ height: 8 }} />;
    return (
        <View
            pointerEvents="none"
            onLayout={e => setWidth(e.nativeEvent.layout.width)}
            style={{
                flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'flex-end', marginHorizontal: 24, zIndex: 1,
                height: Math.max(view ? WINDOW.height * windowScale : 0, ...items.map(d => d.height * scale)) - SINK, marginTop: 6, marginBottom: -SINK,
                opacity: width ? 1 : 0,
            }}
        >
            {view && (
                <View style={{ position: 'absolute', left: 0, bottom: SINK }}><DenWindow id={view} scale={windowScale} /></View>
            )}
            {items.map((d, i) => (
                <View key={d.id} style={{ marginLeft: i ? gap : 0, flexShrink: 0 }}>
                    {d.id === 'cat' ? <DenCat awake={playing} scale={scale} /> : (
                        <Image
                            source={DECOR_ART[d.id]}
                            style={{ width: d.width * scale, height: d.height * scale }}
                            resizeMode="contain"
                            accessibilityLabel={d.name}
                        />
                    )}
                    {STEAM[d.id] && <Steam id={d.id} scale={scale} />}
                </View>
            ))}
        </View>
    );
});
