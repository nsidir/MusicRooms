import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useConnection } from '../services/connection';
import { LAUNCH_MAX_MS, launchSettled } from '../systems/layout/launch';

const BARS = [0, 1, 2, 3];

/**
 * Covers the app at launch until it knows whether it is online (rooms) or
 * offline (music library), so the home screen doesn't flash one and switch to
 * the other. Picks up from the native splash (same logo, size and background),
 * then fades out.
 */
export default function LaunchScreen() {
    const settled = launchSettled(useConnection());
    const [timedOut, setTimedOut] = useState(false);
    const [gone, setGone] = useState(false);
    const [pulse] = useState(() => new Animated.Value(0));
    const [exit] = useState(() => new Animated.Value(0));
    const [bars] = useState(() => BARS.map(() => new Animated.Value(0)));

    useEffect(() => {
        const timer = setTimeout(() => setTimedOut(true), LAUNCH_MAX_MS);
        const breathe = Animated.loop(Animated.sequence([
            Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
            Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]));
        const equalizer = Animated.parallel(bars.map((bar, i) => Animated.loop(Animated.sequence([
            Animated.delay(i * 120),
            Animated.timing(bar, { toValue: 1, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(bar, { toValue: 0, duration: 380, easing: Easing.in(Easing.quad), useNativeDriver: true }),
            Animated.delay((BARS.length - 1 - i) * 120),
        ]))));
        breathe.start();
        equalizer.start();
        return () => { clearTimeout(timer); breathe.stop(); equalizer.stop(); };
    }, [pulse, bars]);

    const done = settled || timedOut;
    useEffect(() => {
        if (!done) return;
        Animated.timing(exit, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true })
            .start(() => setGone(true));
    }, [done, exit]);

    if (gone) return null;

    const logoScale = Animated.add(
        pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }),
        exit.interpolate({ inputRange: [0, 1], outputRange: [0, 0.15] }),
    );

    return (
        <Animated.View
            pointerEvents={done ? 'none' : 'auto'}
            style={[StyleSheet.absoluteFill, styles.root, { opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
        >
            <Animated.Image
                source={require('../assets/images/splash-icon.png')}
                style={[styles.logo, { transform: [{ scale: logoScale }] }]}
            />
            <View style={styles.bars}>
                {bars.map((bar, i) => (
                    <Animated.View
                        key={i}
                        style={[styles.bar, { transform: [{ scaleY: bar.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }]}
                    />
                ))}
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    root: { backgroundColor: '#121212', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
    // Matches the native splash's imageWidth in app.json, so the handover doesn't jump
    logo: { width: 200, height: 200 },
    bars: { position: 'absolute', top: '50%', marginTop: 96, flexDirection: 'row', alignItems: 'center', height: 18, gap: 4 },
    bar: { width: 4, height: 18, borderRadius: 2, backgroundColor: '#FF3366' },
});
