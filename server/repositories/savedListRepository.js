const crypto = require('crypto');
const { db } = require('../db');
const { savedLists } = require('../db/schema');
const { eq, and, desc } = require('drizzle-orm');

/** A user's saved lists, newest first (items included: lists are small). */
const findListsByUser = async (userId) => {
  if (!userId) return [];
  return await db.select().from(savedLists).where(eq(savedLists.userId, userId)).orderBy(desc(savedLists.updatedAt));
};

/** One list, only if `userId` owns it. */
const findList = async (id, userId) => {
  if (!id || !userId) return null;
  const [list] = await db.select().from(savedLists)
    .where(and(eq(savedLists.id, id), eq(savedLists.userId, userId)))
    .limit(1);
  return list || null;
};

const countLists = async (userId) => (await findListsByUser(userId)).length;

const createList = async (userId, { name, items, isPublic = false }) => {
  const [created] = await db.insert(savedLists).values({
    id: crypto.randomUUID(),
    userId,
    name,
    items,
    isPublic,
    updatedAt: new Date(),
  }).returning();
  return created;
};

const updateList = async (id, userId, data) => {
  const [updated] = await db.update(savedLists)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(savedLists.id, id), eq(savedLists.userId, userId)))
    .returning();
  return updated || null;
};

const deleteList = async (id, userId) => {
  const [deleted] = await db.delete(savedLists)
    .where(and(eq(savedLists.id, id), eq(savedLists.userId, userId)))
    .returning();
  return deleted || null;
};

module.exports = { findListsByUser, findList, countLists, createList, updateList, deleteList };
