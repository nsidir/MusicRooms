import React, { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { socket } from '../services/socket';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';
import { FAST_RATE, SEEK_STEP_S, fastForwardAhead, seekTarget } from '../systems/sync/deckGestures';

interface Props {
    video: RoomVideoState;
    roomId: string;
    /** The track's length (s), when known. */
    getDuration: () => Promise<number | null>;
}

type Side = -1 | 1;

/** Two taps on the same side this close together are a double-tap (ms). */
const DOUBLE_TAP_MS = 350;
/** A run of seek taps is sent to the room this long after its last tap (ms). */
const SEEK_SEND_MS = 600;
/** Pressing this long starts a fast-forward (ms). */
const HOLD_MS = 400;

/**
 * The DJ's touch controls on the picture when the transport bar drives the
 * room (rooms with both music and videos, on phones). YouTube's own gestures
 * there only moved this phone's picture, which the room never heard of; these
 * move the room:
 * - double-tap the left / right half: back / forward 10 s (each further tap
 *   on that side, 10 s more), sent once the taps stop;
 * - press and hold: fast-forward at 2×. The room's audio can't play at 2×,
 *   so the room jumps ahead by what 2× covered when you let go.
 */
export default function DeckGestures({ video, roomId, getDuration }: Props) {
    const [width, setWidth] = useState(0);
    const [seek, setSeek] = useState<{ side: Side; seconds: number } | null>(null);
    // Seconds the held fast-forward has gained so far (null: not holding)
    const [ahead, setAhead] = useState<number | null>(null);
    const holding = ahead !== null;

    const lastTap = useRef<{ at: number; side: Side } | null>(null);
    const seekRun = useRef<{ side: Side; seconds: number; timer: ReturnType<typeof setTimeout> } | null>(null);
    const holdSince = useRef<number | null>(null);

    const latest = useRef({ video, roomId, getDuration });
    useEffect(() => { latest.current = { video, roomId, getDuration }; });

    /** Move the room `delta` seconds from where it is now. */
    const moveRoom = async (delta: number) => {
        const length = await latest.current.getDuration().catch(() => null);
        const { video: now, roomId: room } = latest.current;
        socket.emit('seek_video', { roomId: room, position: seekTarget(SyncManager.getExpectedTime(now), delta, length) });
    };

    const sendSeekRun = () => {
        const run = seekRun.current;
        if (!run) return;
        clearTimeout(run.timer);
        seekRun.current = null;
        setSeek(null);
        void moveRoom(run.side * run.seconds);
    };

    const stepSeek = (side: Side) => {
        const run = seekRun.current;
        if (run) clearTimeout(run.timer);
        const seconds = (run?.seconds ?? 0) + SEEK_STEP_S;
        seekRun.current = { side, seconds, timer: setTimeout(sendSeekRun, SEEK_SEND_MS) };
        setSeek({ side, seconds });
    };

    const onPress = (e: GestureResponderEvent) => {
        const side: Side = e.nativeEvent.locationX < width / 2 ? -1 : 1;
        const now = Date.now();
        // A tap on the other side ends a run of seeks
        if (seekRun.current && seekRun.current.side !== side) sendSeekRun();
        if (seekRun.current) {
            stepSeek(side);
            return;
        }
        const last = lastTap.current;
        if (last && last.side === side && now - last.at < DOUBLE_TAP_MS) {
            lastTap.current = null;
            stepSeek(side);
            return;
        }
        lastTap.current = { at: now, side };
    };

    const onLongPress = () => {
        lastTap.current = null;
        sendSeekRun();
        if (latest.current.video.paused) return;
        holdSince.current = Date.now();
        setAhead(0);
    };

    const onPressOut = () => {
        const since = holdSince.current;
        if (since === null) return;
        holdSince.current = null;
        setAhead(null);
        const gained = fastForwardAhead(Date.now() - since);
        if (gained >= 0.5) void moveRoom(gained);
    };

    // The fast-forward readout
    useEffect(() => {
        if (!holding) return;
        const id = setInterval(() => {
            const since = holdSince.current;
            if (since !== null) setAhead(fastForwardAhead(Date.now() - since));
        }, 250);
        return () => clearInterval(id);
    }, [holding]);

    // Taps still waiting to be sent go with the deck
    useEffect(() => () => {
        const run = seekRun.current;
        if (run) clearTimeout(run.timer);
    }, []);

    return (
        <Pressable
            style={styles.cover}
            onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
            onPress={onPress}
            onLongPress={onLongPress}
            onPressOut={onPressOut}
            delayLongPress={HOLD_MS}
            accessibilityLabel="Double-tap a side to skip 10 seconds; hold to fast-forward"
        >
            {seek && (
                <View pointerEvents="none" style={[styles.fill, styles.middle, seek.side < 0 ? styles.start : styles.end]}>
                    <View style={styles.pill}>
                        <Ionicons name={seek.side < 0 ? 'play-back' : 'play-forward'} size={16} color="white" />
                        <Text style={styles.text}>{seek.seconds} s</Text>
                    </View>
                </View>
            )}
            {ahead !== null && (
                <View pointerEvents="none" style={[styles.fill, styles.top]}>
                    <View style={styles.pill}>
                        <Text style={styles.text}>{FAST_RATE}×</Text>
                        <Ionicons name="play-forward" size={16} color="white" />
                        <Text style={styles.text}>+{Math.floor(ahead)} s</Text>
                    </View>
                </View>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 3 },
    fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    middle: { justifyContent: 'center', paddingHorizontal: 32 },
    start: { alignItems: 'flex-start' },
    end: { alignItems: 'flex-end' },
    top: { alignItems: 'center', paddingTop: 16 },
    pill: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8,
    },
    text: { color: 'white', fontWeight: 'bold', fontSize: 14 },
});
