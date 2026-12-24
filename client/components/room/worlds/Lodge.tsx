import React, { memo, useMemo } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { CANDLES, MAX_SPARK } from '../../../systems/room/worlds/circle';
import { WORLD_ART } from './art';
import { loop } from './motion';
import { Scene, WorldProps } from './Scene';
import { useCircle } from './useCircle';
import { play } from './usePlay';

const BURN: CSSAnimationKeyframes = { from: { transform: [{ scaleY: 0.9 }, { rotate: '-3deg' }] }, to: { transform: [{ scaleY: 1.12 }, { rotate: '3deg' }] } };
/** The electricity goes for a moment, slowly enough not to flash. */
const DIM: CSSAnimationKeyframes = {
    '0%': { opacity: 0 }, '58%': { opacity: 0 }, '61%': { opacity: 0.45 }, '64%': { opacity: 0.12 }, '68%': { opacity: 0.55 }, '75%': { opacity: 0 }, '100%': { opacity: 0 },
};

/** Now and then someone walks by behind everything. */
const Passer = memo(function Passer({ width, height }: { width: number; height: number }) {
    const still = useReducedMotion();
    const walk = useMemo((): CSSAnimationKeyframes => ({
        '0%': { transform: [{ translateX: -70 }] }, '55%': { transform: [{ translateX: -70 }] }, '78%': { transform: [{ translateX: width * 0.55 }] },
        '84%': { transform: [{ translateX: width * 0.55 }] }, '100%': { transform: [{ translateX: width + 10 }] },
    }), [width]);
    if (still) return null;
    return (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, bottom: height * 0.26, opacity: 0.42 }, loop(walk, 38, { alternate: false, timing: 'linear' })]}>
            <Image source={WORLD_ART.lodge.shade} style={{ width: 54, height: 94 }} />
        </Animated.View>
    );
});

/** Twelve candles along the front. */
function Candles({ lit, width, onLight }: { lit: number[]; width: number; onLight: (candle: number) => void }) {
    const still = useReducedMotion();
    const part = width / CANDLES;
    return Array.from({ length: CANDLES }, (_, i) => {
        const burns = lit.includes(i);
        return (
            <Pressable
                key={i}
                onPress={() => onLight(i)}
                accessibilityRole="button"
                accessibilityLabel={`Candle ${i + 1}`}
                accessibilityState={{ checked: burns }}
                style={{ position: 'absolute', left: i * part, width: part, height: 40, bottom: 7 * ((i - 5.5) / 5.5) ** 2, alignItems: 'center', justifyContent: 'flex-end' }}
            >
                <View style={{ width: 18, height: 34 }}>
                    <Image source={WORLD_ART.lodge.candle} style={{ width: 18, height: 34 }} />
                    {burns && (
                        <Animated.View style={[{ position: 'absolute', left: -2, top: -17, transformOrigin: 'bottom' }, still ? null : loop(BURN, 0.5 + (i % 4) * 0.13, { delay: -i * 0.21 })]}>
                            <Image source={WORLD_ART.lodge.flame} style={{ width: 22, height: 30 }} />
                        </Animated.View>
                    )}
                </View>
            </Pressable>
        );
    });
}

/** Light all the candles and someone comes; tap the owl and it takes off (LodgeEffects draws both). */
export function Lodge(props: WorldProps) {
    const still = useReducedMotion();
    const lit = useCircle();
    return (
        <Scene
            {...props}
            world="lodge"
            lift={30}
            onTap={id => { if (id === 'owl') play(props.roomId, 'owl'); }}
            back={({ width, height }) => <Passer width={width} height={height} />}
            front={({ width }) => (
                <>
                    {!still && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#0C0103' }, loop(DIM, 23, { alternate: false })]} />}
                    <Candles lit={lit} width={width} onLight={candle => play(props.roomId, 'candle', { candle, spark: Math.floor(Math.random() * (MAX_SPARK + 1)) })} />
                </>
            )}
        />
    );
}
