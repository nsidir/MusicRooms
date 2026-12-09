import { useEffect, useReducer } from 'react';
import { clock } from '../sync/Clock';

/** Re-render the component when the server clock reaches each of `times` (ms). */
export const useRerenderAt = (times: (number | null | undefined)[]) => {
    const [, force] = useReducer((x: number) => x + 1, 0);

    useEffect(() => {
        const now = clock.now();
        const timers = times
            .filter((t): t is number => typeof t === 'number' && t > now)
            .map(t => setTimeout(force, t - now + 20));
        return () => timers.forEach(clearTimeout);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, times);
};
