/**
 * The DJ's double-tap / hold on the picture (see components/DeckGestures):
 * where they take the room. Pure.
 */

/** A double-tap seeks this far, and each further tap as far again (s). */
export const SEEK_STEP_S = 10;
/** Fast-forward speed while the picture is held. */
export const FAST_RATE = 2;

/** Where the room should go: `delta` seconds from `from`, kept inside the track (its last second at most). */
export const seekTarget = (from: number, delta: number, duration: number | null): number => {
    const to = Math.max(0, from + delta);
    return duration && duration > 1 ? Math.min(to, duration - 1) : to;
};

/** How far beyond normal play a fast-forward held for `heldMs` takes the room (s). */
export const fastForwardAhead = (heldMs: number): number => (Math.max(0, heldMs) / 1000) * (FAST_RATE - 1);
