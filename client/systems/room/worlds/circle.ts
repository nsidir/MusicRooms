/** The Black Lodge's candles: all of them together call a spirit. */

export const CANDLES = 12;
/** A candle goes out by itself after this long. */
export const BURN_MS = 60000;

/** Every candle is lit with a spark, 0 to this. */
export const MAX_SPARK = 99;

/** Candles that burn. */
export type Circle = { candle: number; spark: number; at: number }[];

/** Who can come, by the id of their decoration. */
export const SPIRITS = ['arm', 'giant', 'bob', 'mike', 'evolved', 'woodsman', 'doppel', 'horse', 'jumper'];

export const burning = (circle: Circle, now: number): Circle => circle.filter(({ at }) => now - at < BURN_MS);

/**
 * One more candle; a burning one stays as it is. With all of them lit they go
 * out and `visitor` comes: the sparks decide who, so nobody knows, and it is
 * the same one for everybody.
 */
export const lightCandle = (circle: Circle, candle: number, spark: number, now: number): { circle: Circle; visitor?: string } => {
    const lit = burning(circle, now);
    if (lit.some(c => c.candle === candle)) return { circle: lit };
    lit.push({ candle, spark, at: now });
    if (lit.length < CANDLES) return { circle: lit };
    return { circle: [], visitor: SPIRITS[lit.reduce((sum, c) => sum + c.spark, 0) % SPIRITS.length] };
};
