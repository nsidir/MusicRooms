import { useEffect, useRef, useState } from 'react';
import { Circle, burning, lightCandle } from '../../../systems/room/worlds/circle';
import { useRoomPlay } from './usePlay';

/** The candles that burn now. `onVisit`: all of them did, and someone comes. */
export function useCircle(onVisit?: (spirit: string) => void) {
    // Acts can come faster than the page draws: each counts from the one before
    const circle = useRef<Circle>([]);
    const [lit, setLit] = useState<Circle>([]);
    useRoomPlay(event => {
        if (event.act !== 'candle') return;
        const next = lightCandle(circle.current, event.candle!, event.spark!, Date.now());
        circle.current = next.circle;
        setLit(next.circle);
        if (next.visitor) onVisit?.(next.visitor);
    });
    const any = lit.length > 0;
    useEffect(() => {
        if (!any) return;
        const timer = setInterval(() => setLit(burning(circle.current, Date.now())), 1000);
        return () => clearInterval(timer);
    }, [any]);
    return lit.map(c => c.candle);
}
