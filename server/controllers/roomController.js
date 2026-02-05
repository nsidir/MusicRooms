const { joinRoom, leaveRoom, createRoom, getAllRooms, setDj } = require('../services/roomService');

// Helper to enforce valid state based on real connections
const sanitizeRoom = async (io, roomId) => {
    const { syncRoomState } = require('../services/roomService');

    // Get real active sockets in this room
    const sockets = await io.in(roomId).fetchSockets();
    const activeUserIds = sockets.map(s => s.userId).filter(id => !!id);

    // Sync Redis state to match Reality
    return await syncRoomState(roomId, activeUserIds);
};

const handleCreateRoom = async (io, socket, { roomId, name, style }) => {
    // Create explicitly
    const room = await createRoom(roomId, socket.userId, name, style);
    console.log(`[Controller] Created room: ${roomId} (Host: ${socket.userId})`);

    // Auto-join
    socket.join(roomId);

    // Broadcast list update
    const rooms = await getAllRooms();
    io.emit('room_list_update', rooms);

    // Sanitize immediately to establish correct Host/DJ state
    await sanitizeRoom(io, roomId);
};

const handleGetRooms = async (io, socket) => {
    const rooms = await getAllRooms();
    socket.emit('room_list_update', rooms);
};

const handleJoinRoom = async (io, socket, { roomId, username }) => {
    socket.join(roomId);

    // Join via service (handles host auto-assignment if empty)
    // const room = await joinRoom(roomId, socket.userId); 
    // ^ We prefer to use sanitizeRoom immediately to ensure "Join" cleans up any ghosts

    // 1. First ensure user is in the list (joinRoom logic)
    await joinRoom(roomId, socket.userId);

    // 2. Then Sanitize (Prune ghosts, validate Roles)
    const room = await sanitizeRoom(io, roomId);

    console.log(`User ${username} (${socket.userId}) joined room ${roomId}`);

    // Notify room
    io.to(roomId).emit('message', { system: true, text: `${username} joined the room` });

    // Send state
    io.to(roomId).emit('room_state', room);

    // Notify User of Role
    const isHost = (room.hostId === socket.userId);
    // Notify all user tabs
    io.to(socket.userId).emit('role_update', { isHost });
};

const handleLeaveRoom = async (io, socket, { roomId }) => {
    socket.leave(roomId);

    // Explicit leave removes user from room persistence
    const room = await leaveRoom(roomId, socket.userId);

    if (room) {
        io.to(roomId).emit('message', { system: true, text: `A user left.` });
        io.to(roomId).emit('room_state', room);
    }

    // Broadcast Registry Update (user count changed? or just if room removed?)
    // If we track user count in list, we should broadcast.
    // For now, minimal broadcast.
};

const handleDisconnect = async (io, socket) => {
    const { leaveRoom } = require('../services/roomService');

    // Iterate all rooms this socket is in
    for (const roomId of socket.rooms) {
        // Skip default room (socket.id) and user personal room (userId)
        // We can assume rooms named "room-..." or just try leaving all that are not the socket id
        if (roomId === socket.id || roomId === socket.userId) continue;

        console.log(`[Controller] User ${socket.userId} disconnecting from ${roomId}`);

        const room = await leaveRoom(roomId, socket.userId);

        if (room) {
            io.to(roomId).emit('message', { system: true, text: `A user left.` });
            io.to(roomId).emit('room_state', room);

            // If host changed
            io.to(roomId).emit('new_host_assigned', { hostId: room.hostId });

            // Notify new host
            if (room.hostId) {
                io.to(room.hostId).emit('role_update', { isHost: true });
            }
        }
    }
};

const handleDeleteRoom = async (io, socket, { roomId }) => {
    const { deleteRoom } = require('../services/roomService');
    const result = await deleteRoom(roomId, socket.userId);

    if (result && result.deleted) {
        console.log(`[Controller] Room ${roomId} deleted by ${socket.userId}`);

        // Notify everyone inside
        io.to(roomId).emit('message', { system: true, text: 'This room has been closed by the owner.' });
        io.to(roomId).emit('room_closed'); // Client should perform navigation

        // Force everyone to leave (clean up sockets)
        const sockets = await io.in(roomId).fetchSockets();
        sockets.forEach(s => s.leave(roomId));

        // Broadcast list update
        const { getAllRooms } = require('../services/roomService');
        const rooms = await getAllRooms();
        io.emit('room_list_update', rooms);
    } else {
        socket.emit('error', { message: 'Failed to delete room. You may not be the owner.' });
    }
};

// --- DJ Request Flow ---

const handleRequestDj = async (io, socket, { roomId }) => {
    console.log(`[Controller] DJ Request from ${socket.userId} for room ${roomId}`);
    // 1. Get Room (Sanitized)
    // We sanitize here to ensure 'djId' is valid before we try to message them
    const room = await sanitizeRoom(io, roomId);

    if (!room) {
        console.log(`[Controller] Room ${roomId} not found during DJ request`);
        return;
    }

    console.log(`[Controller] Current DJ for room ${roomId}: ${room.djId}`);

    if (room.djId) {
        // Seat taken. Ask current DJ.
        if (room.djId === socket.userId) {
            console.log('[Controller] Request ignored: User is already DJ');
            return;
        }

        // Send to DJ's personal room (userId)
        console.log(`[Controller] Forwarding request to DJ (${room.djId})`);
        io.to(room.djId).emit('dj_request', { requesterId: socket.userId });
    } else {
        // Seat empty. Auto-approve.
        console.log('[Controller] Seat empty. Auto-approving new DJ.');
        const newRoom = await setDj(roomId, socket.userId);

        io.to(roomId).emit('room_state', newRoom);
        io.to(roomId).emit('message', { system: true, text: `User took over as DJ.` });

        // Grant DJ controls (via state update)
        // io.to(socket.userId).emit('role_update', { isHost: true }); // Removed
    }
};

const handleApproveDj = async (io, socket, { roomId, targetSocketId }) => {
    const { getRoom, setDj } = require('../services/roomService');
    const room = await getRoom(roomId);
    if (!room) return;

    // Only the current DJ can approve (if seat is taken)
    if (room.djId && room.djId !== socket.userId) return;

    // Set DJ (targetSocketId is actually targetUserId now)
    const targetUserId = targetSocketId;
    const newRoom = await setDj(roomId, targetUserId);

    io.to(roomId).emit('room_state', newRoom);
    io.to(roomId).emit('message', { system: true, text: `DJ passed to new user!` });
};

const handleDenyDj = async (io, socket, { roomId, targetSocketId }) => {
    const { getRoom } = require('../services/roomService');
    const room = await getRoom(roomId);
    if (!room) return;

    // Verify Is DJ
    if (room.djId && room.djId !== socket.userId) return;

    // Send to targetUserId
    io.to(targetSocketId).emit('dj_denied');
};

// --- Existing Media Handlers (Wrapper) ---
const handlePlayVideo = async (io, socket, data) => {
    const { playVideo } = require('../services/roomService');
    const room = await playVideo(data.roomId, data.videoId);
    if (room) {
        io.to(data.roomId).emit('room_state', room);
        io.to(data.roomId).emit('message', { system: true, text: `DJ changed track.` });
    }
};



// Add remaining handlers to avoid breaking
const { addToQueue, playNext } = require('../services/roomService');

const handleAddToQueue = async (io, socket, { roomId, videoId }) => {
    const room = await addToQueue(roomId, videoId);
    if (room) io.to(roomId).emit('room_state', room);
};

const handleVideoEnded = async (io, socket, { roomId }) => {
    const room = await playNext(roomId);
    if (room) io.to(roomId).emit('room_state', room);
};

const handleSendMessage = (io, socket, { roomId, text }) => {
    const username = socket.handshake.auth.username || 'User';
    io.to(roomId).emit('message', { sender: username, text });
};

module.exports = {
    handleCreateRoom,
    handleGetRooms,
    handleJoinRoom,
    handleLeaveRoom,
    handleDisconnect,
    handleRequestDj,
    handleApproveDj,
    handleDenyDj,
    handlePlayVideo,
    handleAddToQueue,
    handleVideoEnded,
    handleSendMessage,
    handleDeleteRoom
};
