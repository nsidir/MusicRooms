const crypto = require('crypto');
const { db } = require('../db');
const { cinemaWatchlist } = require('../db/schema');
const { eq, and, desc, count } = require('drizzle-orm');

/** A user's saved streams, newest first. */
const findByUser = async (userId) =>
  await db.select().from(cinemaWatchlist).where(eq(cinemaWatchlist.userId, userId)).orderBy(desc(cinemaWatchlist.createdAt));

const countByUser = async (userId) => {
  const [row] = await db.select({ n: count() }).from(cinemaWatchlist).where(eq(cinemaWatchlist.userId, userId));
  return row.n;
};

/** Saves a stream; one that is already on the list is returned as it is. */
const add = async (userId, streamKey, item) => {
  const [created] = await db.insert(cinemaWatchlist)
    .values({ id: crypto.randomUUID(), userId, streamKey, item })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [existing] = await db.select().from(cinemaWatchlist)
    .where(and(eq(cinemaWatchlist.userId, userId), eq(cinemaWatchlist.streamKey, streamKey)));
  return existing;
};

const remove = async (id, userId) => {
  const [deleted] = await db.delete(cinemaWatchlist)
    .where(and(eq(cinemaWatchlist.id, id), eq(cinemaWatchlist.userId, userId)))
    .returning();
  return deleted || null;
};

module.exports = { findByUser, countByUser, add, remove };
