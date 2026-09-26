const { db } = require('../db');
const { friendships, users } = require('../db/schema');
const { eq, and, or } = require('drizzle-orm');
const { v4: uuidv4 } = require('uuid');

const sendFriendRequest = async (userId, friendId) => {
  if (!userId || !friendId || userId === friendId) return null;

  const existing = await getFriendship(userId, friendId);
  if (existing) return existing;

  const [created] = await db.insert(friendships).values({
    id: uuidv4(),
    userId,
    friendId,
    status: 'pending',
    updatedAt: new Date(),
  }).returning();

  return created;
};

const getFriendship = async (userId, friendId) => {
  if (!userId || !friendId) return null;
  const [row] = await db.select()
    .from(friendships)
    .where(
      or(
        and(eq(friendships.userId, userId), eq(friendships.friendId, friendId)),
        and(eq(friendships.userId, friendId), eq(friendships.friendId, userId))
      )
    )
    .limit(1);
  return row || null;
};

const updateFriendshipStatus = async (userId, friendId, status) => {
  return await db.transaction(async (tx) => {
    const [row] = await tx.select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.userId, userId), eq(friendships.friendId, friendId)),
          and(eq(friendships.userId, friendId), eq(friendships.friendId, userId))
        )
      )
      .limit(1);

    if (!row) return null;

    const [updated] = await tx.update(friendships)
      .set({
        status,
        updatedAt: new Date(),
      })
      .where(eq(friendships.id, row.id))
      .returning();

    return updated;
  });
};

const getFriends = async (userId) => {
  if (!userId) return [];
  const rows = await db.select()
    .from(friendships)
    .where(
      and(
        or(eq(friendships.userId, userId), eq(friendships.friendId, userId)),
        eq(friendships.status, 'accepted')
      )
    );
  return rows;
};

const getPendingRequests = async (userId) => {
  if (!userId) return [];
  const rows = await db.select()
    .from(friendships)
    .where(
      and(
        eq(friendships.friendId, userId),
        eq(friendships.status, 'pending')
      )
    );
  return rows;
};

module.exports = {
  sendFriendRequest,
  getFriendship,
  updateFriendshipStatus,
  getFriends,
  getPendingRequests,
};
