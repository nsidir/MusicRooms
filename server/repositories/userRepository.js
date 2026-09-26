const { db } = require('../db');
const { users } = require('../db/schema');
const { eq } = require('drizzle-orm');

const createUser = async ({ id, username, passwordHash = null, token = null, isGuest = false, avatarUrl = null, bio = null }) => {
  try {
    const [created] = await db.insert(users).values({
      id,
      username,
      passwordHash,
      token,
      isGuest,
      avatarUrl,
      bio,
      updatedAt: new Date(),
    }).returning();
    return created;
  } catch (err) {
    if (err.code === '23505') {
      const error = new Error('Username already taken');
      error.code = '23505';
      throw error;
    }
    throw err;
  }
};

const findUserById = async (id) => {
  if (!id) return null;
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return user || null;
};

const findUserByUsername = async (username) => {
  if (!username) return null;
  const [user] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  return user || null;
};

const updateUser = async (id, data) => {
  if (!id) return null;
  const [updated] = await db.update(users)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(eq(users.id, id))
    .returning();
  return updated || null;
};

const deleteUser = async (id) => {
  if (!id) return null;
  const [deleted] = await db.delete(users).where(eq(users.id, id)).returning();
  return deleted || null;
};

const getAllUsers = async () => {
  const usersList = await db.select().from(users);
  return usersList;
}

module.exports = {
  createUser,
  findUserById,
  findUserByUsername,
  updateUser,
  deleteUser,
  getAllUsers,
};
