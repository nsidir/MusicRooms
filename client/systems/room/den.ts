/**
 * Colours of the Cozy den style. Its shared panels are the same components as
 * in Classic: they read these through the CSS variables behind Tailwind's
 * white / gray / primary / dark / surface (defaults in global.css).
 */
import { Palette, colorVars } from './settings';

/** Outlines, and the ink on paper. */
export const INK = '#3A2019';
export const INK_SOFT = '#6D4A3C';
export const PAPER = '#FDF1DA';
export const LAMP = '#FFD99A';
export const WALL = '#5A332C';
/** Handwriting on paper. */
export const RUST = '#8F3F2C';

/** Dark wood with cream text. The accent follows the room's palette. */
export const woodVars = (palette: Palette) => colorVars({
    primary: palette.id === 'default' ? '#D0633C' : palette.primary,
    dark: '#2C1712', surface: '#3F241B',
    white: '#FFF1DD', 'gray-200': '#F6DDC4', 'gray-300': '#ECD0B4', 'gray-400': '#D3B194',
    'gray-500': '#C4A085', 'gray-600': '#B8937A', 'gray-700': '#7A4B38', 'gray-800': '#5B3527',
    pill: '#5B3527', handoff: '#5B3527',
});

/** The notebook: cream paper with dark ink. */
export const PAPER_VARS = colorVars({
    primary: '#A4513C', dark: '#F5E3C3', surface: PAPER,
    white: INK, 'gray-200': INK, 'gray-300': '#4A2D22', 'gray-400': INK_SOFT,
    'gray-500': '#77533F', 'gray-600': '#77533F', 'gray-700': '#D9B48C', 'gray-800': '#ECD9B9',
    'green-400': '#3F6B2F', pill: '#ECD9B9', handoff: '#ECD9B9',
});
