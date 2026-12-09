const { db } = require('../db');
const { rooms, roomMembers } = require('../db/schema');
const { eq, and, desc } = require('drizzle-orm');

const createRoom = async ({ id, name, description = null, style = 'default', isPrivate = false, settings = {}, inviteCode = null, ownerId = null }) => {
  const [created] = await db.insert(rooms).values({
    id,
    name,
    description,
    style,
    isPrivate,
    settings,
    inviteCode,
    ownerId,
    updatedAt: new Date(),
  }).onConflictDoNothing().returning();

  if (!created) {
    return await findRoomById(id);
  }
  return created;
};

const findRoomById = async (id) => {
  if (!id) return null;
  const [room] = await db.select().from(rooms).where(eq(rooms.id, id)).limit(1);
  return room || null;
};

const findRoomByInviteCode = async (code) => {
  if (!code) return null;
  const [room] = await db.select().from(rooms).where(eq(rooms.inviteCode, code)).limit(1);
  return room || null;
};

const findRoomsByOwner = async (ownerId) => {
  if (!ownerId) return [];
  return await db.select().from(rooms).where(eq(rooms.ownerId, ownerId)).orderBy(desc(rooms.createdAt));
};

const findAllRooms = async () => {
  return await db.select().from(rooms);
};

const updateRoom = async (id, data) => {
  if (!id) return null;
  const [updated] = await db.update(rooms)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(eq(rooms.id, id))
    .returning();
  return updated || null;
};

const deleteRoom = async (id) => {
  if (!id) return null;
  const [deleted] = await db.delete(rooms).where(eq(rooms.id, id)).returning();
  return deleted || null;
};

const addRoomMember = async (roomId, userId, role = 'member') => {
  if (!roomId || !userId) return null;
  const memberId = `${roomId}:${userId}`;
  try {
    const [member] = await db.insert(roomMembers)
      .values({
        id: memberId,
        roomId,
        userId,
        role,
        joinedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();

    return member || null;
  } catch (err) {
    console.error('Error adding room member:', err.message);
    return null;
  }
};

const removeRoomMember = async (roomId, userId) => {
  if (!roomId || !userId) return null;
  try {
    return await db.delete(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)))
      .returning();
  } catch (err) {
    console.error('Error removing room member:', err.message);
    return null;
  }
};

const getRoomMembers = async (roomId) => {
  if (!roomId) return [];
  return await db.select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
};

const findRoomMember = async (roomId, userId) => {
  if (!roomId || !userId) return null;
  const [member] = await db.select()
    .from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)))
    .limit(1);
  return member || null;
};

module.exports = {
  createRoom,
  findRoomById,
  findRoomByInviteCode,
  findAllRooms,
  findRoomsByOwner,
  updateRoom,
  deleteRoom,
  addRoomMember,
  removeRoomMember,
  getRoomMembers,
  findRoomMember,
};
