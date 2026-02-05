const redis = require('../redisClient');

const ROOM_TTL = 3600 * 24; // 24 hours

const getRoom = async (roomId) => {
    const data = await redis.get(`room:${roomId}`);
    return data ? JSON.parse(data) : null;
};

const saveRoom = async (roomId, roomData) => {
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

const createRoom = async (roomId, hostId, name, style) => {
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
        queue: [],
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

    // Strict Ownership Check
    if (room.ownerId !== userId) {
        // We could return null or throw. Let's return null to signify failure or handle in controller.
        // Actually, returning a specific object helps.
        return { error: 'Unauthorized' };
    }

    // Delete from Redis
    await redis.del(`room:${roomId}`);
    await redis.srem('active_rooms', roomId);

    return { roomId, deleted: true };
};

const joinRoom = async (roomId, userId) => {
    let room = await getRoom(roomId);
    if (!room) {
        // If room doesn't exist, create it auto? 
        // For Persistent rooms, usually expect creation first.
        // But for backward compatibility/simplicity:
        return await createRoom(roomId, userId, roomId, 'default');
    }
    if (!room.users.includes(userId)) {
        room.users.push(userId);

        // If room was empty, first joiner becomes host?
        // Logic currently sets host on creation.
        // If host left, hostId might be null.
        if (!room.hostId) {
            room.hostId = userId;
            room.djId = userId;
        }

        await saveRoom(roomId, room);
    }
    return room;
};

const leaveRoom = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.users = room.users.filter(id => id !== userId);

    if (room.users.length === 0) {
        // If owner leaves, do we delete? 
        // Plan says: "Only the owner can explicitly DELETE".
        // So we Persist empty room?
        // But if empty, it consumes memory. 
        // Let's keep existing logic: Empty room persists (for now) but clear roles.
        room.hostId = null;
        room.djId = null;

        // Optionally: if no owner is present, maybe start a TTL?
        // sticking to simple: persist.
    } else {
        // 1. Handle Host Reassignment (Admin/Mod role)
        if (room.hostId === userId) {
            // Assign to Owner if present
            if (room.users.includes(room.ownerId)) {
                room.hostId = room.ownerId;
            } else {
                // Otherwise oldest user (first in array usually)
                room.hostId = room.users[0];
            }
        }

        // 2. Handle DJ Reassignment
        if (room.djId === userId) {
            // "If DJ leaves, the role transfers to the owner (if present) or the new Host"
            if (room.users.includes(room.ownerId)) {
                room.djId = room.ownerId;
            } else {
                room.djId = room.hostId; // The (possibly new) host
            }
        }
    }

    await saveRoom(roomId, room);
    return room;
};

const updateRoomState = async (roomId, updates) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    const updatedRoom = { ...room, ...updates, updatedAt: Date.now() };
    await saveRoom(roomId, updatedRoom);
    return updatedRoom;
};

const playVideo = async (roomId, videoId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.currentVideo = {
        videoId,
        startTime: Date.now(),
        paused: false
    };
    room.isPlaying = true;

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

const addToQueue = async (roomId, videoId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.queue.push(videoId);
    await saveRoom(roomId, room);
    return room;
};

const syncRoomState = async (roomId, activeUserIds) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    // 1. Sync Users
    // Ensure we only keep users who are actually connected (passed in activeUserIds)
    // We also likely want to keep the Owner in the list? 
    // Actually no, if Owner is offline, they shouldn't be in the 'users' list (presence), 
    // but they remain 'ownerId' (permissions).
    const uniqueActive = [...new Set(activeUserIds)];
    room.users = uniqueActive;

    // 2. Validate Host
    if (!room.users.includes(room.hostId)) {
        // Host is gone. Reassign.
        if (room.users.includes(room.ownerId)) {
            room.hostId = room.ownerId;
        } else if (room.users.length > 0) {
            room.hostId = room.users[0]; // Oldest/First
        } else {
            room.hostId = null;
        }
    }

    // 3. Validate DJ
    // "Guardrail: DJ must be one of the users currently in the room"
    if (!room.users.includes(room.djId)) {
        // DJ is gone. Reassign.
        // Logic: Transfer to Host (who we just validated)
        if (room.hostId) {
            room.djId = room.hostId;
        } else {
            room.djId = null;
        }
    }

    // 4. Fallback: If room has users but no DJ, assign one (Host)
    if (room.users.length > 0 && !room.djId) {
        room.djId = room.hostId || room.users[0];
    }

    await saveRoom(roomId, room);
    return room;
};

const playNext = async (roomId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    if (room.queue.length > 0) {
        const nextVideoId = room.queue.shift(); // Remove first item
        room.currentVideo = {
            videoId: nextVideoId,
            startTime: Date.now(),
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
    leaveRoom,
    updateRoomState,
    playVideo,
    setDj,
    addToQueue,
    playNext,
    syncRoomState
};
