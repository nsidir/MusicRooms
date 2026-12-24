/**
 * The Christmas style: the Classic room in deep red and candlelight.
 * Decorations are in components/room/ChristmasDecor.tsx.
 */
import { Palette, colorVars, paletteVars } from './settings';

export const WINE = '#4A0710';
export const GOLD = '#E8B650';

/** Deep red, berry red and warm white; another palette keeps its own colours. */
export const christmasVars = (palette: Palette) => ({
    ...colorVars({
        white: '#FFF8EA', 'gray-200': '#F1E9D8', 'gray-300': '#EAD6C4', 'gray-400': '#D9B8A8', 'gray-500': '#C49C8E',
    }),
    ...(palette.id === 'default'
        ? colorVars({
            primary: '#D9363E', dark: '#2C060C', surface: '#430C15',
            'gray-600': '#A87468', 'gray-700': '#7D3A3A', 'gray-800': '#5E1A22',
            pill: '#5E1A22', handoff: '#5E1A22',
        })
        : paletteVars(palette)),
});

export interface Flake {
    /** Across the page, 0..1. */
    x: number;
    /** Where it is when the page opens (or where it stays, without motion), 0..1. */
    start: number;
    /** Diameter, px. */
    size: number;
    opacity: number;
    /** Seconds from the top to the bottom. */
    seconds: number;
    /** Sideways drift, px. */
    sway: number;
}

/** Snowflakes, the same ones every time. Bigger ones are nearer: brighter and faster. */
export const snowflakes = (count: number): Flake[] => {
    let seed = 20261224;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 2 ** 32;
    };
    return Array.from({ length: count }, (_, i) => {
        const near = random() ** 2;
        return {
            x: (i + random()) / count,
            start: random(),
            size: 3 + near * 6,
            opacity: 0.5 + near * 0.4,
            seconds: 19 - near * 9 + random() * 3,
            sway: (random() < 0.5 ? -1 : 1) * (12 + random() * 26),
        };
    });
};

/** Enough snow for the page without filling it. */
export const flakeCount = (width: number) => Math.round(Math.min(120, Math.max(40, width / 13)));
