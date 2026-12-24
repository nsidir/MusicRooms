/** The space station's sky: stars people join with lines. */

export interface Star {
    /** 0..1 across and down the scene. */
    x: number;
    y: number;
    /** Diameter, px. */
    size: number;
}

const COLUMNS = 8;
const ROWS = 3;

/** The same sky for everyone: one star in each cell of a grid, off its middle. */
export const STARS: Star[] = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const off = (n: number) => ((Math.sin((i + 1) * n) * 43758.5453) % 1 + 1) % 1;
    return {
        x: 0.03 + ((i % COLUMNS) + 0.15 + off(12.9898) * 0.7) / COLUMNS * 0.94,
        y: 0.07 + (Math.floor(i / COLUMNS) + 0.1 + off(78.233) * 0.8) / ROWS * 0.5,
        size: 4 + Math.round(off(37.719) * 3),
    };
});

export type Link = [number, number];
