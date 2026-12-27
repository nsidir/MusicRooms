/**
 * One steady mapping between the room clock and the AudioContext clock.
 *
 * A single reading of the two is off by up to a few tens of ms, or 200 on
 * devices with big output buffers: the context clock only moves once per
 * buffer, and the reported latency wobbles. Scheduling each deck from its own
 * reading would put matched beats that far apart, and make a playing track look
 * out of sync when it isn't. So the mapping is fixed once something plays, and
 * then only moved when readings keep disagreeing with it.
 */
import { makeTimeBase, TimeBase } from './schedule';

/** The mapping moves when the median of recent readings is off by more than this (s). */
export const DRIFT_TOLERANCE_S = 0.06;
/** A reading this far off is a jump (the context was suspended), not jitter: follow it at once (s). */
export const JUMP_S = 0.3;
/** Readings the median is taken over (~6 s of them). */
export const READINGS = 25;

/**
 * What may be moved right now: anything (`idle`: nothing sounds), a playing
 * track if it has drifted (`playing`), or nothing (`blending`: a jump on either
 * deck would pull matched beats apart).
 */
export type ClockUse = 'idle' | 'playing' | 'blending';

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export class SteadyClock {
    /** Context seconds − server seconds, at which sound is heard on time. */
    private offset: number | null = null;
    private readings: number[] = [];
    /** Counts the times the mapping moved: whatever was scheduled with an earlier one is off. */
    epoch = 0;

    /** The mapping, given a fresh reading. */
    read(ctxNow: number, serverNow: number, latency: number, use: ClockUse = 'playing'): TimeBase {
        const reading = ctxNow - latency - serverNow / 1000;
        this.readings = [...this.readings, reading].slice(-READINGS);

        if (this.offset === null || Math.abs(reading - this.offset) > JUMP_S) {
            this.readings = [reading];
            this.move(reading);
        } else if (use === 'idle') {
            this.move(median(this.readings));
        } else if (use === 'playing' && this.readings.length === READINGS) {
            const typical = median(this.readings);
            if (Math.abs(typical - this.offset) > DRIFT_TOLERANCE_S) this.move(typical);
        }
        return makeTimeBase(ctxNow, (ctxNow - latency - (this.offset as number)) * 1000, latency);
    }

    private move(offset: number) {
        this.offset = offset;
        this.epoch++;
    }
}
