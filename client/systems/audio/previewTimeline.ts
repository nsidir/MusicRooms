/** Timing of a transition preview (pure; context seconds). See preview.ts. */
import type { ResolvedTempo } from '../mix/types';
import { Ramp, rampAdvance, rampDuration, rampTimeToAdvance } from '../sync/tempo';

export interface PreviewTimelineInput {
    outDuration: number;
    inDuration: number;
    /** Blend length (s). */
    length: number;
    mixStart: number;
    /** Incoming position at the blend start; negative = it starts that much later. */
    inStart: number;
    preroll: number;
    postroll: number;
    /** Beat-matching ramp of the outgoing track before the blend. */
    tempo?: ResolvedTempo | null;
}

export interface PreviewTimeline {
    /** Preview start: the outgoing source begins here … */
    start: number;
    /** … from this offset (mixStart − preroll, clamped at 0). */
    outOffset: number;
    blendStart: number;
    length: number;
    /** The incoming source begins here, from this offset. */
    inStart: number;
    inOffset: number;
    /** The outgoing source stops here (blend end, or the track's own end). */
    outStop: number;
    /** Tempo ramp of the outgoing source (context time), null without one. */
    outTempo: Ramp | null;
    /** End of the whole preview (blend end + postroll). */
    end: number;
}

export const previewTimeline = (i: PreviewTimelineInput, start: number): PreviewTimeline => {
    const nonNeg = (x: number) => (Number.isFinite(x) ? Math.max(0, x) : 0);
    const mixStart = Math.min(nonNeg(i.mixStart), i.outDuration);
    const inOffset = Math.min(nonNeg(i.inStart), Math.max(0, i.inDuration - 0.01));
    const late = nonNeg(-i.inStart);
    const length = nonNeg(i.length);

    // The ramp (if any) finishes `hold` of outgoing audio before the blend.
    // Timed relative to the blend start (0) first.
    const t = i.tempo;
    const seconds = t ? rampDuration(t.ramp, t.rate) : 0;
    const rel: Ramp | null = t ? { at: -t.hold / t.rate - seconds, length: seconds, rate: t.rate } : null;
    // Outgoing audio heard in the last `p` real seconds before the blend
    const covered = (p: number) => rampAdvance(rel, -p, 0);

    // Preroll is real (heard) seconds; the audio it covers can't reach before 0
    let pre = nonNeg(i.preroll);
    if (!rel) {
        pre = Math.min(pre, mixStart);
    } else if (covered(pre) > mixStart) {
        let lo = 0, hi = pre;
        for (let k = 0; k < 50; k++) {
            const mid = (lo + hi) / 2;
            if (covered(mid) > mixStart) hi = mid; else lo = mid;
        }
        pre = lo;
    }
    const blendStart = start + pre;
    const ramp = rel ? { ...rel, at: rel.at + blendStart } : null;
    const outOffset = Math.max(0, mixStart - covered(pre));
    const blendEnd = blendStart + length;
    const outStop = Math.min(blendEnd, rampTimeToAdvance(ramp, start, i.outDuration - outOffset));
    const post = Math.min(nonNeg(i.postroll), Math.max(0, i.inDuration - inOffset - length + late));
    return {
        start, outOffset, blendStart, length, outStop, inStart: blendStart + late, inOffset, end: blendEnd + post, outTempo: ramp
    };
};

/** Preroll that lets a preview play the whole tempo ramp (capped), else `base`. */
export const previewPreroll = (base: number, tempo?: ResolvedTempo | null, max = 24): number => {
    if (!tempo) return base;
    return Math.min(max, Math.max(base, rampDuration(tempo.ramp, tempo.rate) + tempo.hold / tempo.rate + 2));
};
