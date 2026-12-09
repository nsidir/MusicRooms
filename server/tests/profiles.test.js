const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root } = require('./helpers');

const stubModule = (rel, exports) => {
    const file = require.resolve(path.join(root, rel));
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

// In-memory saved lists and users
const lists = [];
const users = new Map();
stubModule('repositories/savedListRepository', {
    findList: async (id, userId) => lists.find(l => l.id === id && l.userId === userId) || null,
    findListsByUser: async (userId) => lists.filter(l => l.userId === userId),
    countLists: async (userId) => lists.filter(l => l.userId === userId).length,
    createList: async (userId, data) => {
        const list = { id: `list-${lists.length + 1}`, userId, isPublic: false, ...data, updatedAt: new Date() };
        lists.push(list);
        return list;
    },
    updateList: async (id, userId, data) => {
        const list = lists.find(l => l.id === id && l.userId === userId);
        return list ? Object.assign(list, data) : null;
    },
    deleteList: async () => null,
});
stubModule('repositories/userRepository', {
    findUserById: async (id) => users.get(id) || null,
    findUserByUsername: async () => null,
    updateUser: async (id, data) => (users.has(id) ? Object.assign(users.get(id), data) : null),
});
stubModule('repositories/followRepository', {
    getFollowCounts: async () => ({ followers: 0, following: 0 }),
    isFollowing: async () => false,
});

const { sanitizeProfileUpdate } = require(path.join(root, 'services/profileService'));
const listCtl = require(path.join(root, 'controllers/listController'));
const social = require(path.join(root, 'controllers/socialController'));

const call = async (handler, req) => {
    const res = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        end() { return this; },
    };
    await handler({ params: {}, body: {}, ...req }, res);
    return res;
};

const alice = { userId: 'alice', isGuest: false };
const bob = { userId: 'bob', isGuest: false };
const song = (n) => ({ videoId: `song0000${String(n).padStart(3, '0')}`, title: `Song ${n}` });

// --- Profile fields ---

test('sanitizeProfileUpdate keeps valid fields and clears empty ones', () => {
    const { data } = sanitizeProfileUpdate({
        bio: '  hello  ',
        avatarUrl: '/api/uploads/0123456789abcdef0123456789abcdef.png',
        bannerUrl: '',
        palette: 'ocean',
    });
    assert.deepEqual(data, {
        bio: 'hello',
        avatarUrl: '/api/uploads/0123456789abcdef0123456789abcdef.png',
        bannerUrl: null,
        profilePalette: 'ocean',
    });
    assert.deepEqual(sanitizeProfileUpdate({ bio: '   ' }).data, { bio: null });
    assert.deepEqual(sanitizeProfileUpdate({}).data, {});
});

test('sanitizeProfileUpdate rejects bad input', () => {
    assert.ok(sanitizeProfileUpdate({ bio: 'x'.repeat(301) }).error);
    assert.ok(sanitizeProfileUpdate({ bio: 42 }).error);
    assert.ok(sanitizeProfileUpdate({ avatarUrl: 'javascript:alert(1)' }).error);
    assert.ok(sanitizeProfileUpdate({ bannerUrl: 'http://insecure.example/b.png' }).error);
    assert.ok(sanitizeProfileUpdate({ palette: 'rainbow' }).error);
});

test('PUT /api/me/profile saves the fields and returns the profile', async () => {
    users.set('alice', { id: 'alice', username: 'alice', isGuest: false, createdAt: new Date(), profilePalette: 'default' });
    const res = await call(social.updateMyProfile, { viewer: alice, body: { bio: 'DJ', palette: 'neon' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user.bio, 'DJ');
    assert.equal(res.body.user.palette, 'neon');
    assert.equal(res.body.user.bannerUrl, null);

    const bad = await call(social.updateMyProfile, { viewer: alice, body: { palette: 'rainbow' } });
    assert.equal(bad.statusCode, 400);
    assert.equal(users.get('alice').profilePalette, 'neon');
});

test('guests cannot customize a profile', async () => {
    const res = await call(social.updateMyProfile, { viewer: { userId: 'g', isGuest: true }, body: { bio: 'hi' } });
    assert.equal(res.statusCode, 403);
});

// --- Playlist visibility ---

test('lists are private unless created or switched public', async () => {
    const priv = await call(listCtl.createList, { viewer: alice, body: { name: 'Mine', items: [song(1)] } });
    assert.equal(priv.statusCode, 201);
    assert.equal(priv.body.list.isPublic, false);

    const pub = await call(listCtl.createList, { viewer: alice, body: { name: 'Shared', items: [song(2)], isPublic: true } });
    assert.equal(pub.body.list.isPublic, true);

    // Anything but a boolean leaves visibility alone
    const kept = await call(listCtl.updateList, { viewer: alice, params: { id: pub.body.list.id }, body: { isPublic: 'no' } });
    assert.equal(kept.body.list.isPublic, true);

    const flipped = await call(listCtl.updateList, { viewer: alice, params: { id: priv.body.list.id }, body: { isPublic: true } });
    assert.equal(flipped.body.list.isPublic, true);
    await call(listCtl.updateList, { viewer: alice, params: { id: priv.body.list.id }, body: { isPublic: false } });
});

test('a profile shows its owner every list, and others only the public ones', async () => {
    const names = (res) => res.body.lists.map(l => l.name).sort();

    const own = await call(listCtl.listUserLists, { viewer: alice, params: { id: 'alice' } });
    assert.deepEqual(names(own), ['Mine', 'Shared']);

    const other = await call(listCtl.listUserLists, { viewer: bob, params: { id: 'alice' } });
    assert.deepEqual(names(other), ['Shared']);

    const anonymous = await call(listCtl.listUserLists, { viewer: null, params: { id: 'alice' } });
    assert.deepEqual(names(anonymous), ['Shared']);
});

test("nobody can change someone else's list", async () => {
    const target = lists.find(l => l.name === 'Mine');
    const res = await call(listCtl.updateList, { viewer: bob, params: { id: target.id }, body: { isPublic: true } });
    assert.equal(res.statusCode, 404);
    assert.equal(target.isPublic, false);
});
