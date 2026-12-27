const crypto = require('crypto');
const { allowsSteal } = require('./roomSettings');

/*
 * DJ seats, personal lists, rotation and seat stealing. Pure functions on a
 * room object (the caller loads, locks and saves it; see roomService).
 *
 * Room fields used here:
 *   djId            the DJ in control (with personal lists: whose song is playing)
 *   djSeats         personal lists only: who takes turns, at most settings.djCount
 *   turnDj          personal lists only: the seat whose song played last
 *   lists           { userId: [{ uid, videoId, title }] }, never broadcast
 *   queue           shared queue; with personal lists it holds films plus one
 *                   `rotation` item at the end: the next seat's next song ("on deck"),
 *                   so preloading and mix transitions work as with a normal queue
 *   steal           { uid, bids: [{ userId, at }], resolved, winner?, victim? } for the current song
 *   stealCooldown   { userId: songs } a DJ who lost their seat can't steal it straight back
 *   pendingDjId     shared-queue rooms: a steal winner, who takes over when the next song starts
 */

const STEAL_WINDOW_MS = 5000; // bids after the first one are collected this long
const STEAL_COOLDOWN_SONGS = 2;

const listsOn = (room) => !!room.settings?.personalLists;
const seatCount = (room) => (listsOn(room) ? room.settings.djCount || 1 : 1);

/** Users holding a DJ seat. */
const seatHolders = (room) => (listsOn(room) ? room.djSeats || [] : (room.djId ? [room.djId] : []));
const holdsSeat = (room, userId) => seatHolders(room).includes(userId);

const listOf = (room, userId) => (room.lists && room.lists[userId]) || [];

/** Records that `userId`'s list changed, so the caller sends it to them (non-enumerable: never saved). */
const markListChanged = (room, userId) => {
    if (!userId) return;
    if (!Object.prototype.hasOwnProperty.call(room, 'listChanged')) {
        Object.defineProperty(room, 'listChanged', { value: new Set(), enumerable: false, configurable: true });
    }
    room.listChanged.add(userId);
};

/** The seat that plays after `turnDj`, skipping seats with an empty list; null if none has songs. */
const nextSeat = (room) => {
    const seats = room.djSeats || [];
    if (!seats.length) return null;
    const start = seats.indexOf(room.turnDj) + 1; // -1 → 0: no turn yet, start at the first seat
    for (let i = 0; i < seats.length; i++) {
        const seat = seats[(start + i) % seats.length];
        if (listOf(room, seat).length) return seat;
    }
    return null;
};

/**
 * Put the next seat's next song on deck (the `rotation` item at the end of the
 * queue), or remove it when there is none. An unchanged pick keeps the queue
 * item as it is, with any transition / analysis attached to it.
 */
const refreshOnDeck = (room) => {
    const existing = room.queue.find(item => item.rotation);
    room.queue = room.queue.filter(item => !item.rotation);
    if (!listsOn(room)) return;

    const seat = nextSeat(room);
    if (!seat) return;
    const song = listOf(room, seat)[0];
    room.queue.push(existing && existing.uid === song.uid && existing.djId === seat
        ? existing
        : { ...song, rotation: true, djId: seat });
};

/**
 * Personal lists: the DJ in control must hold a seat, so there is never a DJ
 * without a seat next to the one who took it. The exception is a DJ whose
 * seat was just stolen: they keep the controls until that song is over.
 */
const fixDj = (room) => {
    if (!listsOn(room)) return;
    const seats = room.djSeats || [];
    const finishing = !!room.steal?.victim && room.steal.victim === room.djId && room.steal.uid === room.currentVideo?.uid;
    if (!room.users.includes(room.djId) || (!seats.includes(room.djId) && !finishing)) {
        room.djId = seats[0] || null;
    }
};

/**
 * Reconcile seats with who is in the room (after joins / leaves / a settings change):
 * absent users lose their seat, extra seats beyond djCount go, and an empty
 * room of DJs gets the host (as the original single-DJ room does).
 */
const syncSeats = (room) => {
    if (!listsOn(room)) {
        room.djSeats = [];
        refreshOnDeck(room); // lists switched off: the song on deck leaves the queue
        return;
    }
    const seats = (room.djSeats || []).filter((u, i, all) => room.users.includes(u) && all.indexOf(u) === i);
    room.djSeats = seats.slice(0, seatCount(room));
    if (!room.djSeats.length && room.users.length) {
        const host = room.users.includes(room.djId) ? room.djId : room.users.includes(room.hostId) ? room.hostId : room.users[0];
        room.djSeats = [host];
    }
    fixDj(room);
    refreshOnDeck(room);
};

/** Personal lists: take a free seat. Returns whether `userId` now holds one. */
const takeFreeSeat = (room, userId) => {
    if (holdsSeat(room, userId)) return true;
    if (!room.users.includes(userId) || (room.djSeats || []).length >= seatCount(room)) return false;
    room.djSeats = [...(room.djSeats || []), userId];
    fixDj(room);
    refreshOnDeck(room);
    return true;
};

/** Personal lists: `fromId` hands their seat to `toId` (approved request). */
const handOverSeat = (room, fromId, toId) => {
    const seats = room.djSeats || [];
    const i = seats.indexOf(fromId);
    if (i < 0 || seats.includes(toId) || !room.users.includes(toId)) return false;
    room.djSeats = seats.map(u => (u === fromId ? toId : u));
    if (room.turnDj === fromId) room.turnDj = toId;
    if (room.djId === fromId) room.djId = toId;
    fixDj(room);
    refreshOnDeck(room);
    return true;
};

/** Personal lists: give up a seat (not the last one: the room would have no DJ). */
const leaveSeat = (room, userId) => {
    const seats = room.djSeats || [];
    if (!seats.includes(userId) || seats.length < 2) return false;
    room.djSeats = seats.filter(u => u !== userId);
    fixDj(room);
    refreshOnDeck(room);
    return true;
};

/**
 * A new song starts (from the queue, a mix transition or "play now").
 * `item` is the queue item it came from, if any. With personal lists a
 * rotation song leaves its owner's list and hands them the controls; in a
 * shared-queue room a pending steal winner takes over. Steal cooldowns tick.
 */
const onTrackStart = (room, item = null) => {
    if (item?.rotation && listsOn(room)) {
        const list = listOf(room, item.djId);
        room.lists[item.djId] = list.filter(song => song.uid !== item.uid);
        markListChanged(room, item.djId);
        room.turnDj = item.djId;
        if (room.users.includes(item.djId)) room.djId = item.djId;
    } else if (!listsOn(room) && room.pendingDjId && room.users.includes(room.pendingDjId)) {
        room.djId = room.pendingDjId;
    }
    room.pendingDjId = null;

    const cooldown = room.stealCooldown || {};
    for (const userId of Object.keys(cooldown)) {
        cooldown[userId] -= 1;
        if (cooldown[userId] <= 0) delete cooldown[userId];
    }
    room.stealCooldown = cooldown;
    room.steal = null;
    fixDj(room);
    refreshOnDeck(room);
};

/** What onTrackStart(room, …) changes besides the lists, for undoTrackStart. */
const beforeTrackStart = ({ djId, turnDj, pendingDjId, steal, stealCooldown }) =>
    ({ djId, turnDj, pendingDjId, steal, stealCooldown: { ...stealCooldown } });

/** Take back the start of `item`, which nobody has heard yet: it comes up next again. */
const undoTrackStart = (room, item, before) => {
    if (item.rotation && listsOn(room)) {
        const { uid, videoId, title } = item;
        room.lists = { ...room.lists, [item.djId]: [{ uid, videoId, title }, ...listOf(room, item.djId)] };
        markListChanged(room, item.djId);
        room.queue = [...room.queue.filter(other => !other.rotation), item];
    } else {
        room.queue.unshift(item);
    }
    Object.assign(room, before);
    fixDj(room);
    refreshOnDeck(room);
};

/** After the last song: nothing plays, the controls go back to a seat holder. */
const onIdle = (room) => {
    room.steal = null;
    fixDj(room);
};

// --- Personal lists ---

const MAX_LIST_ITEMS = 200;

/** Append songs ({ videoId, title }) to `userId`'s list; returns how many were added. */
const addToList = (room, userId, songs) => {
    const list = listOf(room, userId);
    const space = Math.max(0, MAX_LIST_ITEMS - list.length);
    const added = songs.slice(0, space).map(s => ({ uid: crypto.randomUUID(), videoId: s.videoId, title: s.title || s.videoId }));
    if (!added.length) return 0;
    room.lists = { ...(room.lists || {}), [userId]: [...list, ...added] };
    markListChanged(room, userId);
    refreshOnDeck(room);
    return added.length;
};

const removeFromList = (room, userId, uid) => {
    const list = listOf(room, userId);
    const next = list.filter(s => s.uid !== uid);
    if (next.length === list.length) return false;
    room.lists[userId] = next;
    markListChanged(room, userId);
    refreshOnDeck(room);
    return true;
};

const moveInList = (room, userId, uid, toIndex) => {
    const list = [...listOf(room, userId)];
    const from = list.findIndex(s => s.uid === uid);
    if (from < 0 || !Number.isInteger(toIndex)) return false;
    const to = Math.max(0, Math.min(list.length - 1, toIndex));
    if (to === from) return false;
    const [song] = list.splice(from, 1);
    list.splice(to, 0, song);
    room.lists[userId] = list;
    markListChanged(room, userId);
    refreshOnDeck(room);
    return true;
};

const clearList = (room, userId) => {
    if (!listOf(room, userId).length) return false;
    room.lists[userId] = [];
    markListChanged(room, userId);
    refreshOnDeck(room);
    return true;
};

// --- Stealing the seat ---

/**
 * `userId` tries to steal a seat during the current song.
 * Returns { ok: true, first } (first = this opened the round) or { ok: false, reason }.
 */
const placeStealBid = (room, userId, now = Date.now()) => {
    const cur = room.currentVideo;
    if (!allowsSteal(room.settings)) return { ok: false, reason: 'Stealing is off in this room' };
    if (!room.users.includes(userId)) return { ok: false, reason: 'Not in the room' };
    if (!cur || cur.kind === 'cinema') return { ok: false, reason: 'Seats can be stolen while a song plays' };
    if (holdsSeat(room, userId)) return { ok: false, reason: "You're already a DJ" };
    if (room.stealCooldown?.[userId]) return { ok: false, reason: 'You just lost your seat: wait a song or two' };

    if (!room.steal || room.steal.uid !== cur.uid) room.steal = { uid: cur.uid, bids: [], resolved: false };
    if (room.steal.resolved) return { ok: false, reason: 'Someone already stole it this song' };
    if (room.steal.bids.some(b => b.userId === userId)) return { ok: false, reason: 'Already trying' };

    room.steal.bids.push({ userId, at: now });
    return { ok: true, first: room.steal.bids.length === 1 };
};

/**
 * Draw the winner among the bidders still in the room: faster bids weigh more
 * (1, 1/2, 1/3… by order), but anyone can win. `rand` returns [0, 1).
 */
const drawWinner = (bids, rand = Math.random) => {
    if (!bids.length) return null;
    const ordered = [...bids].sort((a, b) => a.at - b.at);
    const weights = ordered.map((_, i) => 1 / (i + 1));
    let r = rand() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ordered.length; i++) {
        r -= weights[i];
        if (r < 0) return ordered[i].userId;
    }
    return ordered[ordered.length - 1].userId;
};

/** The seat a steal takes: whose turn is next (personal lists), or the one DJ. */
const stealTarget = (room) => {
    if (!listsOn(room)) return room.djId;
    const onDeck = room.queue.find(item => item.rotation);
    if (onDeck) return onDeck.djId;
    const seats = room.djSeats || [];
    if (!seats.length) return null;
    return seats[(seats.indexOf(room.turnDj) + 1) % seats.length];
};

/**
 * Close the current steal round for song `uid`.
 * Returns { winner, victim, bidders } or null (no round, a new song, nobody left).
 */
const resolveSteal = (room, uid, rand = Math.random) => {
    const steal = room.steal;
    if (!steal || steal.resolved || steal.uid !== uid || room.currentVideo?.uid !== uid) return null;
    steal.resolved = true;

    const bids = steal.bids.filter(b => room.users.includes(b.userId) && !holdsSeat(room, b.userId));
    const winner = drawWinner(bids, rand);
    if (!winner) return null;
    steal.winner = winner;

    let victim = null;
    if (listsOn(room)) {
        if ((room.djSeats || []).length < seatCount(room)) {
            room.djSeats = [...(room.djSeats || []), winner]; // a free seat: nobody loses theirs
        } else {
            victim = stealTarget(room);
            steal.victim = victim;
            room.djSeats = room.djSeats.map(u => (u === victim ? winner : u));
            if (room.turnDj === victim) room.turnDj = winner;
        }
        fixDj(room);
        refreshOnDeck(room);
    } else {
        victim = room.djId;
        room.pendingDjId = winner;
    }
    if (victim) room.stealCooldown = { ...(room.stealCooldown || {}), [victim]: STEAL_COOLDOWN_SONGS };
    return { winner, victim, bidders: bids.length };
};

module.exports = {
    STEAL_WINDOW_MS,
    STEAL_COOLDOWN_SONGS,
    MAX_LIST_ITEMS,
    listsOn,
    seatHolders,
    holdsSeat,
    listOf,
    nextSeat,
    refreshOnDeck,
    fixDj,
    syncSeats,
    takeFreeSeat,
    handOverSeat,
    leaveSeat,
    onTrackStart,
    beforeTrackStart,
    undoTrackStart,
    onIdle,
    addToList,
    removeFromList,
    moveInList,
    clearList,
    placeStealBid,
    drawWinner,
    stealTarget,
    resolveSteal
};
