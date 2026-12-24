/**
 * How a phone's screen is shared between the player and the chat (pure).
 * The player is always whole. What else shows without scrolling (the scene over
 * it, then what comes under it) is shown whole or not at all, so nothing is cut
 * in half. The messages get the rest: their height depends on the screen and
 * the room's style, never on how many there are.
 */
/** The message box, with the line above it. */
export const COMPOSER = 58;
/** The messages keep at least this share of the space... */
const CHAT_SHARE = 0.22;
/** ...and this many px, even while typing. */
const MIN_LIST = 96;
const MIN_PICKER = 140;
const MAX_PICKER = 360;
/** Around a picker, inside the message box. */
const PICKER_GAP = 9;

export interface PhoneBlocks {
    scene: number;
    player: number;
    /** What comes under the player, in order. */
    under: number[];
}

/** `space` is the height for the player and the chat together: under the header, over the keyboard. */
export const phoneRoom = (space: number, { scene, player, under }: PhoneBlocks) => {
    const most = space - COMPOSER - Math.max(MIN_LIST, space * CHAT_SHARE);
    const sceneFits = scene + player <= most;
    let top = sceneFits ? scene + player : player;
    if (sceneFits) {
        for (const height of under) {
            if (top + height > most) break;
            top += height;
        }
    }
    top = Math.max(0, Math.min(top, space - COMPOSER - MIN_LIST));
    return {
        sceneFits,
        /** The player's part of the screen. */
        top,
        /** The messages, above the message box. */
        list: space - COMPOSER - top,
        /** The emoji and GIF pickers, which take the messages' place. */
        picker: Math.max(MIN_PICKER, Math.min(MAX_PICKER, space - COMPOSER - PICKER_GAP - player)),
    };
};
