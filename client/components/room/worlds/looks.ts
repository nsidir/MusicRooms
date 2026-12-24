import type { WorldId } from '../../../systems/room/worlds';

/** The cabinet around the scene, its controls and the player. */
export const CABINET: Record<WorldId, { fill: string; edge: string; trim: string; radius: number }> = {
    reef: { fill: '#8F5F2C', edge: '#5C3A1A', trim: '#E9BC6A', radius: 34 },
    orbit: { fill: '#2A2F5E', edge: '#8088C4', trim: '#4C5494', radius: 14 },
    arcade: { fill: '#160A33', edge: '#FF2F8F', trim: '#3BE8FF', radius: 10 },
    garden: { fill: '#7A5233', edge: '#4F331D', trim: '#A87A4E', radius: 18 },
    stage: { fill: '#14101F', edge: '#4B4366', trim: '#2E2844', radius: 8 },
    lodge: { fill: '#25090C', edge: '#7A4326', trim: '#D9A83A', radius: 6 },
};

/** Sparks when something in the scene is tapped. */
export const SPARKS: Record<WorldId, string[]> = {
    reef: ['#DFF8FF', '#9FE8FF', '#FFE2A0'],
    orbit: ['#FFF1B8', '#9FC4FF', '#D6A8FF'],
    arcade: ['#FF4FA3', '#3BE8FF', '#FFE14D'],
    garden: ['#FFD9E6', '#FFF0A8', '#CDEBA8'],
    stage: ['#FFE14D', '#FF4FA3', '#5DFF9B'],
    lodge: ['#FF4A56', '#FFC94A', '#FFF4E6'],
};

export const PARTY = ['#FF4FA3', '#3BE8FF', '#FFE14D', '#5DFF9B', '#A56BFF', '#FF8A3C'];
