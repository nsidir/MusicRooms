const crypto = require('crypto');
const redis = require('../redisClient');

/*
 * Room chat: recent history (so late joiners see the conversation and
 * reactions have something to attach to) and emoji reactions.
 *
 * A message: {
 *   id, sender, senderId, timestamp,
 *   text,                 // may be '' for a GIF-only message
 *   gif?: { slug, title, url, width, height, preview },   // KLIPY media (static.klipy.com only)
 *   image?: { url, width, height },   // uploaded to this server (/api/uploads/…)
 *   reactions: { [emoji]: userId[] }   // in the order they were first used
 * }
 * System messages ("X joined") are broadcast but not stored.
 */

const HISTORY_LIMIT = 100;
const HISTORY_TTL = 24 * 3600; // like the room runtime state
const MAX_TEXT = 500;
const MAX_REACTIONS_PER_MESSAGE = 20; // distinct emoji
const GIF_HOST = 'static.klipy.com';

const key = (roomId) => `chat:${roomId}`;

// Per-room serialisation of read-modify-write (see roomService.withRoomLock)
const locks = new Map();
const withLock = (roomId, fn) => {
    const previous = locks.get(roomId) || Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => {});
    locks.set(roomId, tail);
    tail.then(() => {
        if (locks.get(roomId) === tail) locks.delete(roomId);
    });
    return run;
};

const load = async (roomId) => {
    try {
        const data = await redis.get(key(roomId));
        const list = data ? JSON.parse(data) : [];
        return Array.isArray(list) ? list : [];
    } catch (err) {
        console.error('Chat history read failed:', err);
        return [];
    }
};

const save = (roomId, list) =>
    redis.set(key(roomId), JSON.stringify(list.slice(-HISTORY_LIMIT)), 'EX', HISTORY_TTL);

// Exactly one emoji: a flag (two regional indicators), a keycap, or a pictograph
// with optional variation selector / skin tone, joined into a ZWJ sequence
const PICTO = '\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*';
const EMOJI_PATTERN = new RegExp(
    `^(?:\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3|${PICTO}(?:\\u200D${PICTO})*)$`, 'u'
);

/** A single emoji (≤ 32 UTF-16 units), or null. */
const sanitizeEmoji = (value) => {
    if (typeof value !== 'string') return null;
    const emoji = value.trim();
    if (!emoji || emoji.length > 32 || !EMOJI_PATTERN.test(emoji)) return null;
    return emoji;
};

const isKlipyUrl = (value) => {
    if (typeof value !== 'string' || value.length > 500) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === GIF_HOST;
    } catch {
        return false;
    }
};

const dimension = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 4096 ? Math.round(n) : null);

/** A GIF picked from the KLIPY picker. Only KLIPY-hosted media is accepted. */
const sanitizeGif = (input) => {
    if (!input || typeof input !== 'object') return null;
    const { slug, title, url, preview, width, height } = input;
    if (typeof slug !== 'string' || !/^[\w-]{1,200}$/.test(slug)) return null;
    if (!isKlipyUrl(url)) return null;
    const w = dimension(width);
    const h = dimension(height);
    if (!w || !h) return null;
    return {
        slug,
        title: typeof title === 'string' ? title.trim().slice(0, 120) : '',
        url,
        preview: isKlipyUrl(preview) ? preview : url,
        width: w,
        height: h
    };
};

const UPLOAD_PATH_RE = /^\/api\/uploads\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/;

/** An image uploaded to this server (see uploadService). Other hosts are refused. */
const sanitizeImage = (input) => {
    if (!input || typeof input !== 'object' || typeof input.url !== 'string' || !UPLOAD_PATH_RE.test(input.url)) return null;
    const w = dimension(input.width);
    const h = dimension(input.height);
    if (!w || !h) return null;
    return { url: input.url, width: w, height: h };
};

/**
 * Store and return a new message, or null if it's empty / invalid.
 * `input`: { text?, gif?, image? } as sent by the client (a GIF wins over an image).
 */
const addMessage = (roomId, user, input) => withLock(roomId, async () => {
    const text = typeof input?.text === 'string' ? input.text.trim().slice(0, MAX_TEXT) : '';
    const gif = sanitizeGif(input?.gif);
    const image = gif ? null : sanitizeImage(input?.image);
    if (!text && !gif && !image) return null;

    const message = {
        id: crypto.randomUUID(),
        sender: user.username || 'User',
        senderId: user.userId,
        text,
        timestamp: Date.now(),
        reactions: {}
    };
    if (gif) message.gif = gif;
    if (image) message.image = image;

    const list = await load(roomId);
    list.push(message);
    await save(roomId, list);
    return message;
});

/**
 * Toggle `userId`'s `emoji` reaction on a message.
 * Returns { messageId, reactions } or null (unknown message, bad emoji, too many).
 */
const toggleReaction = (roomId, messageId, emojiInput, userId) => withLock(roomId, async () => {
    const emoji = sanitizeEmoji(emojiInput);
    if (!emoji || typeof messageId !== 'string' || !userId) return null;

    const list = await load(roomId);
    const message = list.find(m => m.id === messageId);
    if (!message) return null;

    const reactions = message.reactions || {};
    const users = reactions[emoji] || [];
    if (users.includes(userId)) {
        const rest = users.filter(u => u !== userId);
        if (rest.length) reactions[emoji] = rest;
        else delete reactions[emoji];
    } else {
        if (!reactions[emoji] && Object.keys(reactions).length >= MAX_REACTIONS_PER_MESSAGE) return null;
        reactions[emoji] = [...users, userId];
    }
    message.reactions = reactions;

    await save(roomId, list);
    return { messageId, reactions };
});

const getHistory = (roomId) => load(roomId);

const clearHistory = (roomId) => redis.del(key(roomId));

module.exports = {
    HISTORY_LIMIT,
    addMessage,
    toggleReaction,
    getHistory,
    clearHistory,
    sanitizeEmoji,
    sanitizeGif,
    sanitizeImage
};
