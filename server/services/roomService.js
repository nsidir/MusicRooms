const redis = require('../redisClient');

const ROOM_TTL = 3600 * 24; // 24 hours

/*
 * Video state model:
 *   currentVideo: {
 *     videoId: string,
 *     title: string,
 *     position: number,   // seconds into the video at the moment `startedAt` was stamped
 *     startedAt: number,  // server time (ms) when `position` was measured
 *     paused: boolean
 *   }
 * Expected playhead = paused ? position : position + (serverNow - startedAt) / 1000
 */

const getRoom = async (roomId) => {
    const data = await redis.get(`room:${roomId}`);
    return data ? JSON.parse(data) : null;
};

const saveRoom = async (roomId, roomData) => {
    roomData.updatedAt = Date.now();
    await redis.set(`room:${roomId}`, JSON.stringify(roomData), 'EX', ROOM_TTL);
};

const getAllRooms = async () => {
    const roomIds = await redis.smembers('active_rooms');
    const rooms = [];
    for (const id of roomIds) {
        const r = await getRoom(id);
        if (r) rooms.push(r);
        else redis.srem('active_rooms', id); // Cleanup stale
    }
    return rooms;
};

// Fetch a human-readable title without an API key via YouTube oEmbed.
const fetchVideoTitle = async (videoId) => {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
            { signal: controller.signal }
        );
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        return data.title || null;
    } catch (e) {
        return null;
    }
};

const createRoom = async (roomId, hostId, name, style) => {
    const existing = await getRoom(roomId);
    if (existing) return existing;

    const room = {
        id: roomId,
        roomId: roomId,
        name: name || roomId,
        style: style || 'default',

        // Ownership & Roles
        ownerId: hostId, // Creator is owner
        hostId,          // Current Host (can change)
        djId: hostId,    // Current DJ (can change)

        users: [hostId],
        usernames: {},   // userId -> display name (presence only)
        queue: [],       // [{ videoId, title }]
        currentVideo: null,
        isPlaying: false,
        updatedAt: Date.now()
    };
    await saveRoom(roomId, room);
    await redis.sadd('active_rooms', roomId);
    return room;
};

const deleteRoom = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (room.ownerId !== userId) {
        return { error: 'Unauthorized' };
    }

    await redis.del(`room:${roomId}`);
    await redis.srem('active_rooms', roomId);

    return { roomId, deleted: true };
};

const joinRoom = async (roomId, userId, username) => {
    let room = await getRoom(roomId);
    if (!room) {
        // Deep-link into a non-existent room: create it on the fly
        room = await createRoom(roomId, userId, roomId, 'default');
    }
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
    await saveRoom(roomId, room);
    return room;
};

// Reconcile persisted room with the set of actually-connected users, and
// make sure host/DJ are valid members.
const syncRoomState = async (roomId, activeUsers) => {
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

    await saveRoom(roomId, room);
    return room;
};

const setDj = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.djId = userId;
    await saveRoom(roomId, room);
    return room;
};

// --- Playback ---

const playVideo = async (roomId, videoId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    const title = await fetchVideoTitle(videoId);
    room.currentVideo = {
        videoId,
        title: title || videoId,
        position: 0,
        startedAt: Date.now(),
        paused: false
    };
    room.isPlaying = true;

    await saveRoom(roomId, room);
    return room;
};

const pauseVideo = async (roomId, position) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo) return null;

    room.currentVideo = {
        ...room.currentVideo,
        position: typeof position === 'number' ? position : room.currentVideo.position,
        startedAt: Date.now(),
        paused: true
    };
    room.isPlaying = false;

    await saveRoom(roomId, room);
    return room;
};

const resumeVideo = async (roomId, position) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo) return null;

    room.currentVideo = {
        ...room.currentVideo,
        position: typeof position === 'number' ? position : room.currentVideo.position,
        startedAt: Date.now(),
        paused: false
    };
    room.isPlaying = true;

    await saveRoom(roomId, room);
    return room;
};

const seekVideo = async (roomId, position) => {
    const room = await getRoom(roomId);
    if (!room || !room.currentVideo || typeof position !== 'number') return null;

    room.currentVideo = {
        ...room.currentVideo,
        position: Math.max(0, position),
        startedAt: Date.now()
    };

    await saveRoom(roomId, room);
    return room;
};

// --- Queue ---

const addToQueue = async (roomId, videoId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    const title = await fetchVideoTitle(videoId);
    room.queue.push({ videoId, title: title || videoId });
    await saveRoom(roomId, room);
    return room;
};

const removeFromQueue = async (roomId, index) => {
    const room = await getRoom(roomId);
    if (!room || typeof index !== 'number' || index < 0 || index >= room.queue.length) return null;

    room.queue.splice(index, 1);
    await saveRoom(roomId, room);
    return room;
};

const playNext = async (roomId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (room.queue.length > 0) {
        const next = room.queue.shift();
        // Old rooms may have plain-string queue entries
        const videoId = typeof next === 'string' ? next : next.videoId;
        const title = typeof next === 'string' ? next : next.title;
        room.currentVideo = {
            videoId,
            title: title || videoId,
            position: 0,
            startedAt: Date.now(),
            paused: false
        };
        room.isPlaying = true;
    } else {
        room.currentVideo = null;
        room.isPlaying = false;
    }

    await saveRoom(roomId, room);
    return room;
};

module.exports = {
    getRoom,
    saveRoom,
    getAllRooms,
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
    removeFromQueue,
    playNext
};
