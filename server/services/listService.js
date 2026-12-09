/*
 * Song lists: the personal list each listener builds in a room (Redis, lives
 * with the room) and the lists they save to their account (PostgreSQL).
 * A list item: { uid, videoId, title } in a room; { videoId, title } saved.
 */

const MAX_LIST_ITEMS = 200;
const MAX_SAVED_LISTS = 50;

const isVideoId = (v) => typeof v === 'string' && /^[\w-]{11}$/.test(v);

/** Items from untrusted input: valid YouTube ids with a title, at most MAX_LIST_ITEMS. */
const sanitizeListItems = (items) => {
    if (!Array.isArray(items)) return [];
    return items
        .filter(item => item && isVideoId(item.videoId))
        .slice(0, MAX_LIST_ITEMS)
        .map(item => ({
            videoId: item.videoId,
            title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 200) : item.videoId
        }));
};

const sanitizeListName = (name) => (typeof name === 'string' ? name.trim().slice(0, 100) : '');

/** The saved lists of a profile as `viewerId` may see them: everything for the owner, else only public ones. */
const visibleLists = (lists, ownerId, viewerId) => (viewerId === ownerId ? lists : lists.filter(list => list.isPublic));

module.exports = { MAX_LIST_ITEMS, MAX_SAVED_LISTS, isVideoId, sanitizeListItems, sanitizeListName, visibleLists };
