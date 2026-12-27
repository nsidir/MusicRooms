const crypto = require('crypto');
const redis = require('../redisClient');
const roomRepository = require('../repositories/roomRepository');
const historyRepository = require('../repositories/historyRepository');
const {
    DEFAULT_MIX_SETTINGS,
    sanitizeMixSettings,
    sanitizeTransition,
    sanitizeResolvedTransition,
    sanitizeTempoRamp,
    sanitizeMixPlan,
    mixPlanFits,
    nextMixStep,
    sanitizeBpm,
    sanitizeKey,
    clampStartAt,
    MIN_START_LEAD_MS,
    isTransitionActive
} = require('./mixService');
const {
    DEFAULT_SETTINGS,
    sanitizeSettings,
    newInviteCode,
    normalizeInviteCode
} = require('./roomSettings');
const rotation = require('./rotation');
const { applyAct } = require('./roomPlay');
const { parseUri, fetchSpotifySongs } = require('./spotifyService');

const ROOM_TTL = 3600 * 24; // 24 hours in Redis for active room state

/*
 * Video state model:
 *   currentVideo: {
 *     videoId: string,
 *     title: string,
 *     position: number,   // seconds into the video at the moment `startedAt` was stamped
 *     startedAt: number,  // server time (ms) when `position` was measured
 *     paused: boolean,
 *     uid: string,        // queue item id the track came from
 *     deck: 0 | 1,        // which client-side player deck plays it (see mixService)
 *     bpm, key,           // optional DJ metadata carried over from the queue item
 *     analysis,           // optional audio analysis summary (see analysisService)
 *     tempo?              // optional beat-matching tempo ramp { at, length, rate } (see mixService)
 *   }
 * Expected playhead = paused ? position : position + (serverNow - startedAt) / 1000
 * (plus what a tempo ramp adds — see client/systems/sync/tempo.ts)
 * (startedAt may lie slightly in the future when a mix transition is scheduled.)
 *
 * Queue items: { uid, videoId, title, bpm?, key?, analysis?, transition? }
 */

const newUid = () => crypto.randomUUID();

const makeQueueItem = (videoId, title) => ({ uid: newUid(), videoId, title: title || videoId });

const toVideoState = (item, { position = 0, startedAt = Date.now(), deck = 0 } = {}) => ({
    videoId: item.videoId,
    title: item.title || item.videoId,
    position,
    startedAt,
    paused: false,
    uid: item.uid || newUid(),
    deck,
    bpm: item.bpm ?? null,
    key: item.key ?? null,
    analysis: item.analysis ?? null
});

// Bring rooms stored by older versions up to the current shape, and drop
// transitions whose blend has already finished and mixes for another moment.
const normalizeRoom = (room) => {
    room.settings = sanitizeSettings({}, room.settings || DEFAULT_SETTINGS);
    room.lists = room.lists || {};
    room.djSeats = room.djSeats || [];
    room.mixSettings = sanitizeMixSettings(room.mixSettings, DEFAULT_MIX_SETTINGS);
    room.queue = (room.queue || []).map(item =>
        typeof item === 'string' ? makeQueueItem(item, item) : (item.uid ? item : { ...item, uid: newUid() })
    );
    if (room.transition && !isTransitionActive(room.transition)) {
        room.transition = null;
    }
    if (room.mixPlan && !mixPlanFits(room)) room.mixPlan = null;
    return room;
};

/**
 * Cache-aside & recovery:
 * 1. Read Redis for active room runtime state.
 * 2. If Redis miss, fall back to PostgreSQL persistent source of truth and rebuild runtime state.
 */
const getRoom = async (roomId) => {
    if (!roomId) return null;

    try {
        const data = await redis.get(`room:${roomId}`);
        if (data) {
            return normalizeRoom(JSON.parse(data));
        }
    } catch (err) {
        console.error('Redis error reading room, falling back to PostgreSQL:', err);
    }

    // Redis MISS / recovery from PostgreSQL
    const dbRoom = await roomRepository.findRoomById(roomId);
    if (!dbRoom) return null;

    // Reconstruct active runtime state from PostgreSQL persistent metadata
    const room = {
        id: dbRoom.id,
        roomId: dbRoom.id,
        name: dbRoom.name,
        style: dbRoom.style || 'default',
        settings: sanitizeSettings({}, dbRoom.settings || DEFAULT_SETTINGS),
        inviteCode: dbRoom.inviteCode || null,
        ownerId: dbRoom.ownerId,
        hostId: dbRoom.ownerId,
        djId: dbRoom.ownerId,
        djSeats: [],
        lists: {},
        users: [],
        usernames: {},
        queue: [],
        currentVideo: null,
        transition: null,
        mixSettings: { ...DEFAULT_MIX_SETTINGS },
        isPlaying: false,
        updatedAt: dbRoom.updatedAt ? new Date(dbRoom.updatedAt).getTime() : Date.now()
    };

    // Repopulate Redis runtime state
    await saveRoom(roomId, room);
    await redis.sadd('active_rooms', roomId).catch(() => {});

    return room;
};

/*
 * Per-room serialisation. Every mutation is read-modify-write on one Redis
 * key, so two handlers interleaving (e.g. a DJ changing mix settings while
 * someone's add_to_queue waits on YouTube, or a background analysis result
 * landing) would otherwise overwrite each other. Mutations of the same room
 * run one at a time; different rooms don't wait on each other.
 * In-process only: running several server instances would need a Redis lock.
 */
const roomLocks = new Map(); // roomId -> tail of the queue of pending mutations

const withRoomLock = (roomId, fn) => {
    const previous = roomLocks.get(roomId) || Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => {});
    roomLocks.set(roomId, tail);
    tail.then(() => {
        if (roomLocks.get(roomId) === tail) roomLocks.delete(roomId);
    });
    return run;
};

const saveRoom = async (roomId, roomData) => {
    roomData.updatedAt = Date.now();
    await redis.set(`room:${roomId}`, JSON.stringify(roomData), 'EX', ROOM_TTL);
};

/**
 * What the room list needs about a room. The list goes to every connected
 * client on each join / leave, so it carries no queue, chat or analysis.
 */
const summarizeRoom = (room) => {
    const settings = sanitizeSettings({}, room.settings || DEFAULT_SETTINGS);
    return {
        id: room.id ?? room.roomId,
        roomId: room.roomId ?? room.id,
        name: room.name,
        style: room.style || 'default',
        ownerId: room.ownerId ?? null,
        users: room.users || [],
        nowPlaying: room.currentVideo?.title || null,
        content: settings.content,
        genre: settings.genre,
        theme: settings.theme,
        updatedAt: room.updatedAt
    };
};

const isPrivateRoom = (room) => (room.settings?.visibility || 'public') === 'private';

/** Live room state for these ids in one MGET; ids whose state expired are dropped from active_rooms. */
const loadActiveRooms = async () => {
    const ids = await redis.smembers('active_rooms').catch(() => []);
    if (!ids.length) return new Map();

    const values = await redis.mget(ids.map(id => `room:${id}`)).catch(() => []);
    const live = new Map();
    const expired = [];
    ids.forEach((id, i) => {
        if (!values[i]) return expired.push(id);
        try {
            live.set(id, JSON.parse(values[i]));
        } catch {
            expired.push(id);
        }
    });
    if (expired.length) redis.srem('active_rooms', ...expired).catch(() => {});
    return live;
};

/**
 * Get all rooms (summaries): PostgreSQL is the persistent authority, enriched
 * with live state from Redis.
 */
const getAllRooms = async () => {
    const live = await loadActiveRooms();
    let dbRooms;
    try {
        dbRooms = await roomRepository.findAllRooms();
    } catch (err) {
        console.error('Error fetching all rooms:', err);
        // Database briefly unreachable: the live rooms are still worth listing
        return [...live.values()].filter(room => !isPrivateRoom(room)).map(summarizeRoom);
    }

    // Private rooms are joined with their invite code, never listed
    const rooms = new Map([...live]
        .filter(([, room]) => !isPrivateRoom(room))
        .map(([id, room]) => [id, summarizeRoom(room)]));
    const privateIds = new Set([...live].filter(([, room]) => isPrivateRoom(room)).map(([id]) => id));
    // Persistent rooms with nobody in them (idle) are listed too
    for (const dbRoom of dbRooms) {
        if (rooms.has(dbRoom.id) || privateIds.has(dbRoom.id) || dbRoom.isPrivate) continue;
        rooms.set(dbRoom.id, summarizeRoom({
            id: dbRoom.id,
            name: dbRoom.name,
            style: dbRoom.style,
            settings: dbRoom.settings,
            ownerId: dbRoom.ownerId,
            updatedAt: dbRoom.updatedAt ? new Date(dbRoom.updatedAt).getTime() : Date.now()
        }));
    }
    return [...rooms.values()];
};

/**
 * Rooms owned by a user (open = not closed by the owner), enriched with live
 * runtime state from Redis in a single MGET. Rooms with no Redis state are
 * idle: they exist but nobody is listening.
 */
const getRoomsByOwner = async (ownerId, { includePrivate = false } = {}) => {
    const dbRooms = (await roomRepository.findRoomsByOwner(ownerId)).filter(r => includePrivate || !r.isPrivate);
    if (!dbRooms.length) return [];

    const cached = await redis.mget(dbRooms.map(r => `room:${r.id}`)).catch(() => []);

    return dbRooms.map((dbRoom, i) => {
        const live = cached[i] ? JSON.parse(cached[i]) : null;
        return {
            roomId: dbRoom.id,
            name: dbRoom.name,
            style: dbRoom.style || 'default',
            listeners: live?.users?.length || 0,
            nowPlaying: live?.currentVideo?.title || null,
            isPrivate: !!dbRoom.isPrivate,
            createdAt: new Date(dbRoom.createdAt).getTime(),
        };
    });
};

// Fetch YouTube video metadata via oEmbed with Redis caching
const VIDEO_META_TTL = 3600 * 24; // 24 hours

const fetchVideoMeta = async (videoId) => {
    const cacheKey = `videometa:${videoId}`;
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached);

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
            { signal: controller.signal }
        );
        clearTimeout(timer);
        let meta;
        if (res.ok) {
            const data = await res.json();
            meta = { title: data.title || null, embeddable: true };
        } else {
            meta = { title: null, embeddable: res.status !== 401 && res.status !== 403 };
        }
        redis.set(cacheKey, JSON.stringify(meta), 'EX', VIDEO_META_TTL).catch(() => {});
        return meta;
    } catch (e) {
        return { title: null, embeddable: true };
    }
};

const MAX_PLAYLIST_ITEMS = 100;

const fetchPlaylistItems = async (playlistId) => {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(
            `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`,
            {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                signal: controller.signal
            }
        );
        clearTimeout(timer);
        if (!res.ok) return null;

        const html = await res.text();
        const match = html.match(/ytInitialData\s*=\s*(\{.+?\})\s*;\s*<\/script>/s);
        if (!match) return null;
        const data = JSON.parse(match[1]);

        const items = [];
        const seen = new Set();
        const walk = (node) => {
            if (!node || typeof node !== 'object' || items.length >= MAX_PLAYLIST_ITEMS) return;
            if (Array.isArray(node)) {
                node.forEach(walk);
                return;
            }
            const lockup = node.lockupViewModel;
            if (lockup && lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && lockup.contentId) {
                if (!seen.has(lockup.contentId)) {
                    seen.add(lockup.contentId);
                    items.push({
                        videoId: lockup.contentId,
                        title: lockup.metadata?.lockupMetadataViewModel?.title?.content || lockup.contentId
                    });
                }
                return;
            }
            const legacy = node.playlistVideoRenderer;
            if (legacy && legacy.videoId && legacy.isPlayable !== false) {
                if (!seen.has(legacy.videoId)) {
                    seen.add(legacy.videoId);
                    items.push({
                        videoId: legacy.videoId,
                        title: legacy.title?.runs?.[0]?.text || legacy.videoId
                    });
                }
                return;
            }
            Object.values(node).forEach(walk);
        };
        walk(data);
        return items;
    } catch (e) {
        return null;
    }
};

/**
 * Create room: Persistent in PostgreSQL + Runtime state initialized in Redis
 */
/** Store the room row; a private room gets a fresh invite code (retried on the rare collision). */
const persistNewRoom = async (row) => {
    if (row.settings.visibility !== 'private') return roomRepository.createRoom(row);
    for (let attempt = 0; ; attempt++) {
        try {
            return await roomRepository.createRoom({ ...row, inviteCode: newInviteCode() });
        } catch (err) {
            if (attempt >= 4 || err?.code !== '23505') throw err; // 23505: unique violation
        }
    }
};

const createRoomUnlocked = async (roomId, hostId, name, style, settingsInput = null) => {
    const existing = await getRoom(roomId);
    if (existing) return existing;

    const settings = sanitizeSettings(settingsInput || {}, DEFAULT_SETTINGS);

    // 1. Persist room in PostgreSQL
    const dbRoom = await persistNewRoom({
        id: roomId,
        name: name || roomId,
        style: style || 'default',
        isPrivate: settings.visibility === 'private',
        settings,
        ownerId: hostId,
    });

    // 2. Persist room owner membership in PostgreSQL
    if (hostId) {
        await roomRepository.addRoomMember(roomId, hostId, 'owner').catch(() => {});
    }

    // 3. Initialize runtime state in Redis
    const room = {
        id: roomId,
        roomId: roomId,
        name: dbRoom.name || name || roomId,
        style: dbRoom.style || style || 'default',
        settings,
        inviteCode: dbRoom.inviteCode || null,

        // Ownership & Roles
        ownerId: hostId,
        hostId,
        djId: hostId,
        djSeats: settings.personalLists && hostId ? [hostId] : [],
        lists: {},

        users: hostId ? [hostId] : [],
        usernames: {},
        queue: [],
        currentVideo: null,
        transition: null,
        mixSettings: { ...DEFAULT_MIX_SETTINGS },
        isPlaying: false,
        updatedAt: Date.now()
    };

    await saveRoom(roomId, room);
    await redis.sadd('active_rooms', roomId);
    return room;
};

/**
 * Delete room: Deletes durable state from PostgreSQL and runtime state from Redis
 */
const deleteRoomUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (room.ownerId !== userId) {
        return { error: 'Unauthorized' };
    }

    // Delete from PostgreSQL
    await roomRepository.deleteRoom(roomId);

    // Delete from Redis
    await redis.del(`room:${roomId}`);
    await redis.srem('active_rooms', roomId);

    return { roomId, deleted: true };
};

/**
 * Join room: Record persistent membership in PostgreSQL, track active participant in Redis
 */
/**
 * Whether `userId` may enter: public rooms are open; private ones admit the
 * owner, whoever is already inside, and anyone with the current invite code
 * (remembered in `room.allowed` until the code is regenerated).
 */
const admits = (room, userId, code) => {
    if (!isPrivateRoom(room)) return true;
    if (userId === room.ownerId || room.users.includes(userId) || (room.allowed || []).includes(userId)) return true;
    return !!room.inviteCode && normalizeInviteCode(code) === room.inviteCode;
};

const joinRoomUnlocked = async (roomId, userId, username, code = null) => {
    let room = await getRoom(roomId);
    if (!room) {
        room = await createRoomUnlocked(roomId, userId, roomId, 'default');
    }

    if (!admits(room, userId, code)) return { denied: true, room };
    if (isPrivateRoom(room) && userId !== room.ownerId && !(room.allowed || []).includes(userId)) {
        room.allowed = [...(room.allowed || []), userId];
    }

    // Persist room membership in PostgreSQL
    if (userId) {
        await roomRepository.addRoomMember(roomId, userId, 'member').catch(() => {});
    }

    // Update ephemeral Redis state
    if (!room.users.includes(userId)) {
        room.users.push(userId);
    }
    if (username) {
        room.usernames = room.usernames || {};
        room.usernames[userId] = username;
    }
    if (!room.hostId) {
        room.hostId = userId;
    }
    if (!room.djId) {
        room.djId = room.hostId;
    }
    rotation.syncSeats(room);

    await saveRoom(roomId, room);
    return room;
};

// Reconcile connected sockets with Redis runtime room state
const syncRoomStateUnlocked = async (roomId, activeUsers) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    const uniqueActive = [...new Map(activeUsers.map(u => [u.userId, u])).values()];
    room.users = uniqueActive.map(u => u.userId);
    room.usernames = {};
    for (const u of uniqueActive) {
        room.usernames[u.userId] = u.username;
    }

    // Validate Host
    if (!room.users.includes(room.hostId)) {
        if (room.users.includes(room.ownerId)) {
            room.hostId = room.ownerId;
        } else {
            room.hostId = room.users[0] || null;
        }
    }

    // Validate DJ — must be present in the room
    if (!room.users.includes(room.djId)) {
        room.djId = room.hostId || null;
    }
    if (room.users.length > 0 && !room.djId) {
        room.djId = room.hostId || room.users[0];
    }
    rotation.syncSeats(room);

    await saveRoom(roomId, room);
    return room;
};

const setDjUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.djId = userId;
    await saveRoom(roomId, room);
    return room;
};

// --- Playback (High-frequency operations in Redis; durable history in PostgreSQL) ---

/**
 * A mix goes on screen a little before its blend starts, so every client has it
 * in time. Until then the room still hears the outgoing track: put things back,
 * so that whatever the DJ does next applies to that one.
 */
const undoPendingMix = (room) => {
    const { undo, from, startAt } = room.transition || {};
    if (!undo || Date.now() >= startAt) return;
    room.currentVideo = from;
    room.transition = null;
    rotation.undoTrackStart(room, undo.item, undo.before);
};

const playVideoUnlocked = async (roomId, videoId, meta) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (!meta.embeddable) return { error: 'not_embeddable' };

    undoPendingMix(room);
    // A hard switch stays on the current deck (reusing its player)
    room.currentVideo = toVideoState(
        { videoId, title: meta.title || videoId },
        { deck: room.currentVideo?.deck ?? 0 }
    );
    room.transition = null;
    room.isPlaying = true;
    rotation.onTrackStart(room);

    await saveRoom(roomId, room);

    // Asynchronously record watch history in PostgreSQL
    historyRepository.recordWatchHistory({
        roomId,
        userId: room.djId,
        videoId,
        title: meta.title || videoId,
    }).catch(err => console.error('Error logging watch history:', err));

    return { room };
};

// A new timeline (pause / resume / seek) plays at normal speed again
const withoutTempo = ({ tempo, ...video }) => video;

// Pause and seek name the track they mean (`uid`): around a mix the DJ may still
// be looking at the outgoing one. Without it they mean the current track.
const pauseVideoUnlocked = async (roomId, position, uid) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo) return null;
    if (uid && uid === room.transition?.from.uid) undoPendingMix(room);

    room.currentVideo = {
        ...withoutTempo(room.currentVideo),
        position: typeof position === 'number' ? position : room.currentVideo.position,
        startedAt: Date.now(),
        paused: true
    };
    // Pausing mid-mix cuts the outgoing track
    room.transition = null;
    room.isPlaying = false;

    await saveRoom(roomId, room);
    return room;
};

const resumeVideoUnlocked = async (roomId, position) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo) return null;

    room.currentVideo = {
        ...withoutTempo(room.currentVideo),
        position: typeof position === 'number' ? position : room.currentVideo.position,
        startedAt: Date.now(),
        paused: false
    };
    room.isPlaying = true;

    await saveRoom(roomId, room);
    return room;
};

const seekVideoUnlocked = async (roomId, position, uid) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo || typeof position !== 'number') return null;
    if (uid && uid === room.transition?.from.uid) undoPendingMix(room);

    room.currentVideo = {
        ...withoutTempo(room.currentVideo),
        position: Math.max(0, position),
        startedAt: Date.now()
    };
    room.transition = null;

    await saveRoom(roomId, room);
    return room;
};

// --- Queue (in-memory in Redis for active session) ---

const addToQueueUnlocked = async (roomId, videoId, meta) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (!meta.embeddable) return { error: 'not_embeddable' };

    room.queue.push(makeQueueItem(videoId, meta.title));
    await saveRoom(roomId, room);
    return { room };
};

const addPlaylistToQueueUnlocked = async (roomId, items) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    if (!items || items.length === 0) return { room: null, added: 0 };

    room.queue.push(...items.map(i => makeQueueItem(i.videoId, i.title)));
    await saveRoom(roomId, room);
    return { room, added: items.length };
};

const removeFromQueueUnlocked = async (roomId, index) => {
    const room = await getRoom(roomId);
    if (!room || typeof index !== 'number' || index < 0 || index >= room.queue.length) return null;
    // The song on deck belongs to a DJ's own list: it can't be removed from here
    if (room.queue[index].rotation) return null;

    room.queue.splice(index, 1);
    await saveRoom(roomId, room);
    return room;
};

/**
 * Move a queued item (by uid, so a stale index can't move the wrong one) to
 * position `toIndex`, clamped to the queue. Transitions stay with their item.
 */
const moveInQueueUnlocked = async (roomId, uid, toIndex) => {
    const room = await getRoom(roomId);
    if (!room || typeof uid !== 'string' || !Number.isInteger(toIndex)) return null;
    const from = room.queue.findIndex(item => item.uid === uid);
    if (from < 0 || room.queue[from].rotation) return null;
    const to = Math.max(0, Math.min(room.queue.length - 1, toIndex));
    if (to === from) return null;

    const [item] = room.queue.splice(from, 1);
    room.queue.splice(to, 0, item);
    await saveRoom(roomId, room);
    return room;
};

/** Remove every queued item except the song on deck from a DJ's own list; null when nothing changes. */
const clearQueueUnlocked = async (roomId) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    const kept = room.queue.filter(item => item.rotation);
    if (kept.length === room.queue.length) return null;

    room.queue = kept;
    await saveRoom(roomId, room);
    return room;
};

const playNextUnlocked = async (roomId) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    undoPendingMix(room);

    // A queued film needs its torrent resolved first (seconds, outside the
    // lock): clear the screen and hand the item to the caller, which loads it
    // and puts it on screen (controllers/roomController → advance).
    if (room.queue[0]?.kind === 'cinema') {
        const next = room.queue.shift();
        room.currentVideo = null;
        room.transition = null;
        room.isPlaying = false;
        rotation.onTrackStart(room);
        await saveRoom(roomId, room);
        // Non-enumerable: never persisted or broadcast
        Object.defineProperty(room, 'nextCinema', { value: next, enumerable: false });
        return room;
    }

    if (room.queue.length > 0) {
        const next = room.queue.shift();
        room.currentVideo = toVideoState(next, { deck: room.currentVideo?.deck ?? 0 });
        room.isPlaying = true;
        rotation.onTrackStart(room, next);

        // Asynchronously record watch history in PostgreSQL
        historyRepository.recordWatchHistory({
            roomId,
            userId: room.djId,
            videoId: next.videoId,
            title: next.title || next.videoId,
        }).catch(err => console.error('Error logging watch history:', err));
    } else {
        room.currentVideo = null;
        room.isPlaying = false;
        rotation.onIdle(room);
    }
    room.transition = null;

    await saveRoom(roomId, room);
    return room;
};

// --- DJ mix ---

const updateMixSettingsUnlocked = async (roomId, settings) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.mixSettings = sanitizeMixSettings(settings, room.mixSettings);
    room.mixPlan = null; // laid out for the old ones; the DJ's client follows up
    await saveRoom(roomId, room);
    return room;
};

/**
 * Set or clear custom transitions on queue items.
 * `transitions` maps queue item uid -> transition spec (or null to clear).
 */
const setTransitionsUnlocked = async (roomId, transitions) => {
    const room = await getRoom(roomId);
    if (!room || !transitions || typeof transitions !== 'object') return null;

    let changed = 0;
    for (const item of room.queue) {
        if (!Object.prototype.hasOwnProperty.call(transitions, item.uid)) continue;
        const spec = sanitizeTransition(transitions[item.uid]);
        if (spec) {
            item.transition = spec;
        } else {
            delete item.transition;
        }
        if (item === room.queue[0]) room.mixPlan = null; // see updateMixSettings
        changed++;
    }
    if (!changed) return null;

    await saveRoom(roomId, room);
    return room;
};

/** Set BPM / musical key on a queue item or the current track (by uid). */
const setTrackMetaUnlocked = async (roomId, uid, { bpm, key } = {}) => {
    const room = await getRoom(roomId);
    if (!room || typeof uid !== 'string') return null;

    const targets = room.queue.filter(item => item.uid === uid);
    if (room.currentVideo?.uid === uid) targets.push(room.currentVideo);
    if (!targets.length) return null;

    const cleanBpm = sanitizeBpm(bpm);
    const cleanKey = sanitizeKey(key);
    if (cleanBpm === undefined && cleanKey === undefined) return null;

    for (const target of targets) {
        if (cleanBpm !== undefined) target.bpm = cleanBpm;
        if (cleanKey !== undefined) target.key = cleanKey;
    }
    await saveRoom(roomId, room);
    return room;
};

/**
 * Attach an analysis summary to every track in the room with this videoId.
 * Detected BPM / key only fill in values the DJ hasn't tagged by hand.
 * Returns the room if anything changed, else null.
 */
const applyAnalysisUnlocked = async (roomId, videoId, summary) => {
    const room = await getRoom(roomId);
    if (!room || !summary) return null;

    const tracks = [...room.queue, room.currentVideo, room.transition?.from]
        .filter(t => t && t.videoId === videoId);
    if (!tracks.length) return null;

    for (const track of tracks) {
        track.analysis = summary;
        if (track.bpm == null && summary.bpm) track.bpm = summary.bpm;
        if (track.key == null && summary.key) track.key = summary.key;
    }
    await saveRoom(roomId, room);
    return room;
};

/** Video ids worth analysing now: the current track and the next few in the queue. */
const pendingAnalysis = (room, lookahead = 3) => {
    if (!room) return [];
    const tracks = [room.currentVideo, ...room.queue.slice(0, lookahead)];
    return [...new Set(tracks.filter(t => t && !t.analysis && t.kind !== 'cinema').map(t => t.videoId))];
};

// --- Cinema mode ---

/**
 * Put a torrent stream on screen for the whole room. It becomes the current
 * "video" with the usual timeline fields (position / startedAt / paused), so
 * pause, resume, seek and the clients' drift correction work unchanged; it
 * starts paused so everyone's player can buffer before the DJ hits play.
 * `cinema` carries what players need (see controllers/cinemaController).
 * The music queue is left alone.
 */
/**
 * Put a loaded film on screen. `expectedUid` is the uid of what was on screen
 * (or null) when the load started; if that changed meanwhile, the room is left
 * alone and returned with a non-enumerable `superseded` flag.
 */
const playCinemaUnlocked = async (roomId, { expectedUid = null, title, cinema }) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    if ((room.currentVideo?.uid ?? null) !== expectedUid) {
        Object.defineProperty(room, 'superseded', { value: true, enumerable: false });
        return room;
    }

    room.currentVideo = {
        kind: 'cinema',
        videoId: `cinema-${cinema.infoHash}-${cinema.fileIdx}`,
        title,
        position: 0,
        startedAt: Date.now(),
        paused: true,
        uid: newUid(),
        deck: 0,
        cinema
    };
    room.transition = null;
    room.isPlaying = false;

    await saveRoom(roomId, room);
    return room;
};

/**
 * Queue a film / episode. `request` is a sanitised cinema_play request
 * (see controllers/roomController); the torrent is only resolved when the
 * item comes up, so queueing is instant.
 */
const addCinemaToQueueUnlocked = async (roomId, request) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.queue.push({
        uid: newUid(),
        kind: 'cinema',
        videoId: `cinema-${request.stream.infoHash}`,
        title: request.title,
        poster: request.poster,
        quality: request.stream.quality,
        request
    });
    await saveRoom(roomId, room);
    return room;
};

/** Remove a queue item by uid and return it (null if it's gone). */
const takeFromQueueUnlocked = async (roomId, uid) => {
    const room = await getRoom(roomId);
    const index = room ? room.queue.findIndex(item => item.uid === uid) : -1;
    if (index < 0) return null;

    const [item] = room.queue.splice(index, 1);
    await saveRoom(roomId, room);
    return { room, item };
};

/** Leave cinema mode: clears the screen if a torrent stream is on it. */
const stopCinemaUnlocked = async (roomId) => {
    const room = await getRoom(roomId);
    if (!room || room.currentVideo?.kind !== 'cinema') return null;

    room.currentVideo = null;
    room.transition = null;
    room.isPlaying = false;

    await saveRoom(roomId, room);
    return room;
};

/**
 * Start a DJ-style transition into the next queued track.
 *
 * The outgoing track keeps its timeline (it is copied to `transition.from`)
 * and the incoming track goes onto the *other* deck, scheduled to start at
 * `startAt` (server ms). Clients ramp both decks' volume between `startAt`
 * and `endsAt` using the shared clock.
 */
const startTransitionUnlocked = async (roomId, { fromVideoId, startAt, transition }) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo || room.currentVideo.paused) return null;
    if (room.currentVideo.videoId !== fromVideoId) return null;
    if (room.transition || room.queue.length === 0) return null;
    if (room.currentVideo.kind === 'cinema' || room.queue[0].kind === 'cinema') return null;

    const spec = sanitizeResolvedTransition(transition);
    if (!spec) return null;

    await beginTransition(room, spec, clampStartAt(startAt));
    return room;
};

/** Put the next queued track on the other deck, blending in from `begin` (server ms), and save the room. */
const beginTransition = async (room, spec, begin) => {
    const { roomId } = room;
    const from = { ...room.currentVideo };
    const next = room.queue.shift();
    const undo = { item: next, before: rotation.beforeTrackStart(room) };

    // A negative introSkip: the track starts from its beginning, that much into the blend
    room.currentVideo = toVideoState(next, {
        position: Math.max(0, spec.introSkip),
        startedAt: begin + Math.round(Math.max(0, -spec.introSkip) * 1000),
        deck: from.deck === 1 ? 0 : 1
    });
    room.transition = {
        from,
        toUid: room.currentVideo.uid,
        startAt: begin,
        endsAt: begin + Math.round(spec.length * 1000),
        spec,
        undo
    };
    room.mixPlan = null;
    room.isPlaying = true;
    rotation.onTrackStart(room, next);

    await saveRoom(roomId, room);

    historyRepository.recordWatchHistory({
        roomId,
        userId: room.djId,
        videoId: next.videoId,
        title: next.title || next.videoId,
    }).catch(err => console.error('Error logging watch history:', err));
};

/** Arm the mix into the next track, or cancel it with null (see mixService: mixPlan). */
const planMixUnlocked = async (roomId, input) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    const plan = sanitizeMixPlan(input);
    if (input && (!plan || !mixPlanFits(room, plan))) return null;
    // Laid out before the track began to ramp: the client sends another one once it knows
    if (plan?.tempo && room.currentVideo.tempo) return null;
    if (!plan && !room.mixPlan) return null;

    room.mixPlan = plan;
    await saveRoom(roomId, room);
    return room;
};

/**
 * Take the armed mix `planId` one step further: apply its tempo ramp, or start
 * it. Returns { room, started }, or null if it no longer applies. A step that
 * is overdue (the server was down) drops the plan, so the DJ's client makes a
 * new one for the time that is left.
 */
const advanceMixUnlocked = async (roomId, planId) => {
    const room = await getRoom(roomId);
    const due = room && nextMixStep(room);
    if (due?.id !== planId || room.transition) return null;

    const { tempo, startAt, transition } = room.mixPlan;
    const ramping = due.step === 'tempo';
    if ((ramping ? tempo.at : startAt) < Date.now() + MIN_START_LEAD_MS) {
        room.mixPlan = null;
    } else if (ramping) {
        room.currentVideo.tempo = tempo;
    } else {
        await beginTransition(room, transition, startAt);
        return { room, started: true };
    }
    await saveRoom(roomId, room);
    return { room, started: false };
};

/**
 * Ramp the current track's tempo ahead of a beat-matched mix ({ uid, at, length, rate }).
 * Only on a playing track with no ramp yet and no blend running, and never
 * before the track's own start, so the timeline stays continuous.
 */
const setTempoUnlocked = async (roomId, { uid, ...request }) => {
    const room = await getRoom(roomId);
    const cur = room?.currentVideo;
    if (!cur || cur.paused || !uid || cur.uid !== uid) return null;
    if (cur.tempo || room.transition) return null;

    const tempo = sanitizeTempoRamp(request);
    if (!tempo) return null;
    tempo.at = Math.max(tempo.at, cur.startedAt);
    room.currentVideo = { ...cur, tempo };

    await saveRoom(roomId, room);
    return room;
};

// --- Room options (owner) ---

/** Persist a new invite code, retrying on the rare collision with another room's. */
const persistInviteCode = async (roomId, data) => {
    for (let attempt = 0; ; attempt++) {
        const inviteCode = newInviteCode();
        try {
            await roomRepository.updateRoom(roomId, { ...data, inviteCode });
            return inviteCode;
        } catch (err) {
            if (attempt >= 4 || err?.code !== '23505') throw err;
        }
    }
};

/**
 * Owner: change the room's name and / or options ({ name?, settings? }).
 * Returns { room, decorOnly } or { error }; decorOnly: nothing but the den's
 * decorations was sent.
 */
const updateSettingsUnlocked = async (roomId, userId, { name, settings } = {}) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    if (room.ownerId !== userId) return { error: 'Only the room owner can change its options' };

    const before = room.settings;
    room.settings = sanitizeSettings(settings, before);
    const decorOnly = name === undefined
        && Object.keys(settings || {}).join() === 'theme' && Object.keys(settings.theme || {}).join() === 'decor';
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : '';
    if (cleanName) room.name = cleanName;

    // Personal lists switched on: the DJ in control takes the first seat
    if (room.settings.personalLists && !before.personalLists) {
        room.djSeats = room.djId ? [room.djId] : [];
        room.turnDj = null;
    }
    rotation.syncSeats(room);

    const data = { name: room.name, settings: room.settings, isPrivate: room.settings.visibility === 'private' };
    if (data.isPrivate && !room.inviteCode) {
        room.inviteCode = await persistInviteCode(roomId, data);
    } else {
        await roomRepository.updateRoom(roomId, data);
    }

    await saveRoom(roomId, room);
    return { room, decorOnly };
};

/** Someone in the room did something in its world (see roomPlay.js) that the room keeps. Returns the room, or null. */
const playInRoomUnlocked = async (roomId, act) => {
    const room = await getRoom(roomId);
    if (!room || !applyAct(room, act)) return null;
    await saveRoom(roomId, room);
    return room;
};

/** Owner: replace the invite code; people let in with the old one must use the new one next time. */
const regenerateInviteCodeUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    if (room.ownerId !== userId) return { error: 'Only the room owner can change the invite code' };
    if (!isPrivateRoom(room)) return { error: 'Only private rooms have an invite code' };

    room.inviteCode = await persistInviteCode(roomId, {});
    room.allowed = [];
    await saveRoom(roomId, room);
    return { room };
};

/** The private room an invite code opens: { roomId, name }, or null. */
const findRoomByCode = async (input) => {
    const code = normalizeInviteCode(input);
    if (!code) return null;
    const dbRoom = await roomRepository.findRoomByInviteCode(code);
    if (!dbRoom || !dbRoom.isPrivate) return null;
    return { roomId: dbRoom.id, name: dbRoom.name, code };
};

// --- Personal lists and DJ seats (see rotation.js) ---

const inListsRoom = (room, userId) => !!room && room.settings.personalLists && room.users.includes(userId);

/** Append songs ({ videoId, title }) to `userId`'s list in the room. Returns { room, added } or null. */
const listAddUnlocked = async (roomId, userId, songs) => {
    const room = await getRoom(roomId);
    if (!inListsRoom(room, userId) || !songs?.length) return null;
    const added = rotation.addToList(room, userId, songs);
    if (!added) return { room: null, added: 0 };
    await saveRoom(roomId, room);
    return { room, added };
};

const listEdit = (edit) => async (roomId, userId, ...args) => {
    const room = await getRoom(roomId);
    if (!inListsRoom(room, userId) || !edit(room, userId, ...args)) return null;
    await saveRoom(roomId, room);
    return room;
};

const listRemoveUnlocked = listEdit(rotation.removeFromList);
const listMoveUnlocked = listEdit(rotation.moveInList);
const listClearUnlocked = listEdit(rotation.clearList);

/** `userId`'s own list in the room ([] if none). */
const getMyList = async (roomId, userId) => {
    const room = await getRoom(roomId);
    return room ? rotation.listOf(room, userId) : [];
};

/**
 * Take a free DJ seat if there is one (personal lists: up to djCount seats;
 * otherwise only when nobody is DJ). Returns { room, granted }.
 */
const takeSeatUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room || !room.users.includes(userId)) return null;
    let granted;
    if (room.settings.personalLists) {
        granted = rotation.takeFreeSeat(room, userId);
    } else {
        granted = !room.djId || room.djId === userId;
        if (granted) room.djId = userId;
    }
    if (granted) await saveRoom(roomId, room);
    return { room, granted };
};

/** Approved request: `fromId` gives their seat to `toId`. */
const handOverSeatUnlocked = async (roomId, fromId, toId) => {
    const room = await getRoom(roomId);
    if (!room || !room.users.includes(toId)) return null;
    if (room.settings.personalLists) {
        if (!rotation.handOverSeat(room, fromId, toId)) return null;
    } else {
        if (room.djId && room.djId !== fromId) return null;
        room.djId = toId;
    }
    await saveRoom(roomId, room);
    return room;
};

const leaveSeatUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room || !room.settings.personalLists || !rotation.leaveSeat(room, userId)) return null;
    await saveRoom(roomId, room);
    return room;
};

/** A steal attempt on the current song. Returns { room, ok, first?, reason? }. */
const stealBidUnlocked = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    const result = rotation.placeStealBid(room, userId);
    if (result.ok) await saveRoom(roomId, room);
    return { room, ...result };
};

/** Close the steal round for song `uid`. Returns { room, winner, victim, bidders } or null. */
const resolveStealUnlocked = async (roomId, uid) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    const result = rotation.resolveSteal(room, uid);
    await saveRoom(roomId, room);
    return result ? { room, ...result } : null;
};

/** The room as players may see it: no one's personal list, no admission list. */
const publicRoomState = (room) => {
    if (!room) return room;
    const { lists, allowed, mixPlan, ...rest } = room;
    if (rest.transition) {
        const { undo, ...transition } = rest.transition;
        rest.transition = transition;
    }
    // Clients need to know that a mix is armed and when; the transition itself follows as it starts
    rest.mixPlan = null;
    if (mixPlanFits(room)) {
        const { id, fromUid, toUid, startedAt, startAt, tempo, now } = mixPlan;
        rest.mixPlan = { id, fromUid, toUid, startedAt, startAt, tempoAt: tempo?.at ?? null, now };
    }
    return rest;
};

// --- Locked entry points (see withRoomLock) ---
// Network lookups (YouTube titles / playlists) run before taking the lock so a
// slow response never holds up other changes to the room.

const locked = (impl) => (roomId, ...args) => withRoomLock(roomId, () => impl(roomId, ...args));

const createRoom = locked(createRoomUnlocked);
const deleteRoom = locked(deleteRoomUnlocked);
const joinRoom = locked(joinRoomUnlocked);
const syncRoomState = locked(syncRoomStateUnlocked);
const setDj = locked(setDjUnlocked);
const pauseVideo = locked(pauseVideoUnlocked);
const resumeVideo = locked(resumeVideoUnlocked);
const seekVideo = locked(seekVideoUnlocked);
const removeFromQueue = locked(removeFromQueueUnlocked);
const moveInQueue = locked(moveInQueueUnlocked);
const clearQueue = locked(clearQueueUnlocked);
const playNext = locked(playNextUnlocked);
const updateMixSettings = locked(updateMixSettingsUnlocked);
const setTransitions = locked(setTransitionsUnlocked);
const setTrackMeta = locked(setTrackMetaUnlocked);
const applyAnalysis = locked(applyAnalysisUnlocked);
const startTransition = locked(startTransitionUnlocked);
const setTempo = locked(setTempoUnlocked);
const planMix = locked(planMixUnlocked);
const advanceMix = locked(advanceMixUnlocked);
const playCinema = locked(playCinemaUnlocked);
const stopCinema = locked(stopCinemaUnlocked);
const addCinemaToQueue = locked(addCinemaToQueueUnlocked);
const takeFromQueue = locked(takeFromQueueUnlocked);
const updateSettings = locked(updateSettingsUnlocked);
const playInRoom = locked(playInRoomUnlocked);
const regenerateInviteCode = locked(regenerateInviteCodeUnlocked);
const listRemove = locked(listRemoveUnlocked);
const listMove = locked(listMoveUnlocked);
const listClear = locked(listClearUnlocked);
const takeSeat = locked(takeSeatUnlocked);
const handOverSeat = locked(handOverSeatUnlocked);
const leaveSeat = locked(leaveSeatUnlocked);
const stealBid = locked(stealBidUnlocked);
const resolveSteal = locked(resolveStealUnlocked);

/** Add one song to `userId`'s list (YouTube lookup first, outside the lock). */
const listAdd = async (roomId, userId, videoId) => {
    const meta = await fetchVideoMeta(videoId);
    if (!meta.embeddable) return { error: 'not_embeddable' };
    return withRoomLock(roomId, () => listAddUnlocked(roomId, userId, [{ videoId, title: meta.title || videoId }]));
};

/** Add many songs (a YouTube playlist or a saved list) to `userId`'s list. */
const listAddMany = (roomId, userId, songs) => withRoomLock(roomId, () => listAddUnlocked(roomId, userId, songs));

const playVideo = async (roomId, videoId) => {
    const meta = await fetchVideoMeta(videoId);
    return withRoomLock(roomId, () => playVideoUnlocked(roomId, videoId, meta));
};

const addToQueue = async (roomId, videoId) => {
    const meta = await fetchVideoMeta(videoId);
    return withRoomLock(roomId, () => addToQueueUnlocked(roomId, videoId, meta));
};

const addPlaylistToQueue = (roomId, songs) => withRoomLock(roomId, () => addPlaylistToQueueUnlocked(roomId, songs));

/**
 * A playlist's songs, { songs: [{ videoId, title }], missing }, or null when it
 * can't be read. Takes a YouTube playlist ID or a Spotify URI; `missing` counts
 * the Spotify songs without a match, and `onFound` hears how many are looked up.
 */
const fetchPlaylist = async (playlistId, onFound) => {
    if (parseUri(playlistId)) {
        return fetchSpotifySongs(playlistId, { canPlay: async (id) => (await fetchVideoMeta(id)).embeddable, onFound });
    }
    const songs = await fetchPlaylistItems(playlistId);
    return songs && { songs, missing: 0 };
};

module.exports = {
    getRoom,
    saveRoom,
    fetchVideoMeta,
    getAllRooms,
    getRoomsByOwner,
    createRoom,
    deleteRoom,
    joinRoom,
    syncRoomState,
    setDj,
    playVideo,
    pauseVideo,
    resumeVideo,
    seekVideo,
    addToQueue,
    addPlaylistToQueue,
    removeFromQueue,
    moveInQueue,
    clearQueue,
    playNext,
    updateMixSettings,
    setTransitions,
    setTrackMeta,
    startTransition,
    setTempo,
    planMix,
    advanceMix,
    applyAnalysis,
    pendingAnalysis,
    playCinema,
    stopCinema,
    addCinemaToQueue,
    takeFromQueue,
    fetchPlaylist,
    findRoomByCode,
    publicRoomState,
    updateSettings,
    playInRoom,
    regenerateInviteCode,
    listAdd,
    listAddMany,
    listRemove,
    listMove,
    listClear,
    getMyList,
    takeSeat,
    handOverSeat,
    leaveSeat,
    stealBid,
    resolveSteal
};
