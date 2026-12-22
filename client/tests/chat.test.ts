/// <reference types="node" />
/** Chat reactions and emoji picker helpers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    applyReactions, DEFAULT_QUICK_REACTIONS, pushRecent, quickReactions, reactionPills, searchEmoji
} from '../systems/chat/reactions';
import { EMOJI_CATEGORIES } from '../systems/chat/emojiData';
import { onScrolled } from '../systems/chat/stickToEnd';
import type { ChatMessage } from '../systems/chat/types';

test('reaction pills: counts, own reaction, first-use order, empty ones dropped', () => {
    const pills = reactionPills({ '🔥': ['a', 'b'], '😂': ['b'], '👍': [] }, 'a');
    assert.deepEqual(pills, [
        { emoji: '🔥', count: 2, mine: true },
        { emoji: '😂', count: 1, mine: false }
    ]);
    assert.deepEqual(reactionPills(undefined, 'a'), []);
    assert.equal(reactionPills({ '🔥': ['a'] }, null)[0].mine, false);
});

test('a reactions update replaces only that message', () => {
    const msgs: ChatMessage[] = [
        { id: '1', text: 'a', timestamp: 1 },
        { id: '2', text: 'b', timestamp: 2, reactions: { '😂': ['x'] } }
    ];
    const next = applyReactions(msgs, '2', { '🔥': ['y'] });
    assert.equal(next[0], msgs[0]);
    assert.deepEqual(next[1].reactions, { '🔥': ['y'] });
});

test('recent emoji: most recent first, unique, capped; quick row topped up with defaults', () => {
    let recent: string[] = [];
    for (const e of ['😀', '🎧', '😀']) recent = pushRecent(recent, e);
    assert.deepEqual(recent, ['😀', '🎧']);
    assert.equal(pushRecent(Array.from({ length: 30 }, (_, i) => String(i)), 'x').length, 24);
    assert.deepEqual(quickReactions(['🎧', '👍'], 4), ['🎧', '👍', '❤️', '😂']);
    assert.deepEqual(quickReactions([]), DEFAULT_QUICK_REACTIONS);
});

test('emoji search matches every word of the query, case-insensitively', () => {
    const all = EMOJI_CATEGORIES.flatMap(c => c.emojis);
    const hits = searchEmoji(all, 'Heart EYES').map(e => e[0]);
    assert.ok(hits.includes('😍'));
    assert.ok(searchEmoji(all, 'headphone').some(e => e[0] === '🎧'));
    assert.deepEqual(searchEmoji(all, '   '), []);
    assert.deepEqual(searchEmoji(all, 'zzzz-nothing'), []);
    assert.equal(new Set(searchEmoji(all, 'music').map(e => e[0])).size, searchEmoji(all, 'music').length);
});

test('emoji data: every category has unique, named emoji', () => {
    for (const c of EMOJI_CATEGORIES) {
        assert.ok(c.emojis.length > 10, c.id);
        assert.equal(new Set(c.emojis.map(e => e[0])).size, c.emojis.length, c.id);
        for (const [e, name] of c.emojis) assert.ok(e && name, `${c.id}: ${e}`);
    }
});

test('chat follows the end until the reader scrolls up, and again once they return', () => {
    const atEnd = onScrolled({ stuck: true, offset: 0 }, 1400, 600, 2000);
    assert.equal(atEnd.stuck, true);
    // Rows rendered after the scroll pushed the end away: the reader did not move
    const grown = onScrolled(atEnd, 1400, 600, 5000);
    assert.equal(grown.stuck, true);
    const up = onScrolled(grown, 1000, 600, 5000);
    assert.equal(up.stuck, false);
    // Scrolling down, but not to the end yet
    assert.equal(onScrolled(up, 3000, 600, 5000).stuck, false);
    assert.equal(onScrolled(up, 4360, 600, 5000).stuck, true);
});
