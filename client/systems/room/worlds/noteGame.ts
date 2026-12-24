/**
 * The arcade's game: notes and stars fall, and the player's cassette deck
 * catches them for half a minute. Bugs cost points and the streak.
 */
export type DropKind = 'note' | 'star' | 'bug';

export interface Drop {
    id: number;
    kind: DropKind;
    /** 0..1 across and down. */
    x: number;
    y: number;
    /** Heights per second. */
    speed: number;
}

export interface Game {
    /** Seconds left. */
    left: number;
    score: number;
    /** Notes and stars caught in a row. */
    streak: number;
    drops: Drop[];
    /** Seconds until the next drop. */
    nextIn: number;
    nextId: number;
}

export const GAME_SECONDS = 30;
/** How far down things are caught, 0..1. */
export const CATCH_Y = 0.84;
const BUG_COST = 30;

export const newGame = (): Game => ({ left: GAME_SECONDS, score: 0, streak: 0, drops: [], nextIn: 0.3, nextId: 1 });

/** Points for a catch: more in a streak. */
const worth = (kind: DropKind, streak: number) => (kind === 'star' ? 40 : 10) + Math.min(streak, 10) * 2;

/** `seconds` later. `at`: the middle of the deck; `reach`: how far it catches to each side (both 0..1). */
export const step = (game: Game, seconds: number, at: number, reach: number, random: () => number = Math.random): Game => {
    const left = Math.max(0, game.left - seconds);
    // It gets faster towards the end
    const rush = 1 - left / GAME_SECONDS;
    let { score, streak, nextIn, nextId } = game;
    const drops: Drop[] = [];
    for (const drop of game.drops) {
        const y = drop.y + drop.speed * seconds;
        if (drop.y < CATCH_Y && y >= CATCH_Y && Math.abs(drop.x - at) <= reach) {
            if (drop.kind === 'bug') {
                score = Math.max(0, score - BUG_COST);
                streak = 0;
            } else {
                score += worth(drop.kind, streak);
                streak += 1;
            }
        } else if (y < 1.1) {
            drops.push({ ...drop, y });
        } else if (drop.kind !== 'bug') {
            streak = 0;
        }
    }
    nextIn -= seconds;
    if (nextIn <= 0 && left > 1) {
        const roll = random();
        drops.push({
            id: nextId, kind: roll < 0.08 ? 'star' : roll < 0.3 ? 'bug' : 'note',
            x: 0.05 + random() * 0.9, y: -0.1, speed: 0.38 + rush * 0.35 + random() * 0.12,
        });
        nextId += 1;
        nextIn = 0.75 - rush * 0.35;
    }
    return { left, score, streak, drops, nextIn, nextId };
};
