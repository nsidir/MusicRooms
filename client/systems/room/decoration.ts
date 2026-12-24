/** Where a decoration goes. `mover`: it swims, flies or floats around by itself. */
export type DecorPlace = 'view' | 'shelf' | 'mover' | 'hanging' | 'air';

export interface Decoration {
    id: string;
    name: string;
    place: DecorPlace;
    /** The picker's section it is listed in. */
    group: string;
    /** Size, px (for what hangs across the top: only its height). */
    width: number;
    height: number;
}

const make = (place: DecorPlace) => (id: string, name: string, group: string, width = 0, height = 0): Decoration =>
    ({ id, name, place, group, width, height });

/** Standing things are given in the order they stand, from the left. */
export const shelf = make('shelf');
export const mover = make('mover');
export const view = (id: string, name: string, group = 'View') => make('view')(id, name, group);
export const hanging = (id: string, name: string, height: number) => make('hanging')(id, name, 'Across the top', 240, height);
export const air = (id: string, name: string) => make('air')(id, name, 'In the air');

/** One at a time: a new pick replaces the last one. */
export const ONE_ONLY: DecorPlace[] = ['view', 'hanging', 'air'];
