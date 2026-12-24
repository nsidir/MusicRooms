import React, { memo, useMemo } from 'react';
import { Image, ImageSourcePropType, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { GOLD, flakeCount, snowflakes } from '../../systems/room/christmas';
import type { Palette } from '../../systems/room/settings';

const LIGHTS = require('../../assets/images/christmas/lights.png');
const GLOW_A = require('../../assets/images/christmas/glow-a.png');
const GLOW_B = require('../../assets/images/christmas/glow-b.png');
const GARLAND = require('../../assets/images/christmas/garland.png');

/** The frame around the player: room above it for the garland. */
export const HEARTH_STYLE = {
    marginTop: 24, padding: 10, paddingTop: 20, borderWidth: 1, borderColor: GOLD, borderRadius: 24,
    backgroundColor: 'rgba(56, 9, 16, 0.6)',
};

/** A picture repeated from the left edge; the parent clips the rest. */
export function Tiles({ source, width, height, span }: { source: ImageSourcePropType; width: number; height: number; span: number }) {
    return (
        <View style={{ flexDirection: 'row', width: span, height, overflow: 'hidden' }}>
            {Array.from({ length: Math.ceil(span / width) }, (_, i) => (
                <Image key={i} source={source} style={{ width, height, flexShrink: 0 }} />
            ))}
        </View>
    );
}

const TWINKLE: CSSAnimationKeyframes = { from: { opacity: 1 }, to: { opacity: 0.25 } };

/** Lit bulbs over a string of lights, getting brighter and dimmer. */
export function TwinklingTiles({ delay, ...tiles }: { delay: number } & React.ComponentProps<typeof Tiles>) {
    const still = useReducedMotion();
    return (
        <Animated.View
            style={[StyleSheet.absoluteFill, still ? null : {
                animationName: TWINKLE, animationDuration: '1.8s', animationDelay: `${delay}s`,
                animationDirection: 'alternate', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
            }]}
        >
            <Tiles {...tiles} />
        </Animated.View>
    );
}

/** String lights along the top of the page, in the space the header leaves for them. */
export const ChristmasLights = memo(function ChristmasLights() {
    const { width } = useWindowDimensions();
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 48, overflow: 'hidden' }}>
            <Tiles source={LIGHTS} width={240} height={48} span={width} />
            <TwinklingTiles source={GLOW_A} delay={0} width={240} height={48} span={width} />
            <TwinklingTiles source={GLOW_B} delay={-1.8} width={240} height={48} span={width} />
        </View>
    );
});

/** The chat: see-through enough for the glow behind it. */
export const CHAT_STYLE = { backgroundColor: 'rgba(56, 9, 16, 0.86)', borderColor: 'rgba(232, 182, 80, 0.5)' };

/** Behind text that would otherwise lie on the glow or the tree. */
export const LABEL_STYLE = { backgroundColor: 'rgba(44, 6, 12, 0.78)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 };

/** Width / height of scene.webp. */
const SCENE_RATIO = 1672 / 941;

/** The picture's size when it covers the page. */
const sceneSize = (width: number, height: number) => ({
    width: Math.max(width, height * SCENE_RATIO), height: Math.max(height, width / SCENE_RATIO),
});

/** Wide screens: space on the left, so the tree and the gifts aren't behind the player. */
export const treeSpace = (width: number, height: number) =>
    (width >= 1200 ? Math.round(Math.min(width * 0.18, sceneSize(width, height).height * 0.27)) : 0);

/** Behind the room: the tree, the gifts and a golden glow, or the room's own background image. */
export function ChristmasScene({ palette, hasBackground }: { palette: Palette; hasBackground: boolean }) {
    const { width, height } = useWindowDimensions();
    if (hasBackground) return null;
    return (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
            {/* From the bottom left, where the tree and the gifts are */}
            <Image
                source={require('../../assets/images/christmas/scene.webp')}
                style={{ position: 'absolute', bottom: 0, left: 0, ...sceneSize(width, height) }}
                resizeMode="cover"
            />
            {palette.id !== 'default' && <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dark, opacity: 0.55 }]} />}
        </View>
    );
}

/** On the frame's top edge, above the video and never over it. */
export function Garland() {
    const { width } = useWindowDimensions();
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: -20, left: 6, right: 6, height: 40, borderRadius: 18, overflow: 'hidden' }}>
            <Tiles source={GARLAND} width={200} height={40} span={width} />
        </View>
    );
}

/** Snow over the whole page. Touches go through it. */
export const Snowfall = memo(function Snowfall() {
    const { width, height } = useWindowDimensions();
    const still = useReducedMotion();
    const count = flakeCount(width);
    const flakes = useMemo(() => snowflakes(count).map(flake => {
        const y = (part: number) => part * (height + 20) - 10;
        const at = (part: number, side: number) => ({ transform: [{ translateX: side * flake.sway }, { translateY: y(part) }] });
        const fall: CSSAnimationKeyframes = { '0%': at(0, 0), '25%': at(0.25, 1), '50%': at(0.5, 0), '75%': at(0.75, -1), '100%': at(1, 0) };
        return { ...flake, fall, rest: at(flake.start, 0) };
    }), [count, height]);

    return (
        <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 50 }]}
        >
            {flakes.map((flake, i) => (
                <Animated.View
                    key={i}
                    style={[
                        {
                            position: 'absolute', top: 0, left: `${flake.x * 100}%`, width: flake.size, height: flake.size,
                            borderRadius: flake.size / 2, backgroundColor: '#FFFFFF', opacity: flake.opacity,
                        },
                        // Seen in the golden glow too
                        Platform.OS === 'web' ? { boxShadow: '0 0 3px rgba(70, 5, 12, 0.35)' } : null,
                        still ? flake.rest : {
                            animationName: flake.fall, animationDuration: `${flake.seconds}s`,
                            // Already falling when the page opens
                            animationDelay: `${-flake.start * flake.seconds}s`,
                            animationIterationCount: 'infinite', animationTimingFunction: 'linear',
                        },
                    ]}
                />
            ))}
        </View>
    );
});
