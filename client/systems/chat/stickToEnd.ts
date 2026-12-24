/**
 * Whether a chat list should follow its newest message (pure).
 *
 * It follows until the reader scrolls up, and again once they are back near
 * the end. Only an upward move lets go: rows render in batches, so the end can
 * move away between a scroll and its event without the reader doing anything.
 */
export interface StickState {
    stuck: boolean;
    offset: number;
}

/** Distance from the end (px) that still counts as being at the end. */
export const END_THRESHOLD = 60;

export const onScrolled = (prev: StickState, offset: number, viewport: number, content: number): StickState => {
    if (content - viewport - offset <= END_THRESHOLD) return { stuck: true, offset };
    return { stuck: prev.stuck && offset >= prev.offset, offset };
};
