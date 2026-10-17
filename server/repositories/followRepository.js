const { db } = require('../db');
const { follows, users } = require('../db/schema');
const { eq, and, desc, count } = require('drizzle-orm');

const PUBLIC_USER_COLUMNS = {
  userId: users.id,
  username: users.username,
  avatarUrl: users.avatarUrl,
  isGuest: users.isGuest,
};

const followUser = async (followerId, followingId) => {
  if (!followerId || !followingId || followerId === followingId) return null;
  const [created] = await db.insert(follows)
    .values({ followerId, followingId })
    .onConflictDoNothing()
    .returning();
  return created || null;
};

const unfollowUser = async (followerId, followingId) => {
  if (!followerId || !followingId) return null;
  const [deleted] = await db.delete(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)))
    .returning();
  return deleted || null;
};

const isFollowing = async (followerId, followingId) => {
  if (!followerId || !followingId) return false;
  const [row] = await db.select({ followerId: follows.followerId })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)))
    .limit(1);
  return !!row;
};

const getFollowCounts = async (userId) => {
  if (!userId) return { followers: 0, following: 0 };
  const [[followers], [following]] = await Promise.all([
    db.select({ n: count() }).from(follows).where(eq(follows.followingId, userId)),
    db.select({ n: count() }).from(follows).where(eq(follows.followerId, userId)),
  ]);
  return { followers: Number(followers.n), following: Number(following.n) };
};

// Users who follow `userId`, newest first
const getFollowers = async (userId, limit = 100) => {
  if (!userId) return [];
  return await db.select(PUBLIC_USER_COLUMNS)
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followerId))
    .where(eq(follows.followingId, userId))
    .orderBy(desc(follows.createdAt))
    .limit(limit);
};

// Users `userId` follows, newest first
const getFollowing = async (userId, limit = 100) => {
  if (!userId) return [];
  return await db.select(PUBLIC_USER_COLUMNS)
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followingId))
    .where(eq(follows.followerId, userId))
    .orderBy(desc(follows.createdAt))
    .limit(limit);
};

module.exports = {
  followUser,
  unfollowUser,
  isFollowing,
  getFollowCounts,
  getFollowers,
  getFollowing,
};
