const { db } = require('../db');
const { watchHistory } = require('../db/schema');
const { eq, desc } = require('drizzle-orm');
const { v4: uuidv4 } = require('uuid');

const recordWatchHistory = async ({ roomId, userId = null, videoId, title = null }) => {
  if (!videoId) return null;
  try {
    const [record] = await db.insert(watchHistory).values({
      id: uuidv4(),
      roomId: roomId || null,
      userId: userId || null,
      videoId,
      title: title || videoId,
      playedAt: new Date(),
    }).returning();
    return record;
  } catch (error) {
    console.error('Error recording watch history:', error);
    return null;
  }
};

const getRoomWatchHistory = async (roomId, limit = 50) => {
  if (!roomId) return [];
  return await db.select()
    .from(watchHistory)
    .where(eq(watchHistory.roomId, roomId))
    .orderBy(desc(watchHistory.playedAt))
    .limit(limit);
};

const getUserWatchHistory = async (userId, limit = 50) => {
  if (!userId) return [];
  return await db.select()
    .from(watchHistory)
    .where(eq(watchHistory.userId, userId))
    .orderBy(desc(watchHistory.playedAt))
    .limit(limit);
};

module.exports = {
  recordWatchHistory,
  getRoomWatchHistory,
  getUserWatchHistory,
};
