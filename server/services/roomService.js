const redis = require('../redisClient');

const ROOM_TTL = 3600 * 24; // 24 hours

const getRoom = async (roomId) => {
    const data = await redis.get(`room:${roomId}`);
    return data ? JSON.parse(data) : null;
};

const saveRoom = async (roomId, roomData) => {
    await redis.set(`room:${roomId}`, JSON.stringify(roomData), 'EX', ROOM_TTL);
};

const createRoom = async (roomId, hostId) => {
    const room = {
        id: roomId,
        hostId,
        djId: hostId, // The creator starts as DJ
        users: [hostId],
        queue: [],
        currentVideo: null, // { videoId, startTime, duration }
        isPlaying: false,
        updatedAt: Date.now()
    };
    await saveRoom(roomId, room);
    return room;
};

const joinRoom = async (roomId, userId) => {
    let room = await getRoom(roomId);
    if (!room) {
        // If room doesn't exist, create it
        return await createRoom(roomId, userId);
    }
    if (!room.users.includes(userId)) {
        room.users.push(userId);
        await saveRoom(roomId, room);
    }
    return room;
};

const leaveRoom = async (roomId, userId) => {
    const room = await getRoom(roomId);
    if (!room) return null;

    room.users = room.users.filter(id => id !== userId);

    // Check if room is empty
    if (room.users.length === 0) {
        await redis.del(`room:${roomId}`);
        return null;
    }

    // Handle DJ leaving: assign to next user
    if (room.djId === userId) {
        room.djId = room.users[0];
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
    // Optional: Reset play state if DJ changes? 
    // Ideally, current song keeps playing but new DJ controls next one.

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
        // Queue empty, stop playing or keep last state?
        // Let's stop for now.
        room.currentVideo = null;
        room.isPlaying = false;
    }

    await saveRoom(roomId, room);
    return room;
};

module.exports = {
    getRoom,
    saveRoom,
    createRoom,
    joinRoom,
    leaveRoom,
    updateRoomState,
    playVideo,
    setDj,
    addToQueue,
    playNext
};
