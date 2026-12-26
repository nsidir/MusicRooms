const { pgTable, varchar, text, boolean, timestamp, jsonb, index, uniqueIndex, primaryKey } = require('drizzle-orm/pg-core');
const { relations } = require('drizzle-orm');

// Users Table
const users = pgTable('users', {
  id: varchar('id', { length: 255 }).primaryKey(),
  username: varchar('username', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }),
  token: varchar('token', { length: 255 }),
  isGuest: boolean('is_guest').default(false).notNull(),
  avatarUrl: text('avatar_url'),
  bio: text('bio'),
  bannerUrl: text('banner_url'),
  // Profile colours: one of the room palette ids (services/roomSettings PALETTES)
  profilePalette: varchar('profile_palette', { length: 50 }).default('default').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('users_username_idx').on(table.username),
]);

// User Preferences Table
const userPreferences = pgTable('user_preferences', {
  id: varchar('id', { length: 255 }).primaryKey(),
  userId: varchar('user_id', { length: 255 })
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  theme: varchar('theme', { length: 50 }).default('default').notNull(),
  defaultRoomSettings: jsonb('default_room_settings'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Friendships Table
const friendships = pgTable('friendships', {
  id: varchar('id', { length: 255 }).primaryKey(),
  userId: varchar('user_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  friendId: varchar('friend_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 50 }).default('pending').notNull(), // 'pending', 'accepted', 'rejected', 'blocked'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('friendships_user_id_idx').on(table.userId),
  index('friendships_friend_id_idx').on(table.friendId),
  uniqueIndex('friendships_user_friend_unique').on(table.userId, table.friendId),
]);

// Follows Table (one-directional: follower -> following)
const follows = pgTable('follows', {
  followerId: varchar('follower_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  followingId: varchar('following_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.followerId, table.followingId] }),
  index('follows_following_id_idx').on(table.followingId),
]);

// Rooms Table
const rooms = pgTable('rooms', {
  id: varchar('id', { length: 255 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  style: varchar('style', { length: 50 }).default('default').notNull(),
  isPrivate: boolean('is_private').default(false).notNull(),
  // Room options (see services/roomSettings); {} = the original defaults
  settings: jsonb('settings').default({}).notNull(),
  // Private rooms: the code people join with
  inviteCode: varchar('invite_code', { length: 12 }).unique(),
  ownerId: varchar('owner_id', { length: 255 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('rooms_owner_id_idx').on(table.ownerId),
]);

// Room Members Table
const roomMembers = pgTable('room_members', {
  id: varchar('id', { length: 255 }).primaryKey(),
  roomId: varchar('room_id', { length: 255 })
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  userId: varchar('user_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 50 }).default('member').notNull(), // 'owner', 'admin', 'member'
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
}, (table) => [
  index('room_members_room_id_idx').on(table.roomId),
  index('room_members_user_id_idx').on(table.userId),
  uniqueIndex('room_members_room_user_unique').on(table.roomId, table.userId),
]);

// Watch / History Table
const watchHistory = pgTable('watch_history', {
  id: varchar('id', { length: 255 }).primaryKey(),
  roomId: varchar('room_id', { length: 255 })
    .references(() => rooms.id, { onDelete: 'set null' }),
  userId: varchar('user_id', { length: 255 })
    .references(() => users.id, { onDelete: 'set null' }),
  videoId: varchar('video_id', { length: 255 }).notNull(),
  title: text('title'),
  playedAt: timestamp('played_at').defaultNow().notNull(),
}, (table) => [
  index('watch_history_room_id_idx').on(table.roomId),
  index('watch_history_user_id_idx').on(table.userId),
  index('watch_history_played_at_idx').on(table.playedAt),
]);

// Saved Lists Table: a user's song lists, reusable as their personal list in any room
const savedLists = pgTable('saved_lists', {
  id: varchar('id', { length: 255 }).primaryKey(),
  userId: varchar('user_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  items: jsonb('items').default([]).notNull(), // [{ videoId, title }]
  // Public lists show on the owner's profile to everyone; private ones only to the owner
  isPublic: boolean('is_public').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('saved_lists_user_id_idx').on(table.userId),
]);

// Cinema Watchlist Table: the streams a user saved to watch later
const cinemaWatchlist = pgTable('cinema_watchlist', {
  id: varchar('id', { length: 255 }).primaryKey(),
  userId: varchar('user_id', { length: 255 })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  // Which stream it is (watchlistController streamKey): a stream is on a list once
  streamKey: varchar('stream_key', { length: 100 }).notNull(),
  item: jsonb('item').notNull(), // a cinema_play request, without the room
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('cinema_watchlist_user_stream_unique').on(table.userId, table.streamKey),
]);

// Relationships
const usersRelations = relations(users, ({ one, many }) => ({
  preferences: one(userPreferences, {
    fields: [users.id],
    references: [userPreferences.userId],
  }),
  sentFriendRequests: many(friendships, { relationName: 'sentFriendRequests' }),
  receivedFriendRequests: many(friendships, { relationName: 'receivedFriendRequests' }),
  roomMemberships: many(roomMembers),
  watchHistory: many(watchHistory),
  savedLists: many(savedLists),
  followers: many(follows, { relationName: 'followers' }),
  following: many(follows, { relationName: 'following' }),
}));

const userPreferencesRelations = relations(userPreferences, ({ one }) => ({
  user: one(users, {
    fields: [userPreferences.userId],
    references: [users.id],
  }),
}));

const friendshipsRelations = relations(friendships, ({ one }) => ({
  user: one(users, {
    fields: [friendships.userId],
    references: [users.id],
    relationName: 'sentFriendRequests',
  }),
  friend: one(users, {
    fields: [friendships.friendId],
    references: [users.id],
    relationName: 'receivedFriendRequests',
  }),
}));

const followsRelations = relations(follows, ({ one }) => ({
  follower: one(users, {
    fields: [follows.followerId],
    references: [users.id],
    relationName: 'following',
  }),
  following: one(users, {
    fields: [follows.followingId],
    references: [users.id],
    relationName: 'followers',
  }),
}));

const roomsRelations = relations(rooms, ({ many }) => ({
  members: many(roomMembers),
  watchHistory: many(watchHistory),
}));

const roomMembersRelations = relations(roomMembers, ({ one }) => ({
  room: one(rooms, {
    fields: [roomMembers.roomId],
    references: [rooms.id],
  }),
  user: one(users, {
    fields: [roomMembers.userId],
    references: [users.id],
  }),
}));

const watchHistoryRelations = relations(watchHistory, ({ one }) => ({
  room: one(rooms, {
    fields: [watchHistory.roomId],
    references: [rooms.id],
  }),
  user: one(users, {
    fields: [watchHistory.userId],
    references: [users.id],
  }),
}));

const savedListsRelations = relations(savedLists, ({ one }) => ({
  user: one(users, {
    fields: [savedLists.userId],
    references: [users.id],
  }),
}));

module.exports = {
  users,
  userPreferences,
  friendships,
  follows,
  rooms,
  roomMembers,
  watchHistory,
  savedLists,
  cinemaWatchlist,
  usersRelations,
  userPreferencesRelations,
  friendshipsRelations,
  followsRelations,
  roomsRelations,
  roomMembersRelations,
  watchHistoryRelations,
  savedListsRelations,
};