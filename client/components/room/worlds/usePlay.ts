import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { socket } from '../../../services/socket';
import type { Act, PlayEvent } from '../../../systems/room/worlds/play';

/** Do something in the room's world; it happens when the server passes it on, to everyone at once. */
export const play = (roomId: string, act: Act, fields: Partial<PlayEvent> = {}) => socket.emit('room_play', { roomId, act, ...fields });

/** What people in the room do. */
export function useRoomPlay(onPlay: (event: PlayEvent) => void) {
    const handle = useEffectEvent(onPlay);
    useEffect(() => {
        const listener = (event: PlayEvent) => handle(event);
        socket.on('room_play', listener);
        return () => { socket.off('room_play', listener); };
    }, []);
}

let nextKey = 1;
/** At most this many at a time, so a room full of taps stays smooth. */
const MOST = 10;

/** Things that show for a moment and go by themselves. */
export function usePassing<T extends object>(ms: number) {
    const [items, setItems] = useState<(T & { key: number })[]>([]);
    const add = useCallback((item: T, most = MOST) => {
        const key = nextKey++;
        setItems(list => [...list, { ...item, key }].slice(-most));
        setTimeout(() => setItems(list => list.filter(i => i.key !== key)), ms);
    }, [ms]);
    return [items, add] as const;
}
