import { FadeCurve, ResolvedTransition, TransitionPreset } from './types';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Shape a 0→1 ramp. Applied to the fade-in; the fade-out uses shape(1 - x). */
export const shape = (curve: FadeCurve, x: number): number => {
    const t = clamp01(x);
    switch (curve) {
        case 'linear':
            return t;
        case 'equal_power':
            // Constant perceived loudness through the blend: sin² + cos² = 1
            return Math.sin(t * Math.PI / 2);
        case 's_curve':
            return t * t * (3 - 2 * t);
        case 'exponential':
            return t * t;
    }
};

export interface Gains {
    /** Outgoing track volume, 0..1 */
    out: number;
    /** Incoming track volume, 0..1 */
    in: number;
}

/**
 * Gain of each deck at progress `p` (0 = blend starts, 1 = blend done).
 *
 * - fade:       classic crossfade across the whole length
 * - rise:       incoming swells in while the outgoing holds, then drops late
 * - overlap:    both tracks at full volume through the middle (fades at the edges)
 * - center_cut: both hold, then a fast swap at the halfway point
 * - cut:        hard switch at the halfway point (or instantly when length is 0)
 */
export const presetGains = (preset: TransitionPreset, curve: FadeCurve, p: number): Gains => {
    const x = clamp01(p);
    switch (preset) {
        case 'fade':
            return { out: shape(curve, 1 - x), in: shape(curve, x) };
        case 'rise':
            return {
                out: x < 0.7 ? 1 : shape(curve, (1 - x) / 0.3),
                in: shape(curve, Math.min(1, x / 0.85)) ** 1.5
            };
        case 'overlap':
            return {
                out: shape(curve, Math.min(1, (1 - x) / 0.25)),
                in: shape(curve, Math.min(1, x / 0.25))
            };
        case 'center_cut': {
            const w = 0.08; // swap window, as a fraction of the length
            return {
                out: shape(curve, (0.5 + w / 2 - x) / w),
                in: shape(curve, (x - 0.5 + w / 2) / w)
            };
        }
        case 'cut':
            return x < 0.5 ? { out: 1, in: 0 } : { out: 0, in: 1 };
    }
};

/** Gains at server time `now` for a scheduled transition. */
export const gainsAt = (spec: ResolvedTransition, startAt: number, now: number): Gains => {
    if (now < startAt) return { out: 1, in: 0 };
    if (spec.length <= 0) return { out: 0, in: 1 };
    const p = (now - startAt) / (spec.length * 1000);
    if (p >= 1) return { out: 0, in: 1 };
    return presetGains(spec.preset, spec.curve, p);
};

/** Sampled curves for drawing a preview. */
export const sampleGains = (preset: TransitionPreset, curve: FadeCurve, samples = 24): Gains[] =>
    Array.from({ length: samples }, (_, i) => presetGains(preset, curve, i / (samples - 1)));
