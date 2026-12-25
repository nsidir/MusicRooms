/** Buffer decisions of the converted stream (see convertedStream), kept pure so they can be unit-tested. */

export type Ranges = readonly (readonly [start: number, end: number])[];

/** Seconds of film kept ready ahead of the playhead, and behind it for small jumps back. */
export const AHEAD = 40;
export const BEHIND = 30;
/** A gap this small in front of the playhead is stepped over: the first picture rarely sits at exactly 0. */
const MAX_GAP = 1;
/** The stream may stop this long before the stated length (sound and picture differ a little). */
const END_MARGIN = 5;

/** End of the buffered stretch `t` is in; `t` itself when nothing is buffered there. */
export const bufferedUntil = (ranges: Ranges, t: number): number =>
    ranges.find(([start, end]) => t >= start && t < end)?.[1] ?? t;

/** Where to move a playhead that waits just before a buffered stretch; null = it is fine where it is. */
export const gapJump = (ranges: Ranges, t: number): number | null => {
    if (bufferedUntil(ranges, t) > t) return null;
    const next = ranges.find(([start]) => start >= t && start - t <= MAX_GAP);
    return next ? next[0] + 0.01 : null;
};

/**
 * The stream asked for from `from` ended by itself, with the film buffered up
 * to `until`: is the film over? If not it was cut short, and the rest has to
 * be asked for. No progress at all means there is nothing more to come.
 */
export const isFilmOver = (from: number, until: number, duration: number): boolean =>
    until >= duration - END_MARGIN || until - from < 1;
