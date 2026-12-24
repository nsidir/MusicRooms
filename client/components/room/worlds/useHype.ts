import { useRef } from 'react';
import { Hype, addHype } from '../../../systems/room/worlds/play';
import { useRoomPlay } from './usePlay';

/** Every act on the stage excites the crowd; `onFull` when it can't take more. */
export function useHype(onFull: () => void) {
    const hype = useRef<Hype>({ level: 0, at: 0 });
    useRoomPlay(() => {
        const next = addHype(hype.current, Date.now());
        hype.current = next.hype;
        if (next.full) onFull();
    });
}
