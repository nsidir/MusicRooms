const {
    handleCreateRoom,
    handleGetRooms,
    handleDeleteRoom,
    handleJoinRoom,
    handleLeaveRoom,
    handleDisconnect,
    handleRequestDj,
    handleApproveDj,
    handleDenyDj,
    handlePlayVideo,
    handlePauseVideo,
    handleResumeVideo,
    handleSeekVideo,
    handleVideoEnded,
    handlePlayNext,
    handleVideoError,
    handleAddToQueue,
    handleAddPlaylistToQueue,
    handleRemoveFromQueue,
    handleMoveInQueue,
    handleClearQueue,
    handleUpdateMixSettings,
    handleSetTransitions,
    handleSetTrackMeta,
    handleStartTransition,
    handleSetTempo,
    handleSendMessage,
    handleReact,
    handleCinemaPlay,
    handleCinemaQueue,
    handleCinemaStop,
    handleLeaveDjSeat,
    handleStealDj,
    handleUpdateRoomSettings,
    handleRegenerateInviteCode,
    handleListAdd,
    handleListAddPlaylist,
    handleListImport,
    handleListRemove,
    handleListMove,
    handleListClear,
    handleListGet
} = require('./controllers/roomController');

const { createGuest, getUser, updateUserSocket } = require('./services/userService');

// Resolve the connecting user: restore a session or create a guest.
const authenticate = async (socket) => {
    let user = null;
    const authData = socket.handshake.auth || {};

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
        const username = authData.username || socket.handshake.query.username
            || `User-${socket.id.substring(0, 4)}`;

        user = await createGuest(username).catch(() => null);

        // Guest name collision: suffix a number instead of rejecting the connection
        for (let i = 0; i < 5 && !user; i++) {
            const candidate = `${username}${Math.floor(100 + Math.random() * 900)}`;
            user = await createGuest(candidate).catch(() => null);
        }

        if (!user) return null;
        console.log(`[Server] Created new user ${user.username} (${user.userId})`);
    }

    // 3. Update Mappings
    await updateUserSocket(user.userId, socket.id);
    return user;
};

const setupSocket = (io) => {
    // --- AUTHENTICATION ---
    // Done in middleware, not in an async 'connection' handler: Socket.IO only
    // processes client packets after middleware finishes, so events a client
    // emits right on connect (the room page's join_room) reach the handlers
    // below. Registering them after awaiting the DB dropped those events
    // whenever auth was slow.
    io.use(async (socket, next) => {
        try {
            const user = await authenticate(socket);
            if (!user) return next(new Error('Could not create a user session'));
            // 4. Attach to Socket
            socket.userId = user.userId;
            socket.user = user;
            next();
        } catch (e) {
            console.error('[Server] Socket auth failed:', e);
            next(new Error('Could not create a user session'));
        }
    });

    io.on('connection', (socket) => {
        const { user } = socket;

        // 5. Send Credentials to Client
        socket.emit('auth_success', {
            userId: user.userId,
            token: user.token,
            username: user.username,
            isGuest: !!user.isGuest
        });

        // 6. Join Personal User Room (for directed messaging to userId)
        socket.join(user.userId);

        // --- Time Sync (client clock calibration) ---
        socket.on('sync_time', (_data, callback) => {
            if (typeof callback === 'function') {
                callback({ serverTime: Date.now() });
            }
        });

        // --- Registry ---
        socket.on('register_room', (data) => handleCreateRoom(io, socket, data));
        socket.on('delete_room', (data) => handleDeleteRoom(io, socket, data));
        socket.on('request_rooms', () => handleGetRooms(io, socket));

        // --- Room Management ---
        socket.on('join_room', (data) => handleJoinRoom(io, socket, data));
        socket.on('leave_room', (data) => handleLeaveRoom(io, socket, data));

        // 'disconnecting' fires while socket.rooms is still populated
        socket.on('disconnecting', () => handleDisconnect(io, socket));

        // --- DJ / Host Logic ---
        socket.on('request_dj', (data) => handleRequestDj(io, socket, data));
        socket.on('approve_dj', (data) => handleApproveDj(io, socket, data));
        socket.on('deny_dj', (data) => handleDenyDj(io, socket, data));
        socket.on('leave_dj_seat', (data) => handleLeaveDjSeat(io, socket, data));
        socket.on('steal_dj', (data) => handleStealDj(io, socket, data));

        // --- Room options (owner only, validated server-side) ---
        socket.on('update_room_settings', (data) => handleUpdateRoomSettings(io, socket, data));
        socket.on('regenerate_invite_code', (data) => handleRegenerateInviteCode(io, socket, data));

        // --- Personal lists (each user's own; only they receive it, as 'my_list') ---
        socket.on('list_add', (data) => handleListAdd(io, socket, data));
        socket.on('list_add_playlist', (data) => handleListAddPlaylist(io, socket, data));
        socket.on('list_import', (data) => handleListImport(io, socket, data));
        socket.on('list_remove', (data) => handleListRemove(io, socket, data));
        socket.on('list_move', (data) => handleListMove(io, socket, data));
        socket.on('list_clear', (data) => handleListClear(io, socket, data));
        socket.on('list_get', (data) => handleListGet(io, socket, data));

        // --- Playback (validated server-side: DJ only) ---
        socket.on('play_video', (data) => handlePlayVideo(io, socket, data));
        socket.on('pause_video', (data) => handlePauseVideo(io, socket, data));
        socket.on('resume_video', (data) => handleResumeVideo(io, socket, data));
        socket.on('seek_video', (data) => handleSeekVideo(io, socket, data));
        socket.on('video_ended', (data) => handleVideoEnded(io, socket, data));
        socket.on('play_next', (data) => handlePlayNext(io, socket, data));
        socket.on('video_error', (data) => handleVideoError(io, socket, data));

        // --- Queue ---
        socket.on('add_to_queue', (data) => handleAddToQueue(io, socket, data));
        socket.on('add_playlist_to_queue', (data) => handleAddPlaylistToQueue(io, socket, data));
        socket.on('remove_from_queue', (data) => handleRemoveFromQueue(io, socket, data));
        socket.on('move_in_queue', (data) => handleMoveInQueue(io, socket, data));
        socket.on('clear_queue', (data) => handleClearQueue(io, socket, data));

        // --- DJ mix (validated server-side: DJ only) ---
        socket.on('update_mix_settings', (data) => handleUpdateMixSettings(io, socket, data));
        socket.on('set_transitions', (data) => handleSetTransitions(io, socket, data));
        socket.on('set_track_meta', (data) => handleSetTrackMeta(io, socket, data));
        socket.on('start_transition', (data) => handleStartTransition(io, socket, data));
        socket.on('set_tempo', (data) => handleSetTempo(io, socket, data));

        // --- Cinema mode (validated server-side: DJ only) ---
        socket.on('cinema_play', (data) => handleCinemaPlay(io, socket, data));
        socket.on('cinema_queue', (data) => handleCinemaQueue(io, socket, data));
        socket.on('cinema_stop', (data) => handleCinemaStop(io, socket, data));

        // --- Chat ---
        socket.on('message', (data) => handleSendMessage(io, socket, data));
        socket.on('react', (data) => handleReact(io, socket, data));
    });
};

module.exports = { setupSocket };
