const watchlistRepository = require('../repositories/watchlistRepository');
const { sanitizeCinemaRequest } = require('./roomController');

/*
 * Cinema watchlist: specific streams a user saved (registered accounts only; guests expire after a week):
 *   GET    /api/cinema/watchlist      → { items: [{ id, ...cinema_play request }] }
 *   POST   /api/cinema/watchlist      a cinema_play request, without the room → { item }
 *   DELETE /api/cinema/watchlist/:id
 */

const MAX_ITEMS = 200;

/** Identifies a stream; an episode of a season pack is a stream of its own. */
const streamKey = ({ stream, season, episode }) =>
    [stream.infoHash, stream.fileIdx ?? '', season ?? '', episode ?? ''].join(':');

const summarize = (row) => ({ id: row.id, ...row.item });

const registeredOnly = (req, res) => {
    if (!req.viewer.isGuest) return false;
    res.status(403).json({ error: 'Sign up to keep a watchlist' });
    return true;
};

const handler = (run) => async (req, res) => {
    if (registeredOnly(req, res)) return;
    try {
        await run(req, res);
    } catch (error) {
        console.error('Watchlist error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const list = handler(async (req, res) => {
    res.json({ items: (await watchlistRepository.findByUser(req.viewer.userId)).map(summarize) });
});

const add = handler(async (req, res) => {
    const item = sanitizeCinemaRequest(req.body);
    if (!item) return res.status(400).json({ error: 'Invalid stream' });
    // The plain title: "· S01E02" is added when the stream is played
    item.title = String(req.body.title || 'Untitled').trim().slice(0, 200);
    if (await watchlistRepository.countByUser(req.viewer.userId) >= MAX_ITEMS) {
        return res.status(400).json({ error: `Your list can hold up to ${MAX_ITEMS} streams` });
    }
    res.status(201).json({ item: summarize(await watchlistRepository.add(req.viewer.userId, streamKey(item), item)) });
});

const remove = handler(async (req, res) => {
    if (!await watchlistRepository.remove(req.params.id, req.viewer.userId)) {
        return res.status(404).json({ error: 'Not on your list' });
    }
    res.status(204).end();
});

module.exports = { list, add, remove };
