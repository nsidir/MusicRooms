/**
 * Room options (mirrors server/services/roomSettings.js). The defaults are
 * the original room: public, default look, any content, one DJ who hands
 * the seat over on request, one shared queue.
 */

import { DEFAULT_DECOR, roomDecor } from './decor';

export type Visibility = 'public' | 'private';
export type ContentType = 'all' | 'music' | 'youtube' | 'movies';
export type SeatMode = 'request' | 'steal' | 'both';

export type RoomStyle = 'classic' | 'den' | 'chat' | 'christmas';

export interface RoomTheme {
    style: RoomStyle;
    palette: string;
    /** An uploaded image (/api/uploads/…) or an https URL. */
    backgroundUrl: string | null;
    /** Cozy den: ids of its decorations (see decor.ts). */
    decor: string[];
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
    theme: { style: 'classic', palette: 'default', backgroundUrl: null, decor: DEFAULT_DECOR },
    content: 'all',
    genre: 'any',
    hideVideo: false,
    personalLists: false,
    djCount: 1,
    seatMode: 'request',
};

export interface Palette {
    id: string;
    name: string;
    /** Accent: buttons, highlights. */
    primary: string;
    /** Page background. */
    dark: string;
    /** Cards and panels. */
    surface: string;
}

export const PALETTES: Palette[] = [
    { id: 'default', name: 'Classic', primary: '#FF3366', dark: '#121212', surface: '#1E1E1E' },
    { id: 'ocean', name: 'Ocean', primary: '#22A6F2', dark: '#0B1621', surface: '#13263A' },
    { id: 'forest', name: 'Forest', primary: '#3DDC84', dark: '#0E1A12', surface: '#17291D' },
    { id: 'sunset', name: 'Sunset', primary: '#FF8A3D', dark: '#1C110C', surface: '#2D1B14' },
    { id: 'violet', name: 'Violet', primary: '#A970FF', dark: '#140F1F', surface: '#221A33' },
    { id: 'gold', name: 'Gold', primary: '#F5C542', dark: '#16130A', surface: '#262113' },
    { id: 'mono', name: 'Mono', primary: '#E5E5E5', dark: '#0A0A0A', surface: '#1A1A1A' },
    { id: 'neon', name: 'Neon', primary: '#39FF14', dark: '#08080F', surface: '#14142A' },
];

/** Every themed colour in its original value (as in global.css). */
export const CLASSIC_COLORS = {
    primary: '#FF3366', dark: '#121212', surface: '#1E1E1E',
    white: '#FFFFFF', 'gray-200': '#E5E7EB', 'gray-300': '#D1D5DB', 'gray-400': '#9CA3AF', 'gray-500': '#6B7280',
    'gray-600': '#4B5563', 'gray-700': '#374151', 'gray-800': '#1F2937',
    'green-400': '#4ADE80', pill: '#2B2D31', handoff: '#2A2A2A',
};

export const paletteById = (id: string | undefined): Palette =>
    PALETTES.find(p => p.id === id) || PALETTES[0];

export const STYLES: { id: RoomStyle; name: string; hint: string }[] = [
    { id: 'classic', name: 'Classic', hint: 'The original room' },
    { id: 'den', name: 'Cozy den', hint: 'A wooden radio and a notebook, with decorations you pick' },
    { id: 'chat', name: 'Group chat', hint: 'The conversation first, songs in it' },
    { id: 'christmas', name: 'Christmas', hint: 'The original room with lights, a garland and falling snow' },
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
    merged.theme.decor = roomDecor(merged.theme.decor).map(d => d.id);
    const lists = merged.personalLists && merged.content !== 'movies';
    return {
        ...merged,
        hideVideo: merged.hideVideo && merged.content === 'music',
        personalLists: lists,
        djCount: lists ? Math.min(MAX_DJS, Math.max(1, Math.round(merged.djCount) || 1)) : 1,
    };
};

/** Colours as space-separated RGB channels, for Tailwind's `rgb(var(--x) / alpha)`. */
export const colorVars = (colors: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(colors).map(([name, hex]) => {
        const n = parseInt(hex.slice(1), 16);
        return [`--color-${name}`, `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`];
    }));

/** The palette's three theme colours. */
export const paletteVars = ({ primary, dark, surface }: Palette): Record<string, string> =>
    colorVars({ primary, dark, surface });
