/**
 * Decorations of the Cozy den (ids mirror server/services/roomSettings.js).
 * The owner picks them; the art is in components/room/decorArt.ts.
 */
export type DecorPlace = 'window' | 'shelf' | 'hanging' | 'air';

export type ShelfGroup = 'Pets' | 'Plants' | 'Lights' | 'Things';

export interface Decoration {
    id: string;
    name: string;
    place: DecorPlace;
    /** On the shelf: where the picker lists it. */
    group?: ShelfGroup;
    /** Size on the shelf, px. */
    width?: number;
    height?: number;
}

const shelf = (id: string, name: string, group: ShelfGroup, width: number, height: number): Decoration =>
    ({ id, name, place: 'shelf', group, width, height });
const view = (id: string, name: string): Decoration => ({ id, name, place: 'window' });
const hanging = (id: string, name: string): Decoration => ({ id, name, place: 'hanging' });
const air = (id: string, name: string): Decoration => ({ id, name, place: 'air' });

/** Shelf decorations stand in this order, from the left. */
export const DECORATIONS: Decoration[] = [
    view('window', 'This season'),
    view('window-spring', 'Spring'),
    view('window-summer', 'Summer'),
    view('window-autumn', 'Autumn'),
    view('window-winter', 'Winter'),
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
    hanging('fairy', 'Fairy lights'),
    hanging('bunting', 'Bunting'),
    hanging('lanterns', 'Paper lanterns'),
    hanging('stars', 'Paper stars'),
    hanging('ivy', 'Ivy'),
    air('fireflies', 'Fireflies'),
    air('leaves', 'Autumn leaves'),
    air('petals', 'Blossom'),
    air('snow', 'Snow'),
];

/** The picker's sections. `one`: a new pick replaces the last one. */
export const DECOR_SECTIONS: { title: string; one: boolean; items: Decoration[] }[] = [
    ...(['Pets', 'Plants', 'Lights', 'Things'] as const).map(group =>
        ({ title: group, one: false, items: DECORATIONS.filter(d => d.group === group) })),
    { title: 'Window', one: true, items: DECORATIONS.filter(d => d.place === 'window') },
    { title: 'Across the top', one: true, items: DECORATIONS.filter(d => d.place === 'hanging') },
    { title: 'In the air', one: true, items: DECORATIONS.filter(d => d.place === 'air') },
];

/** Until the owner picks. */
export const DEFAULT_DECOR = ['window', 'plant', 'cat'];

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

/** The decorations of a room, in display order: known ones, and one each at the window, across the top and in the air. */
export const roomDecor = (ids: unknown): Decoration[] => {
    const picked = Array.isArray(ids) ? ids : DEFAULT_DECOR;
    const taken = new Set<DecorPlace>();
    return DECORATIONS.filter(d => {
        if (!picked.includes(d.id)) return false;
        if (d.place === 'shelf') return true;
        if (taken.has(d.place)) return false;
        taken.add(d.place);
        return true;
    });
};

/** Add a decoration, or take it away. */
export const toggleDecor = (ids: string[], id: string): string[] => {
    if (ids.includes(id)) return ids.filter(other => other !== id);
    const placeOf = (other: string) => DECORATIONS.find(d => d.id === other)?.place;
    const place = placeOf(id);
    return [...ids.filter(other => place === 'shelf' || placeOf(other) !== place), id];
};

/** A random room: a few things on the radio, and maybe something hung up and in the air. */
export const surpriseDecor = (random: () => number = Math.random): string[] => {
    const from = (place: DecorPlace) => DECORATIONS.filter(d => d.place === place).map(d => d.id);
    const pick = (list: string[]) => list.splice(Math.floor(random() * list.length), 1)[0];
    const things = from('shelf');
    const picked = Array.from({ length: 4 + Math.floor(random() * 4) }, () => pick(things));
    if (random() < 0.7) picked.push('window');
    if (random() < 0.8) picked.push(pick(from('hanging')));
    if (random() < 0.5) picked.push(pick(from('air')));
    return picked;
};

/** Space between two things on the shelf, px. */
export const SHELF_GAP = 10;

/**
 * How to fit things on a shelf this wide: a full one is drawn smaller, and
 * they stand a little in front of each other.
 */
export const shelfLayout = (items: Decoration[], width: number): { scale: number; gap: number } => {
    const total = items.reduce((sum, d) => sum + d.width!, 0);
    const between = Math.max(0, items.length - 1);
    if (!items.length || width <= 0 || total + between * SHELF_GAP <= width) return { scale: 1, gap: SHELF_GAP };
    // Up to a quarter of the average width behind the next one, then smaller
    const overlap = (total / items.length) * 0.25;
    if (total - between * overlap <= width) return { scale: 1, gap: (width - total) / between };
    const scale = width / (total - between * overlap);
    return { scale, gap: -overlap * scale };
};
