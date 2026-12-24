/**
 * What people do together in a world: the acts of the `room_play` event and
 * what the room keeps of them (mirrors server/services/roomPlay.js).
 */
export type Act = 'feed' | 'link' | 'launch' | 'score' | 'plant' | 'water' | 'harvest' | 'confetti' | 'flames' | 'phones' | 'wave' | 'light';

/** An act as everyone in the room receives it. */
export interface PlayEvent {
    act: Act;
    userId?: string;
    username: string;
    /** feed: across the water, 0..1. */
    x?: number;
    /** link: two stars. */
    a?: number;
    b?: number;
    score?: number;
    plot?: number;
    seed?: Seed;
    /** light: index in LIGHTS. */
    color?: number;
}

export const SEEDS = ['sunflower', 'tulip', 'strawberry', 'pumpkin', 'bluebell'] as const;
export type Seed = typeof SEEDS[number];

export const PLOTS = 6;
/** A bed's last stage: ready to pick. */
export const BLOOM = 3;
/** Earth stays wet this long: the next watering has to wait. */
export const WET_MS = 6000;

export interface Garden {
    plots: ({ seed: Seed; stage: number; wateredAt: number } | null)[];
    harvested: number;
}

export const EMPTY_GARDEN: Garden = { plots: Array(PLOTS).fill(null), harvested: 0 };

/** The room's best score in the arcade's game. */
export interface HighScore {
    score: number;
    name: string;
}

/** The spotlights' colours. */
export const LIGHTS = ['#FFE14D', '#FF4FA3', '#3BE8FF', '#5DFF9B', '#A56BFF'];

/** How excited the crowd is, 0..100, at a moment. It calms down by itself. */
export interface Hype {
    level: number;
    at: number;
}

const HYPE_PER_ACT = 5;
const CALM_PER_SECOND = 4;

export const hypeAt = ({ level, at }: Hype, now: number) => Math.max(0, level - ((now - at) / 1000) * CALM_PER_SECOND);

/** One more act. `full`: time for fireworks, and it starts again from nothing. */
export const addHype = (hype: Hype, now: number): { hype: Hype; full: boolean } => {
    const level = hypeAt(hype, now) + HYPE_PER_ACT;
    const full = level >= 100;
    return { hype: { level: full ? 0 : level, at: now }, full };
};
