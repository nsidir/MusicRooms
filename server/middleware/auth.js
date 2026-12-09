const { getUser } = require('../services/userService');

// Resolves the caller from `X-User-Id` + `Authorization: Bearer <token>`
// (the same userId/token pair the socket handshake uses). Sets req.viewer.
const resolveViewer = async (req) => {
    const userId = req.get('x-user-id');
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!userId || !token) return null;

    const user = await getUser(userId);
    return user && user.token === token ? user : null;
};

// Viewer is optional: anonymous requests still go through with req.viewer = null
const optionalAuth = async (req, res, next) => {
    try {
        req.viewer = await resolveViewer(req);
    } catch (e) {
        req.viewer = null;
    }
    next();
};

const requireAuth = async (req, res, next) => {
    try {
        req.viewer = await resolveViewer(req);
    } catch (e) {
        req.viewer = null;
    }
    if (!req.viewer) return res.status(401).json({ error: 'Not signed in' });
    next();
};

module.exports = { optionalAuth, requireAuth };
