/** Timing of a transition preview (pure; context seconds). See preview.ts. */
export interface PreviewTimelineInput {
    outDuration: number;
    inDuration: number;
    /** Blend length (s). */
    length: number;
    mixStart: number;
    inStart: number;
    preroll: number;
    postroll: number;
}

export interface PreviewTimeline {
    /** Preview start: the outgoing source begins here … */
    start: number;
    /** … from this offset (mixStart − preroll, clamped at 0). */
    outOffset: number;
    /** Blend start: the incoming source begins here (from inStart). */
    blendStart: number;
    length: number;
    /** The outgoing source stops here (blend end, or the track's own end). */
    outStop: number;
    /** End of the whole preview (blend end + postroll). */
    end: number;
}

export const previewTimeline = (i: PreviewTimelineInput, start: number): PreviewTimeline => {
    const nonNeg = (x: number) => (Number.isFinite(x) ? Math.max(0, x) : 0);
    const mixStart = Math.min(nonNeg(i.mixStart), i.outDuration);
    const inStart = Math.min(nonNeg(i.inStart), Math.max(0, i.inDuration - 0.01));
    const length = nonNeg(i.length);
    const pre = Math.min(nonNeg(i.preroll), mixStart);
    const outOffset = mixStart - pre;
    const blendStart = start + pre;
    const blendEnd = blendStart + length;
    const outStop = Math.min(blendEnd, start + (i.outDuration - outOffset));
    const post = Math.min(nonNeg(i.postroll), Math.max(0, i.inDuration - inStart - length));
    return { start, outOffset, blendStart, length, outStop, end: blendEnd + post };
};
