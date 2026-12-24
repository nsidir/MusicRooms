/**
 * Decorations by style: what there is, and what a room has. The ids mirror
 * server/services/roomDecor.js. Only the room's owner picks.
 */
import { Decoration, ONE_ONLY, air, hanging, shelf, view } from './decoration';
import { WORLDS, WorldId } from './worlds';

const DEN: Decoration[] = [
    view('window', 'This season', 'Window'),
    view('window-spring', 'Spring', 'Window'),
    view('window-summer', 'Summer', 'Window'),
    view('window-autumn', 'Autumn', 'Window'),
    view('window-winter', 'Winter', 'Window'),
    shelf('gramophone', 'Gramophone', 'Things', 80, 88),
    shelf('bonsai', 'Bonsai', 'Plants', 92, 76),
    shelf('books', 'Books', 'Things', 90, 60),
    shelf('kitten', 'Kitten', 'Pets', 58, 74),
    shelf('snake', 'Snake plant', 'Plants', 48, 82),
    shelf('clock', 'Clock', 'Things', 66, 66),
    shelf('cactus', 'Cactus', 'Plants', 50, 70),
    shelf('teapot', 'Teapot', 'Things', 84, 60),
    shelf('mug', 'Hot cocoa', 'Things', 56, 64),
    shelf('candles', 'Candles', 'Lights', 72, 78),
    shelf('puppy', 'Puppy', 'Pets', 104, 56),
    shelf('monstera', 'Monstera', 'Plants', 78, 88),
    shelf('lava', 'Lava lamp', 'Lights', 38, 86),
    shelf('records', 'Records', 'Things', 86, 70),
    shelf('fishbowl', 'Goldfish', 'Pets', 64, 62),
    shelf('succulent', 'Succulent', 'Plants', 60, 58),
    shelf('photo', 'Photo', 'Things', 58, 68),
    shelf('camera', 'Camera', 'Things', 66, 54),
    shelf('pothos', 'Pothos', 'Plants', 72, 72),
    shelf('globe', 'Globe', 'Things', 68, 74),
    shelf('snowglobe', 'Snow globe', 'Things', 58, 64),
    shelf('lavender', 'Lavender', 'Plants', 58, 82),
    shelf('pumpkin', 'Pumpkin', 'Things', 64, 56),
    shelf('flowers', 'Flowers', 'Plants', 62, 88),
    shelf('plant', 'Leafy plant', 'Plants', 72, 76),
    shelf('lamp', 'Lamp', 'Lights', 70, 90),
    shelf('cat', 'Cat', 'Pets', 126, 74),
    hanging('fairy', 'Fairy lights', 48),
    hanging('bunting', 'Bunting', 48),
    hanging('lanterns', 'Paper lanterns', 56),
    hanging('stars', 'Paper stars', 56),
    hanging('ivy', 'Ivy', 56),
    air('fireflies', 'Fireflies'),
    air('leaves', 'Autumn leaves'),
    air('petals', 'Blossom'),
    air('snow', 'Snow'),
];

export type DecorStyle = 'den' | WorldId;
export type Decor = Partial<Record<DecorStyle, string[]>>;

/** What can be picked in each style, and what is there until the owner does. */
export const CATALOGUE: Record<DecorStyle, { decorations: Decoration[]; defaults: string[] }> = {
    den: { decorations: DEN, defaults: ['window', 'plant', 'cat'] },
    ...WORLDS,
};

export const isDecorated = (style: string): style is DecorStyle => style in CATALOGUE;

/** The style's decorations as the picker lists them. */
export const decorSections = (style: DecorStyle): { title: string; one: boolean; items: Decoration[] }[] => {
    const all = CATALOGUE[style].decorations;
    return [...new Set(all.map(d => d.group))].map(title => {
        const items = all.filter(d => d.group === title);
        return { title, one: ONE_ONLY.includes(items[0].place), items };
    });
};

/** The decorations of a room, in display order: known ones, and one each of the places that hold one. */
export const roomDecor = (style: DecorStyle, picked: string[] | undefined): Decoration[] => {
    const { decorations, defaults } = CATALOGUE[style];
    const ids = picked || defaults;
    const taken = new Set<string>();
    return decorations.filter(d => {
        if (!ids.includes(d.id) || taken.has(d.place)) return false;
        if (ONE_ONLY.includes(d.place)) taken.add(d.place);
        return true;
    });
};

/** Picks from the server or an older room (a bare list was the den's), without what this client doesn't know. */
export const cleanDecor = (value: unknown): Decor => {
    const byStyle = Array.isArray(value) ? { den: value } : value && typeof value === 'object' ? value : {};
    return Object.fromEntries(Object.entries(byStyle)
        .filter(([style, ids]) => isDecorated(style) && Array.isArray(ids))
        .map(([style, ids]) => [style, roomDecor(style as DecorStyle, ids).map(d => d.id)]));
};

/** Add a decoration, or take it away. */
export const toggleDecor = (style: DecorStyle, ids: string[], id: string): string[] => {
    if (ids.includes(id)) return ids.filter(other => other !== id);
    const placeOf = (other: string) => CATALOGUE[style].decorations.find(d => d.id === other)!.place;
    const place = placeOf(id);
    return [...ids.filter(other => !ONE_ONLY.includes(place) || placeOf(other) !== place), id];
};

/** A random room: a few things standing and moving, a view, and maybe something hung up and in the air. */
export const surpriseDecor = (style: DecorStyle, random: () => number = Math.random): string[] => {
    const all = CATALOGUE[style].decorations;
    const pick = (place: Decoration['place'], count: number) => {
        const ids = all.filter(d => d.place === place).map(d => d.id);
        return Array.from({ length: Math.min(count, ids.length) }, () => ids.splice(Math.floor(random() * ids.length), 1)[0]);
    };
    return [
        ...pick('view', 1), ...pick('shelf', 4 + Math.floor(random() * 4)), ...pick('mover', 2 + Math.floor(random() * 3)),
        ...pick('hanging', random() < 0.8 ? 1 : 0), ...pick('air', random() < 0.6 ? 1 : 0),
    ];
};

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** Time zones with the seasons the other way round. */
const SOUTHERN = /^(Australia|Antarctica)\/|Auckland|Chatham|Fiji|Sao_Paulo|Argentina|Buenos_Aires|Montevideo|Asuncion|Santiago|Punta_Arenas|La_Paz|Lima|Johannesburg|Maseru|Mbabane|Gaborone|Windhoek|Harare|Lusaka|Maputo|Antananarivo|Mauritius/;

/** The season on a day, where the viewer is. */
export const seasonOf = (date: Date, timeZone = ''): Season => {
    const quarter = Math.floor(((date.getMonth() + 1) % 12) / 3);
    return (['winter', 'spring', 'summer', 'autumn'] as const)[(quarter + (SOUTHERN.test(timeZone) ? 2 : 0)) % 4];
};

/** What a window decoration shows: its own season, or today's. */
export const windowSeason = (id: string, date = new Date()): Season =>
    (id.split('-')[1] as Season | undefined) || seasonOf(date, Intl.DateTimeFormat().resolvedOptions().timeZone);

/** Space between two things on the shelf, px. */
export const SHELF_GAP = 10;

/**
 * How to fit things on a shelf this wide: a full one is drawn smaller, and
 * they stand a little in front of each other.
 */
export const shelfLayout = (items: Decoration[], width: number): { scale: number; gap: number } => {
    const total = items.reduce((sum, d) => sum + d.width, 0);
    const between = Math.max(0, items.length - 1);
    if (!items.length || width <= 0 || total + between * SHELF_GAP <= width) return { scale: 1, gap: SHELF_GAP };
    // Up to a quarter of the average width behind the next one, then smaller
    const overlap = (total / items.length) * 0.25;
    if (total - between * overlap <= width) return { scale: 1, gap: (width - total) / between };
    const scale = width / (total - between * overlap);
    return { scale, gap: -overlap * scale };
};
