import { useEffect, useRef, useState } from 'react';
import { Hype, addHype, hypeAt } from '../../../systems/room/worlds/play';
import { useRoomPlay } from './usePlay';

/** How excited the crowd is now, 0..100: every act on the stage adds to it. */
export function useHype(onFull?: () => void) {
    // Acts can come faster than the page draws: each counts from the one before
    const hype = useRef<Hype>({ level: 0, at: 0 });
    const [level, setLevel] = useState(0);
    useRoomPlay(() => {
        const next = addHype(hype.current, Date.now());
        hype.current = next.hype;
        setLevel(next.hype.level);
        if (next.full) onFull?.();
    });
    const calming = level > 0;
    useEffect(() => {
        if (!calming) return;
        const timer = setInterval(() => setLevel(hypeAt(hype.current, Date.now())), 400);
        return () => clearInterval(timer);
    }, [calming]);
    return level;
}
