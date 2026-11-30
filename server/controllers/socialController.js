const userRepository = require('../repositories/userRepository');
const followRepository = require('../repositories/followRepository');
const { getRoomsByOwner } = require('../services/roomService');

const toPublicUser = (dbUser) => ({
    userId: dbUser.id,
    username: dbUser.username,
    isGuest: dbUser.isGuest,
    avatarUrl: dbUser.avatarUrl,
    bio: dbUser.bio,
    createdAt: new Date(dbUser.createdAt).getTime(),
});

// Public profile + follow stats, plus whether the (optional) viewer follows them
const buildProfile = async (dbUser, viewer) => {
    const [counts, viewerFollows] = await Promise.all([
        followRepository.getFollowCounts(dbUser.id),
        viewer ? followRepository.isFollowing(viewer.userId, dbUser.id) : false,
    ]);
    return {
        ...toPublicUser(dbUser),
        followerCount: counts.followers,
        followingCount: counts.following,
        isFollowing: viewerFollows,
    };
};

const sendProfile = async (res, dbUser, viewer) => {
    if (!dbUser) return res.status(404).json({ error: 'User not found' });
    res.json({ user: await buildProfile(dbUser, viewer) });
};

// GET /api/users/:id
const getProfileById = async (req, res) => {
    try {
        await sendProfile(res, await userRepository.findUserById(req.params.id), req.viewer);
    } catch (error) {
        console.error('Error fetching profile:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/users/username/:username
const getProfileByUsername = async (req, res) => {
    try {
        await sendProfile(res, await userRepository.findUserByUsername(req.params.username), req.viewer);
    } catch (error) {
        console.error('Error fetching profile:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/users/:id/followers and /api/users/:id/following
const listConnections = (direction) => async (req, res) => {
    try {
        const list = direction === 'followers'
            ? await followRepository.getFollowers(req.params.id)
            : await followRepository.getFollowing(req.params.id);
        res.json({ users: list });
    } catch (error) {
        console.error(`Error fetching ${direction}:`, error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/users/:id/rooms — rooms the user owns and hasn't closed
const listOwnedRooms = async (req, res) => {
    try {
        // Private rooms are only listed to their owner
        const includePrivate = req.viewer?.userId === req.params.id;
        res.json({ rooms: await getRoomsByOwner(req.params.id, { includePrivate }) });
    } catch (error) {
        console.error('Error fetching owned rooms:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// POST /api/users/:id/follow — registered accounts only
const follow = async (req, res) => {
    try {
        const targetId = req.params.id;
        if (req.viewer.isGuest) return res.status(403).json({ error: 'Sign up to follow people' });
        if (targetId === req.viewer.userId) return res.status(400).json({ error: "You can't follow yourself" });

        const target = await userRepository.findUserById(targetId);
        if (!target) return res.status(404).json({ error: 'User not found' });

        await followRepository.followUser(req.viewer.userId, targetId);
        res.json({ user: await buildProfile(target, req.viewer) });
    } catch (error) {
        console.error('Error following user:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// DELETE /api/users/:id/follow
const unfollow = async (req, res) => {
    try {
        const target = await userRepository.findUserById(req.params.id);
        if (!target) return res.status(404).json({ error: 'User not found' });

        await followRepository.unfollowUser(req.viewer.userId, target.id);
        res.json({ user: await buildProfile(target, req.viewer) });
    } catch (error) {
        console.error('Error unfollowing user:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    getProfileById,
    getProfileByUsername,
    listFollowers: listConnections('followers'),
    listFollowing: listConnections('following'),
    listOwnedRooms,
    follow,
    unfollow,
};
