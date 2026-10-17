const { db } = require('../db');
const { userPreferences } = require('../db/schema');
const { eq } = require('drizzle-orm');
const { v4: uuidv4 } = require('uuid');

const getUserPreferences = async (userId) => {
  if (!userId) return null;
  const [pref] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
  return pref || null;
};

const upsertUserPreferences = async (userId, { theme = 'default', defaultRoomSettings = null }) => {
  if (!userId) return null;
  const existing = await getUserPreferences(userId);

  if (existing) {
    const [updated] = await db.update(userPreferences)
      .set({
        theme,
        defaultRoomSettings,
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, userId))
      .returning();
    return updated;
  }

  const [created] = await db.insert(userPreferences).values({
    id: uuidv4(),
    userId,
    theme,
    defaultRoomSettings,
    updatedAt: new Date(),
  }).returning();

  return created;
};

module.exports = {
  getUserPreferences,
  upsertUserPreferences,
};
