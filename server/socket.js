const {
    handleCreateRoom,
    handleDeleteRoom,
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
    handleSendMessage
} = require('./controllers/roomController');

const { createUser, getUser, updateUserSocket } = require('./services/userService');

const setupSocket = (io) => {
    io.on('connection', async (socket) => {
        // --- AUTHENTICATION ---
        let user = null;
        const authData = socket.handshake.auth;

        // 1. Try to restore session
        if (authData.token && authData.userId) {
            const existingUser = await getUser(authData.userId);
            if (existingUser && existingUser.token === authData.token) {
                user = existingUser;
                console.log(`[Server] Restored session for ${user.username} (${user.userId})`);
            }
        }

        // 2. Create new if needed
        if (!user) {
            const username = authData.username || socket.handshake.query.username;

            // If no username provided at all, generate one
            if (!username) {
                const generatedName = `User-${socket.id.substr(0, 4)}`;
                user = await createUser(generatedName).catch(e => {
                    // Should not happen for auto-generated unless super unlucky collision
                    return createUser(generatedName + '-' + Math.floor(Math.random() * 1000));
                });
            } else {
                try {
                    user = await createUser(username);
                    console.log(`[Server] Created new user ${user.username} (${user.userId})`);
                } catch (e) {
                    console.log(`[Server] Auth Failed: ${e.message}`);
                    socket.emit('auth_error', { message: e.message });
                    socket.disconnect();
                    return;
                }
            }
        }

        // 3. Update Mappings
        await updateUserSocket(user.userId, socket.id);

        // 4. Attach to Socket
        socket.userId = user.userId;
        socket.user = user;

        // 5. Send Credentials to Client
        socket.emit('auth_success', {
            userId: user.userId,
            token: user.token,
            username: user.username
        });

        // 6. Join Personal User Room (for directed messaging to userId)
        socket.join(user.userId);

        // --- Role Restoration Logic (Optional but good) --- 
        // If they disconnected briefly, roomService might still have them? 
        // We will handle this in 'join_room' mostly.

        // --- Registry ---
        socket.on('register_room', (data) => handleCreateRoom(io, socket, data));
        socket.on('delete_room', (data) => handleDeleteRoom(io, socket, data));
        socket.on('request_rooms', () => handleGetRooms(io, socket));

        // --- Room Management ---
        socket.on('join_room', (data) => handleJoinRoom(io, socket, data));
        socket.on('leave_room', (data) => handleLeaveRoom(io, socket, data));

        // Use 'disconnecting' to access socket.rooms before they are left
        socket.on('disconnecting', () => handleDisconnect(io, socket));

        // --- DJ / Host Logic ---
        socket.on('request_dj', (data) => handleRequestDj(io, socket, data));
        socket.on('approve_dj', (data) => handleApproveDj(io, socket, data));
        socket.on('deny_dj', (data) => handleDenyDj(io, socket, data));

        // --- Media / Chat ---
        // Note: These also persist state to Redis
        socket.on('play_video', (data) => handlePlayVideo(io, socket, data));
        socket.on('add_to_queue', (data) => handleAddToQueue(io, socket, data));
        socket.on('video_ended', (data) => handleVideoEnded(io, socket, data));
        socket.on('message', (data) => handleSendMessage(io, socket, data));
    });
};

module.exports = { setupSocket };
