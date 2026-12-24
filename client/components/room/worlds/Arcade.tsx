import React, { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WORLDS } from '../../../systems/room/worlds';
import { CATCH_Y, DropKind, Game, newGame, step } from '../../../systems/room/worlds/noteGame';
import { useRoomStyle } from '../roomStyle';
import { BarButton, BarText, Scene, Size, WorldProps } from './Scene';
import { play } from './usePlay';

const DECK = 74;
const LOOK: Record<DropKind, { icon: React.ComponentProps<typeof Ionicons>['name']; color: string }> = {
    note: { icon: 'musical-note', color: '#3BE8FF' },
    star: { icon: 'star', color: '#FFE14D' },
    bug: { icon: 'bug', color: '#FF4F5E' },
};
/** Keys move the deck this far each second, 0..1. */
const KEY_SPEED = 1.1;

const typing = (target: EventTarget | null) => target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(target.tagName);

/** One game, from start to the last second. Drag, move the mouse or use the arrow keys. */
function Playing({ width, height, font, onEnd }: Size & { font?: string; onEnd: (score: number) => void }) {
    const [frame, setFrame] = useState<{ game: Game; at: number }>(() => ({ game: newGame(), at: 0.5 }));
    const deck = useRef({ at: 0.5, turn: 0 });
    const end = useRef(onEnd);
    useEffect(() => { end.current = onEnd; }, [onEnd]);

    useEffect(() => {
        let game = newGame();
        let last = 0;
        let request = requestAnimationFrame(function tick(now: number) {
            // A tab in the background comes back where it was
            const seconds = Math.min(0.05, last ? (now - last) / 1000 : 0);
            last = now;
            const d = deck.current;
            d.at = Math.min(1, Math.max(0, d.at + d.turn * KEY_SPEED * seconds));
            game = step(game, seconds, d.at, (DECK / 2 + 8) / width);
            setFrame({ game, at: d.at });
            if (game.left > 0) request = requestAnimationFrame(tick);
            else end.current(game.score);
        });
        return () => cancelAnimationFrame(request);
    }, [width]);

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const turnOf = (key: string) => (key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0);
        const onKey = (e: KeyboardEvent) => {
            const turn = turnOf(e.key);
            if (!turn || typing(e.target)) return;
            e.preventDefault();
            if (e.type === 'keydown') deck.current.turn = turn;
            else if (deck.current.turn === turn) deck.current.turn = 0;
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); };
    }, []);

    const drag = (e: GestureResponderEvent) => { deck.current.at = Math.min(1, Math.max(0, e.nativeEvent.locationX / width)); };
    const hover = Platform.OS === 'web'
        ? { onPointerMove: (e: { nativeEvent: { offsetX: number } }) => { deck.current.at = e.nativeEvent.offsetX / width; } } : {};
    const { game, at } = frame;
    const text = { fontFamily: font, color: '#FFFFFF', fontSize: font ? 10 : 13, fontWeight: font ? undefined : '700' as const };
    return (
        <View
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={drag}
            onResponderMove={drag}
            {...hover as object}
            accessibilityLabel="Catch the notes"
            style={[{ position: 'absolute', left: 0, top: 0, width, height, backgroundColor: 'rgba(10, 4, 32, 0.72)' }, Platform.OS === 'web' ? { touchAction: 'none', cursor: 'none' } as object : null]}
        >
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
                {game.drops.map(d => (
                    <Ionicons key={d.id} name={LOOK[d.kind].icon} size={24} color={LOOK[d.kind].color} style={{ position: 'absolute', left: d.x * width - 12, top: d.y * height - 12 }} />
                ))}
                <View style={{ position: 'absolute', left: at * width - DECK / 2, top: CATCH_Y * height - 8, width: DECK, height: 22, borderRadius: 5, borderWidth: 2, borderColor: '#FF4FA3', backgroundColor: '#3A2070', boxShadow: '0 0 12px 2px rgba(255, 79, 163, 0.8)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: '#FFE14D' }} />
                    <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: '#FFE14D' }} />
                </View>
                <View className="flex-row justify-between" style={{ padding: 8 }}>
                    <Text style={text}>{game.score}</Text>
                    {game.streak > 2 && <Text style={[text, { color: '#5DFF9B' }]}>x{game.streak}</Text>}
                    <Text style={text}>{Math.ceil(game.left)}s</Text>
                </View>
            </View>
        </View>
    );
}

/** A quick game in the scene; the best score is the room's. */
export function Arcade(props: WorldProps) {
    const { titleFont } = useRoomStyle();
    const [on, setOn] = useState(false);
    const [last, setLast] = useState<number | null>(null);
    const best = props.highScore;
    const onEnd = (score: number) => {
        setOn(false);
        setLast(score);
        if (score > (best?.score || 0)) play(props.roomId, 'score', { score });
    };
    return (
        <Scene
            {...props}
            world="arcade"
            front={size => on && <Playing {...size} font={titleFont} onEnd={onEnd} />}
            bar={
                <>
                    <BarButton label={on ? 'Stop' : last === null ? 'Play' : 'Play again'} icon={on ? 'stop' : 'game-controller'} color="#3BE8FF" onPress={() => setOn(!on)} />
                    <BarText>{on ? 'Drag, move the mouse or use the arrow keys' : last === null ? WORLDS.arcade.hint : `You scored ${last}`}</BarText>
                    <BarText right>{best ? `Room best ${best.score} by ${best.name}` : 'No high score yet'}</BarText>
                </>
            }
        />
    );
}
