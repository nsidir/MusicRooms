const redis = require('../redisClient');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');

const GUEST_TTL = 3600 * 24 * 7; // guests (and their usernames) expire after 7 days
const SOCKET_MAP_TTL = 3600 * 24;

const USERNAME_RE = /^[\w .-]{2,24}$/;

const validateUsername = (username) => {
    if (typeof username !== 'string' || !USERNAME_RE.test(username.trim())) {
        throw new Error('Username must be 2-24 characters (letters, numbers, spaces, . _ -)');
    }
    return username.trim();
};

// Registered account: persistent, password-protected.
const registerUser = async (username, password) => {
    username = validateUsername(username);
    if (typeof password !== 'string' || password.length < 4) {
        throw new Error('Password must be at least 4 characters');
    }

    const existingId = await redis.get(`username:${username}`);
    if (existingId) {
        throw new Error('Username already taken');
    }

    const userId = uuidv4();
    const token = uuidv4(); // Session token
    const passwordHash = await bcrypt.hash(password, 10);

    const user = {
        userId,
        username,
        token,
        passwordHash,
        isGuest: false,
        createdAt: Date.now()
    };

    // No TTL: registered accounts persist
    await redis.set(`user:${userId}`, JSON.stringify(user));
    await redis.set(`username:${username}`, userId);

    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

// Guest account: expires after GUEST_TTL, has no password and cannot log in.
const createGuest = async (username) => {
    username = validateUsername(username);

    const existingId = await redis.get(`username:${username}`);
    if (existingId) {
        throw new Error('Username already taken');
    }

    const userId = uuidv4();
    const token = uuidv4();

    const user = {
        userId,
        username,
        token,
        isGuest: true,
        createdAt: Date.now()
    };

    await redis.set(`user:${userId}`, JSON.stringify(user), 'EX', GUEST_TTL);
    await redis.set(`username:${username}`, userId, 'EX', GUEST_TTL);

    return user;
};

const verifyUser = async (username, password) => {
    const userId = await redis.get(`username:${username}`);
    if (!userId) return null;

    const userData = await redis.get(`user:${userId}`);
    if (!userData) return null;

    const user = JSON.parse(userData);

    // Guests have no credentials — password login is registered accounts only
    if (user.isGuest || !user.passwordHash) return null;

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) return null;

    // Migration support: ensure a session token exists
    if (!user.token) {
        user.token = uuidv4();
        await redis.set(`user:${userId}`, JSON.stringify(user));
    }

    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

const getUser = async (userId) => {
    const data = await redis.get(`user:${userId}`);
    return data ? JSON.parse(data) : null;
};

// Map socket <-> user for directed messaging
const updateUserSocket = async (userId, socketId) => {
    const user = await getUser(userId);
    if (!user) return null;

    await redis.set(`socket:${socketId}`, userId, 'EX', SOCKET_MAP_TTL);
    await redis.set(`user_socket:${userId}`, socketId, 'EX', SOCKET_MAP_TTL);

    return user;
};

const getUserBySocket = async (socketId) => {
    const userId = await redis.get(`socket:${socketId}`);
    if (!userId) return null;
    return getUser(userId);
};

const getSocketIdByUser = async (userId) => {
    return await redis.get(`user_socket:${userId}`);
};

module.exports = {
    registerUser,
    createGuest,
    verifyUser,
    getUser,
    updateUserSocket,
    getUserBySocket,
    getSocketIdByUser
};
