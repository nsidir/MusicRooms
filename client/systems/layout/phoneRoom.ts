/**
 * How a phone's screen is shared (pure). From top to bottom: the player with
 * what comes under it, which scrolls; the song box; the chat, whose height the
 * reader sets by its grip. Each has its own space, so none lies over another.
 */
/** The chat's grip. */
export const GRIP = 28;
/** The message box, with the line above it. */
export const COMPOSER = 58;
/** Until its size is set, the chat keeps at least this share of the space under the header... */
const CHAT_SHARE = 0.3;
/** ...and room for this many px of messages, even while typing. */
const MIN_LIST = 72;
/** Around a picker, inside the message box. */
const PICKER_GAP = 9;
const MIN_PICKER = 140;
const MAX_PICKER = 360;
const MIN_RESULTS = 160;
const MAX_RESULTS = 420;

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

export interface PhoneBlocks {
    /** Over the player. */
    scene: number;
    player: number;
    /** What comes under the player, in order. */
    under: number[];
    /** The song box; 0 while it is away. */
    box: number;
}

/**
 * `space` is the height under the header, over the keyboard. `wanted` is the
 * chat's height as the reader set it, or null: then what shows of the part
 * above ends where a block ends.
 */
export const phoneRoom = (space: number, { scene, player, under, box }: PhoneBlocks, wanted: number | null) => {
    const rest = space - box;
    const usable = Math.min(rest, GRIP + COMPOSER + MIN_LIST);
    // The player stays whole, unless the keyboard leaves no room for both
    const most = Math.max(usable, rest - player);

    let top = player;
    const limit = rest - Math.max(usable, space * CHAT_SHARE);
    if (top + scene <= limit) top += scene;
    for (const height of under) {
        if (top + height > limit) break;
        top += height;
    }
    const picker = clamp(space - player - GRIP - COMPOSER - PICKER_GAP, MIN_PICKER, MAX_PICKER);
    return {
        /** The chat, its grip included. */
        chat: wanted === null ? clamp(rest - top, usable, most) : clamp(wanted, GRIP, most),
        most,
        /** The emoji and GIF pickers, and the chat around one. The song box is away meanwhile. */
        picker,
        picking: picker + GRIP + COMPOSER + PICKER_GAP,
        /** Songs found, in the chat's place. */
        results: Math.min(rest, clamp(rest - player, MIN_RESULTS, MAX_RESULTS)),
    };
};

/** How far the part above is scrolled when `top` px of it show: the scene is there whole or not at all, the player always. */
export const sceneOffset = (top: number, scene: number, player: number) => (top >= scene + player ? 0 : scene);

/** Where a chat let go at `height` comes to rest: folded, or with its whole message box. */
export const settleChat = (height: number) =>
    height >= GRIP + COMPOSER ? height : height < GRIP + COMPOSER / 2 ? GRIP : GRIP + COMPOSER;
