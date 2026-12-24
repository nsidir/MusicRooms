/**
 * The world styles: each has its own scene, a strip over the player with
 * something to do in it, and its own decorations. Pictures and components are
 * in components/room/worlds.
 */
import type { Decoration } from '../decoration';
import { Palette, colorVars } from '../palette';
import { ARCADE } from './arcade';
import { GARDEN } from './garden';
import { ORBIT } from './orbit';
import { REEF } from './reef';
import { STAGE } from './stage';

export interface World {
    /** Behind the page's picture. */
    page: string;
    /** Tailwind's themed colours (see global.css). */
    colors: Record<string, string>;
    /** Height of the strip over the player, px. */
    strip: { wide: number; phone: number };
    /** What to do in the strip. */
    hint: string;
    /** Decorations until the owner picks. */
    defaults: string[];
    decorations: Decoration[];
}

export const WORLDS = { reef: REEF, orbit: ORBIT, arcade: ARCADE, garden: GARDEN, stage: STAGE };

export type WorldId = keyof typeof WORLDS;

export const isWorld = (style: string): style is WorldId => style in WORLDS;

/** The world's colours; another palette brings its own accent. */
export const worldVars = (id: WorldId, palette: Palette) =>
    colorVars({ ...WORLDS[id].colors, ...(palette.id === 'default' ? {} : { primary: palette.primary }) });
