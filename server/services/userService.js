const redis = require('../redisClient');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');

const USER_TTL = 3600 * 24 * 7; // 7 days

const registerUser = async (username, password) => {
    // Check if username exists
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
        createdAt: Date.now()
    };

    // Store user data
    await redis.set(`user:${userId}`, JSON.stringify(user), 'EX', USER_TTL);
    // Store username mapping
    await redis.set(`username:${username}`, userId, 'EX', USER_TTL);

    // Return user without sensitive data
    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

// Create or update a user (Guest Flow)
const createUser = async (username) => {
    // Attempt to register. If taken, it throws "Username already taken"
    // We let this bubble up to the controller/socket handler
    return await registerUser(username, 'guest');
};

const verifyUser = async (username, password) => {
    const userId = await redis.get(`username:${username}`);
    if (!userId) return null;

    const userData = await redis.get(`user:${userId}`);
    if (!userData) return null;

    const user = JSON.parse(userData);
    const match = await bcrypt.compare(password, user.passwordHash);

    if (!match) return null;

    // Refresh token on login? Or keep same? Let's keep same for now.
    // Ensure token exists (migration support)
    if (!user.token) {
        user.token = uuidv4();
        await redis.set(`user:${userId}`, JSON.stringify(user), 'EX', USER_TTL);
    }

    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

const getUser = async (userId) => {
    const data = await redis.get(`user:${userId}`);
    return data ? JSON.parse(data) : null;
};

// Map current socket ID to userId for reverse lookup
const updateUserSocket = async (userId, socketId) => {
    const user = await getUser(userId);
    if (!user) return null;

    // We can also store a separate mapping for speed
    // socket:ID -> userId
    await redis.set(`socket:${socketId}`, userId, 'EX', 3600 * 24); // 24h socket mapping

    // Also store socketId in user object? 
    // Usually socket changes often. Let's just keep the mapping.
    // If we need to "Notify User X", we need userId -> socketId mapping too.
    // Let's store `user_socket:${userId}` -> socketId
    await redis.set(`user_socket:${userId}`, socketId, 'EX', 3600 * 24);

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
    createUser,
    registerUser,
    verifyUser,
    getUser,
    updateUserSocket,
    getUserBySocket,
    getSocketIdByUser
};
