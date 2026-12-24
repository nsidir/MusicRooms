/**
 * Colours of the Cozy den style. Its shared panels are the same components as
 * in Classic: they read these through the CSS variables behind Tailwind's
 * white / gray / primary / dark / surface (defaults in global.css).
 */
import { Palette, colorVars } from './settings';

/** Outlines, and the ink on paper. */
export const INK = '#3A2019';
export const INK_SOFT = '#5A3A2D';
/** Aged paper: light enough for ink, close enough to the wood around it. */
export const PAPER = '#D9BC96';
export const WALL = '#5A332C';
/** Handwriting on paper. */
export const RUST = '#7A2F20';

/** Dark wood with cream text. The accent follows the room's palette. */
export const woodVars = (palette: Palette) => colorVars({
    primary: palette.id === 'default' ? '#D0633C' : palette.primary,
    dark: '#2C1712', surface: '#3F241B',
    white: '#FFF1DD', 'gray-200': '#F6DDC4', 'gray-300': '#ECD0B4', 'gray-400': '#D3B194',
    'gray-500': '#C4A085', 'gray-600': '#B8937A', 'gray-700': '#7A4B38', 'gray-800': '#5B3527',
    pill: '#5B3527', handoff: '#5B3527',
});

/** The notebook: aged paper with dark ink. */
export const PAPER_VARS = colorVars({
    primary: '#9A4430', dark: '#CBAB83', surface: PAPER,
    white: INK, 'gray-200': INK, 'gray-300': '#432820', 'gray-400': INK_SOFT,
    'gray-500': '#5E3E2F', 'gray-600': '#5E3E2F', 'gray-700': '#A97C58', 'gray-800': '#C6A57D',
    'green-400': '#2F5522', pill: '#C6A57D', handoff: '#C6A57D',
});
