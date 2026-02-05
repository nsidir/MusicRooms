const { joinRoom, leaveRoom } = require('../services/roomService');

const handleJoinRoom = async (io, socket, { roomId, username }) => {
    socket.join(roomId);

    // Create/Join room in Redis
    // We use socket.id as the unique userId for now
    const room = await joinRoom(roomId, socket.id);

    console.log(`User ${username} (${socket.id}) joined room ${roomId}`);

    // Notify room
    io.to(roomId).emit('message', { system: true, text: `${username} joined the room` });

    // Send current state to everyone
    io.to(roomId).emit('room_state', room);
};

const handleLeaveRoom = async (io, socket, { roomId }) => {
    socket.leave(roomId);

    const room = await leaveRoom(roomId, socket.id);

    if (room) {
        // Room still exists
        io.to(roomId).emit('message', { system: true, text: `A user left.` });
        io.to(roomId).emit('room_state', room);
    }
};

const handleDisconnect = async (io, socket) => {
    console.log('User disconnected:', socket.id);
    // Note: To properly clean up Redis on disconnect, we'd need to store which room the socket was in.
};

const handlePlayVideo = async (io, socket, { roomId, videoId }) => {
    const { playVideo } = require('../services/roomService'); // Lazy load or move import up
    const room = await playVideo(roomId, videoId);
    if (room) {
        io.to(roomId).emit('room_state', room);
        io.to(roomId).emit('message', { system: true, text: `DJ changed the track.` });
    }
};

const handleSendMessage = (io, socket, { roomId, text }) => {
    // We can fetch username from socket handshake auth or a redis map
    const username = socket.handshake.auth.username || 'Anonymous';
    io.to(roomId).emit('message', { sender: username, text });
};

const handleRequestDj = async (io, socket, { roomId }) => {
    const { setDj } = require('../services/roomService');
    const username = socket.handshake.auth.username || 'Anonymous';

    // Set the requesting user as the new DJ
    const room = await setDj(roomId, socket.id);

    if (room) {
        io.to(roomId).emit('room_state', room);
        io.to(roomId).emit('message', { system: true, text: `${username} is now the DJ!` });
    }
};

const handleAddToQueue = async (io, socket, { roomId, videoId }) => {
    const { addToQueue } = require('../services/roomService');
    const room = await addToQueue(roomId, videoId);
    if (room) {
        io.to(roomId).emit('room_state', room);
        io.to(roomId).emit('message', { system: true, text: `Video added to queue.` });
    }
};

const handleVideoEnded = async (io, socket, { roomId }) => {
    const { playNext } = require('../services/roomService');
    // Security check: only DJ should trigger next? Or anyone?
    // roomService state is single source of truth, so repeated calls might skip multiple?
    // For now, let's assume client side debounce/DJ check prevents spam.
    const room = await playNext(roomId);
    if (room) {
        io.to(roomId).emit('room_state', room);
        if (room.currentVideo) {
            io.to(roomId).emit('message', { system: true, text: `Playing next video from queue.` });
        } else {
            io.to(roomId).emit('message', { system: true, text: `Queue ended.` });
        }
    }
};

module.exports = {
    handleJoinRoom,
    handleLeaveRoom,
    handleDisconnect,
    handlePlayVideo,
    handleSendMessage,
    handleRequestDj,
    handleAddToQueue,
    handleVideoEnded
};
