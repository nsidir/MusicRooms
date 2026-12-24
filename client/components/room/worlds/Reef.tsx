import React, { useEffect, useMemo, useState } from 'react';
import Animated, { CSSAnimationKeyframes, useReducedMotion } from 'react-native-reanimated';
import { View } from 'react-native';
import { WORLDS } from '../../../systems/room/worlds';
import { once } from './motion';
import { BarText, Scene, WorldProps } from './Scene';
import { play, usePassing, useRoomPlay } from './usePlay';

const FEED_MS = 5200;
const CRUMBS = ['#E8A04C', '#F2C46D', '#D9803A', '#F2C46D', '#E8A04C', '#D9803A', '#F2C46D'];

/** Food sinking from the surface, eaten on the way. */
function Food({ x, width, height }: { x: number; width: number; height: number }) {
    const still = useReducedMotion();
    const falls = useMemo(() => CRUMBS.map((_, i): CSSAnimationKeyframes => ({
        '0%': { opacity: 1, transform: [{ translateY: -8 }, { translateX: 0 }] },
        '45%': { opacity: 1, transform: [{ translateY: height * 0.3 }, { translateX: (i % 2 ? 1 : -1) * 6 }] },
        '75%': { opacity: 1, transform: [{ translateY: height * (0.45 + (i % 3) * 0.08) }, { translateX: (i % 2 ? -1 : 1) * 4 }] },
        '85%': { opacity: 0, transform: [{ translateY: height * 0.6 }, { translateX: 0 }] },
        '100%': { opacity: 0, transform: [{ translateY: height * 0.6 }, { translateX: 0 }] },
    })), [height]);
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: x * width, top: 0 }}>
            {CRUMBS.map((color, i) => (
                <Animated.View
                    key={i}
                    style={[
                        { position: 'absolute', left: (i - 3) * 7, width: 6, height: 6, borderRadius: 3, backgroundColor: color, borderWidth: 1, borderColor: '#8A4F1E' },
                        still ? { top: height * 0.4 } : once(falls[i], FEED_MS / 1000 - 0.8, i * 0.1, 'linear'),
                    ]}
                />
            ))}
        </View>
    );
}

/** Tap the water: food falls there and everything that swims comes for it. */
export function Reef(props: WorldProps) {
    const [food, drop] = usePassing<{ x: number }>(FEED_MS);
    const [fedBy, setFedBy] = useState<string | null>(null);
    useRoomPlay(event => {
        if (event.act !== 'feed') return;
        drop({ x: event.x! });
        setFedBy(event.username);
    });
    const fed = food.length > 0;
    useEffect(() => {
        if (fed) return;
        const timer = setTimeout(() => setFedBy(null), 1500);
        return () => clearTimeout(timer);
    }, [fed]);
    return (
        <Scene
            {...props}
            world="reef"
            call={food[food.length - 1]?.x}
            onPress={x => play(props.roomId, 'feed', { x })}
            pressLabel="Feed the fish"
            front={({ width, height }) => food.map(f => <Food key={f.key} x={f.x} width={width} height={height} />)}
            bar={<BarText>{fedBy ? `${fedBy} fed the fish` : WORLDS.reef.hint}</BarText>}
        />
    );
}
