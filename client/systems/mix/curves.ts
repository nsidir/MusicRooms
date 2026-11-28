import { sampleCurve } from './automation';
import { ResolvedTransition } from './types';

export interface Gains {
    /** Outgoing track volume, 0..1 */
    out: number;
    /** Incoming track volume, 0..1 */
    in: number;
}

/** Progress (0..1) through a blend at server time `now`. */
export const progressAt = (spec: Pick<ResolvedTransition, 'length'>, startAt: number, now: number): number => {
    if (now < startAt) return 0;
    if (spec.length <= 0) return 1;
    return Math.min(1, (now - startAt) / (spec.length * 1000));
};

/**
 * Deck volumes at server time `now` for a scheduled transition, from the
 * automation's volume lane. Used by the YouTube-player fallback, which can
 * only change volume; the audio engine also applies the EQ / filter lanes.
 */
export const gainsAt = (spec: ResolvedTransition, startAt: number, now: number): Gains => {
    if (now < startAt) return { out: 1, in: 0 };
    const p = progressAt(spec, startAt, now);
    if (p >= 1) return { out: 0, in: 1 };
    const lane = spec.automation.volume.lane;
    return { out: sampleCurve(lane.out, p), in: sampleCurve(lane.in, p) };
};
