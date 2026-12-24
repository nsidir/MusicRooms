const crypto = require('crypto');

/*
 * Room options chosen at creation (and editable by the owner later).
 * DEFAULT_SETTINGS reproduce the original room: public, default look, any
 * content, one DJ who hands the seat over on request, one shared queue.
 *
 * settings: {
 *   visibility: 'public' | 'private',   // private: hidden from the list, joined with the invite code
 *   theme: { style, palette, backgroundUrl, decor },  // see STYLES, PALETTES, DECORATIONS; backgroundUrl: uploaded (/api/uploads/…) or https
 *   content: 'all' | 'music' | 'youtube' | 'movies',
 *   genre: one of GENRES ('any' = no label),
 *   hideVideo: boolean,                 // music rooms: cover the video, listeners only hear it
 *   personalLists: boolean,             // everyone builds their own list; DJs play theirs in rotation
 *   djCount: 1..MAX_DJS,                // seats in the rotation (personal lists only)
 *   seatMode: 'request' | 'steal' | 'both'
 * }
 */

const STYLES = ['classic', 'den', 'chat', 'christmas', 'reef', 'orbit', 'arcade', 'garden', 'stage'];
const PALETTES = ['default', 'ocean', 'forest', 'sunset', 'violet', 'gold', 'mono', 'neon'];
// Cozy den decorations (mirrors client/systems/room/decor.ts)
const DECORATIONS = [
    'window', 'window-spring', 'window-summer', 'window-autumn', 'window-winter',
    'gramophone', 'bonsai', 'books', 'kitten', 'snake', 'clock', 'cactus', 'teapot', 'mug', 'candles',
    'puppy', 'monstera', 'lava', 'records', 'fishbowl', 'succulent', 'photo', 'camera', 'pothos', 'globe',
    'snowglobe', 'lavender', 'pumpkin', 'flowers', 'plant', 'lamp', 'cat', 'fairy', 'bunting', 'lanterns',
    'stars', 'ivy', 'fireflies', 'leaves', 'petals', 'snow'
];
const DEFAULT_DECOR = Object.freeze(['window', 'plant', 'cat']);
const CONTENT_TYPES = ['all', 'music', 'youtube', 'movies'];
const GENRES = [
    'any', 'pop', 'rock', 'hiphop', 'rnb', 'electronic', 'house', 'techno', 'jazz', 'classical',
    'metal', 'indie', 'latin', 'reggae', 'country', 'lofi', 'kpop', 'greek', 'other'
];
const SEAT_MODES = ['request', 'steal', 'both'];
const MAX_DJS = 5;

const DEFAULT_SETTINGS = Object.freeze({
    visibility: 'public',
    theme: Object.freeze({ style: 'classic', palette: 'default', backgroundUrl: null, decor: DEFAULT_DECOR }),
    content: 'all',
    genre: 'any',
    hideVideo: false,
    personalLists: false,
    djCount: 1,
    seatMode: 'request'
});

const UPLOAD_PATH_RE = /^\/api\/uploads\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/;

/** An image this server stored (/api/uploads/…), or an https URL; else null. */
const sanitizeImageUrl = (value) => {
    if (typeof value !== 'string' || value.length > 500) return null;
    if (UPLOAD_PATH_RE.test(value)) return value;
    try {
        return new URL(value).protocol === 'https:' ? value : null;
    } catch {
        return null;
    }
};

/** Known decorations, each once; an empty list is a bare room. */
const sanitizeDecor = (value, fallback) =>
    (Array.isArray(value) ? DECORATIONS.filter(id => value.includes(id)) : [...fallback]);

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/**
 * Settings from untrusted input, field by field on top of `prev` (fields that
 * are missing or invalid keep their previous value).
 */
const sanitizeSettings = (input, prev = DEFAULT_SETTINGS) => {
    const src = input && typeof input === 'object' ? input : {};
    const base = { ...DEFAULT_SETTINGS, ...(prev || {}) };
    const prevTheme = { ...DEFAULT_SETTINGS.theme, ...(base.theme || {}) };
    const theme = src.theme && typeof src.theme === 'object' ? src.theme : {};

    const personalLists = typeof src.personalLists === 'boolean' ? src.personalLists : !!base.personalLists;
    const content = pick(src.content, CONTENT_TYPES, pick(base.content, CONTENT_TYPES, 'all'));
    const hideVideo = typeof src.hideVideo === 'boolean' ? src.hideVideo : !!base.hideVideo;
    const djCount = Number.isInteger(src.djCount) ? src.djCount : base.djCount;

    return {
        visibility: pick(src.visibility, ['public', 'private'], pick(base.visibility, ['public', 'private'], 'public')),
        theme: {
            style: pick(theme.style, STYLES, pick(prevTheme.style, STYLES, 'classic')),
            palette: pick(theme.palette, PALETTES, pick(prevTheme.palette, PALETTES, 'default')),
            backgroundUrl: 'backgroundUrl' in theme
                ? sanitizeImageUrl(theme.backgroundUrl)
                : sanitizeImageUrl(prevTheme.backgroundUrl),
            decor: sanitizeDecor(theme.decor, sanitizeDecor(prevTheme.decor, DEFAULT_DECOR))
        },
        content,
        genre: pick(src.genre, GENRES, pick(base.genre, GENRES, 'any')),
        // Only music rooms can go without the picture
        hideVideo: hideVideo && content === 'music',
        // Personal lists are for songs: a movies-only room has none
        personalLists: personalLists && content !== 'movies',
        // Several DJs only take turns playing their own lists
        djCount: personalLists && content !== 'movies'
            ? Math.min(MAX_DJS, Math.max(1, Number.isInteger(djCount) ? djCount : 1))
            : 1,
        seatMode: pick(src.seatMode, SEAT_MODES, pick(base.seatMode, SEAT_MODES, 'request'))
    };
};

/** Whether a room with these settings plays songs / YouTube videos. */
const allowsTracks = (settings) => (settings?.content || 'all') !== 'movies';
/** Whether a room with these settings has Cinema mode. */
const allowsCinema = (settings) => ['all', 'movies'].includes(settings?.content || 'all');
/** Whether DJ mix transitions apply (songs only, not arbitrary YouTube videos). */
const allowsMix = (settings) => ['all', 'music'].includes(settings?.content || 'all');
const allowsRequest = (settings) => (settings?.seatMode || 'request') !== 'steal';
const allowsSteal = (settings) => ['steal', 'both'].includes(settings?.seatMode);

// No 0/O or 1/I/L: codes get read out loud and typed on phones
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

const newInviteCode = () => {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = '';
    for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    return code;
};

/** A typed code in canonical form (upper case, no spaces / dashes), or null. */
const normalizeInviteCode = (value) => {
    if (typeof value !== 'string') return null;
    const code = value.toUpperCase().replace(/[\s-]/g, '');
    return new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code) ? code : null;
};

module.exports = {
    STYLES,
    PALETTES,
    DECORATIONS,
    CONTENT_TYPES,
    GENRES,
    SEAT_MODES,
    MAX_DJS,
    DEFAULT_SETTINGS,
    sanitizeSettings,
    sanitizeImageUrl,
    allowsTracks,
    allowsCinema,
    allowsMix,
    allowsRequest,
    allowsSteal,
    newInviteCode,
    normalizeInviteCode
};
