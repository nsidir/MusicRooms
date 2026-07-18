const { registerUser, verifyUser, getUser } = require('../services/userService');

const signup = async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password are required' });
        }

        try {
            const user = await registerUser(username, password);
            res.status(201).json(user);
        } catch (err) {
            if (err.message === 'Username already taken') {
                return res.status(409).json({ error: 'Username already taken' });
            }
            // Validation errors from userService are user-facing
            if (err.message.startsWith('Username must') || err.message.startsWith('Password must')) {
                return res.status(400).json({ error: err.message });
            }
            throw err;
        }
    } catch (error) {
        console.error('Signup Error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const login = async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password are required' });
        }

        const user = await verifyUser(username, password);
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        res.json(user);
    } catch (error) {
        console.error('Login Error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const me = async (req, res) => {
    try {
        // Expecting ?userId=XYZ&token=ABC or Header
        // For simplicity, let's use Body or Query for now, or proper Header auth later.
        // The plan said "Restore session".
        const { userId, token } = req.query; // or req.body

        if (!userId || !token) {
            return res.status(401).json({ error: 'Missing credentials' });
        }

        const user = await getUser(userId);
        if (user && user.token === token) {
            const { passwordHash: _, ...safeUser } = user;
            res.json(safeUser);
        } else {
            res.status(401).json({ error: 'Invalid session' });
        }
    } catch (error) {
        console.error('Me Error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    signup,
    login,
    me
};
