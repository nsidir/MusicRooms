/**
 * Room options (mirrors server/services/roomSettings.js). The defaults are
 * the original room: public, default look, any content, one DJ who hands
 * the seat over on request, one shared queue.
 */

import { Decor, cleanDecor } from './decor';
import { WorldId } from './worlds';

export { CLASSIC_COLORS, PALETTES, colorVars, paletteById, paletteVars } from './palette';
export type { Palette } from './palette';

export type Visibility = 'public' | 'private';
export type ContentType = 'all' | 'music' | 'youtube' | 'movies';
export type SeatMode = 'request' | 'steal' | 'both';

export type RoomStyle = 'classic' | 'den' | 'chat' | 'christmas' | WorldId;

export interface RoomTheme {
    style: RoomStyle;
    palette: string;
    /** An uploaded image (/api/uploads/…) or an https URL. */
    backgroundUrl: string | null;
    /** What the owner picked, by style (see decor.ts). A style that is missing has its defaults. */
    decor: Decor;
}

export interface RoomSettings {
    visibility: Visibility;
    theme: RoomTheme;
    content: ContentType;
    genre: string;
    /** Music rooms: the video is covered, so there is only audio. */
    hideVideo: boolean;
    personalLists: boolean;
    djCount: number;
    seatMode: SeatMode;
}

export const MAX_DJS = 5;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
    visibility: 'public',
    theme: { style: 'classic', palette: 'default', backgroundUrl: null, decor: {} },
    content: 'all',
    genre: 'any',
    hideVideo: false,
    personalLists: false,
    djCount: 1,
    seatMode: 'request',
};

export const STYLES: { id: RoomStyle; name: string; hint: string }[] = [
    { id: 'classic', name: 'Classic', hint: 'The original room' },
    { id: 'den', name: 'Cozy den', hint: 'A wooden radio and a notebook, with decorations you pick' },
    { id: 'chat', name: 'Group chat', hint: 'The conversation first, songs in it' },
    { id: 'christmas', name: 'Christmas', hint: 'The original room with lights, a garland and falling snow' },
    { id: 'reef', name: 'Under the sea', hint: 'An aquarium over the player: feed the fish together' },
    { id: 'orbit', name: 'Space station', hint: 'A base among the stars: draw constellations, launch the rocket' },
    { id: 'arcade', name: 'Neon arcade', hint: "Neon and pixels, with a game to play and the room's high score to beat" },
    { id: 'garden', name: 'Garden', hint: 'Plant, water and harvest flower beds the whole room shares' },
    { id: 'stage', name: 'Live stage', hint: 'An animal band and a crowd: throw confetti and fill the hype bar' },
];

export const CONTENT_OPTIONS: { id: ContentType; label: string; hint: string }[] = [
    { id: 'all', label: 'Everything', hint: 'Songs, YouTube videos and films' },
    { id: 'music', label: 'Music', hint: 'Songs with DJ mix; no Cinema' },
    { id: 'youtube', label: 'YouTube', hint: 'Any YouTube video; no DJ mix or Cinema' },
    { id: 'movies', label: 'Movies', hint: 'Films and series only' },
];

export const GENRES: { id: string; label: string }[] = [
    { id: 'any', label: 'Any' },
    { id: 'pop', label: 'Pop' },
    { id: 'rock', label: 'Rock' },
    { id: 'hiphop', label: 'Hip-hop' },
    { id: 'rnb', label: 'R&B' },
    { id: 'electronic', label: 'Electronic' },
    { id: 'house', label: 'House' },
    { id: 'techno', label: 'Techno' },
    { id: 'jazz', label: 'Jazz' },
    { id: 'classical', label: 'Classical' },
    { id: 'metal', label: 'Metal' },
    { id: 'indie', label: 'Indie' },
    { id: 'latin', label: 'Latin' },
    { id: 'reggae', label: 'Reggae' },
    { id: 'country', label: 'Country' },
    { id: 'lofi', label: 'Lo-fi' },
    { id: 'kpop', label: 'K-pop' },
    { id: 'greek', label: 'Greek' },
    { id: 'other', label: 'Other' },
];

export const genreLabel = (id: string | undefined): string => GENRES.find(g => g.id === id)?.label || 'Any';

export const SEAT_MODES: { id: SeatMode; label: string; hint: string }[] = [
    { id: 'request', label: 'Request', hint: 'Ask the DJ, who approves' },
    { id: 'steal', label: 'Steal', hint: 'Grab the seat during a song: fastest has the best odds' },
    { id: 'both', label: 'Both', hint: 'Request or steal' },
];

export const allowsTracks = (s: Pick<RoomSettings, 'content'> | undefined) => (s?.content || 'all') !== 'movies';
export const allowsCinema = (s: Pick<RoomSettings, 'content'> | undefined) => ['all', 'movies'].includes(s?.content || 'all');
export const allowsMix = (s: Pick<RoomSettings, 'content'> | undefined) => ['all', 'music'].includes(s?.content || 'all');
export const allowsSteal = (s: Pick<RoomSettings, 'seatMode'> | undefined) => s?.seatMode === 'steal' || s?.seatMode === 'both';
export const allowsRequest = (s: Pick<RoomSettings, 'seatMode'> | undefined) => (s?.seatMode || 'request') !== 'steal';

/** Settings as the server would store them (same rules as its sanitizeSettings). */
export const normalizeSettings = (s: Partial<RoomSettings> | undefined): RoomSettings => {
    const merged: RoomSettings = {
        ...DEFAULT_ROOM_SETTINGS,
        ...(s || {}),
        theme: { ...DEFAULT_ROOM_SETTINGS.theme, ...(s?.theme || {}) },
    };
    // A style this client doesn't know (a newer server) is the original look
    if (!STYLES.some(s => s.id === merged.theme.style)) merged.theme.style = 'classic';
    merged.theme.decor = cleanDecor(merged.theme.decor);
    const lists = merged.personalLists && merged.content !== 'movies';
    return {
        ...merged,
        hideVideo: merged.hideVideo && merged.content === 'music',
        personalLists: lists,
        djCount: lists ? Math.min(MAX_DJS, Math.max(1, Math.round(merged.djCount) || 1)) : 1,
    };
};
