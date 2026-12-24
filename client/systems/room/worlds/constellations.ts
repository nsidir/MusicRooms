/** The space station's sky: stars people join with lines, and names for what they draw. */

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

/** Stars joined together before they get a name. */
export const NAMED_FROM = 5;

const FIRST = ['Lazy', 'Dancing', 'Great', 'Sleepy', 'Lost', 'Golden', 'Hungry', 'Singing', 'Upside-down', 'Tiny', 'Royal', 'Dizzy'];
const SECOND = ['Llama', 'Teapot', 'Saxophone', 'Whale', 'Pancake', 'Dragon', 'Sock', 'Octopus', 'Headphones', 'Hedgehog', 'Croissant', 'Kite'];

/** Every group of joined stars that is big enough, with its name: the same stars have the same one. */
export const constellations = (links: Link[]): { stars: number[]; name: string }[] => {
    const group = new Map<number, Set<number>>();
    for (const [a, b] of links) {
        const joined = new Set([a, b, ...(group.get(a) || []), ...(group.get(b) || [])]);
        for (const star of joined) group.set(star, joined);
    }
    return [...new Set(group.values())].filter(stars => stars.size >= NAMED_FROM).map(set => {
        const stars = [...set].sort((a, b) => a - b);
        const code = stars.reduce((sum, star) => (sum * 31 + star + 7) % 9973, 1);
        return { stars, name: `The ${FIRST[code % FIRST.length]} ${SECOND[Math.floor(code / FIRST.length) % SECOND.length]}` };
    });
};
