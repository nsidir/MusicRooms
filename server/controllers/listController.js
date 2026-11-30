const savedListRepository = require('../repositories/savedListRepository');
const { MAX_SAVED_LISTS, sanitizeListItems, sanitizeListName } = require('../services/listService');

/*
 * Saved song lists (registered accounts only; guests expire after a week):
 *   GET    /api/lists        → { lists: [{ id, name, items, updatedAt }] }
 *   POST   /api/lists        { name, items } → { list }
 *   PUT    /api/lists/:id    { name?, items? } → { list }
 *   DELETE /api/lists/:id
 */

const summarize = (list) => ({ id: list.id, name: list.name, items: list.items || [], updatedAt: list.updatedAt });

const registeredOnly = (req, res) => {
    if (!req.viewer.isGuest) return false;
    res.status(403).json({ error: 'Sign up to save lists to your account' });
    return true;
};

const listLists = async (req, res) => {
    if (registeredOnly(req, res)) return;
    try {
        const lists = await savedListRepository.findListsByUser(req.viewer.userId);
        res.json({ lists: lists.map(summarize) });
    } catch (error) {
        console.error('Error listing saved lists:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const createList = async (req, res) => {
    if (registeredOnly(req, res)) return;
    const name = sanitizeListName(req.body?.name);
    const items = sanitizeListItems(req.body?.items);
    if (!name) return res.status(400).json({ error: 'Give the list a name' });
    if (!items.length) return res.status(400).json({ error: 'The list is empty' });
    try {
        if (await savedListRepository.countLists(req.viewer.userId) >= MAX_SAVED_LISTS) {
            return res.status(400).json({ error: `You can save up to ${MAX_SAVED_LISTS} lists` });
        }
        const list = await savedListRepository.createList(req.viewer.userId, { name, items });
        res.status(201).json({ list: summarize(list) });
    } catch (error) {
        console.error('Error saving list:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const updateList = async (req, res) => {
    if (registeredOnly(req, res)) return;
    const data = {};
    if (req.body?.name !== undefined) {
        data.name = sanitizeListName(req.body.name);
        if (!data.name) return res.status(400).json({ error: 'Give the list a name' });
    }
    if (req.body?.items !== undefined) {
        data.items = sanitizeListItems(req.body.items);
        if (!data.items.length) return res.status(400).json({ error: 'The list is empty' });
    }
    try {
        const list = await savedListRepository.updateList(req.params.id, req.viewer.userId, data);
        if (!list) return res.status(404).json({ error: 'List not found' });
        res.json({ list: summarize(list) });
    } catch (error) {
        console.error('Error updating list:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const deleteList = async (req, res) => {
    if (registeredOnly(req, res)) return;
    try {
        const list = await savedListRepository.deleteList(req.params.id, req.viewer.userId);
        if (!list) return res.status(404).json({ error: 'List not found' });
        res.status(204).end();
    } catch (error) {
        console.error('Error deleting list:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = { listLists, createList, updateList, deleteList };
