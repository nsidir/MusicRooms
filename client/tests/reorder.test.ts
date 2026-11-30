/// <reference types="node" />
/**
 * Unit tests for the queue drag-to-reorder geometry (no React).
 * Run with `npm test` (compiles with tsconfig.test.json, runs node:test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropIndex, makeRoomOffset, moveItem, RowLayout } from '../systems/mix/reorder';

// Four rows; the second is taller (a transition pill above it)
const rows: RowLayout[] = [
    { y: 0, height: 60 },
    { y: 60, height: 100 },
    { y: 160, height: 60 },
    { y: 220, height: 60 },
];

test('dropIndex: a small nudge stays in place', () => {
    assert.equal(dropIndex(rows, 0, 20), 0);
    assert.equal(dropIndex(rows, 2, -20), 2);
});

test('dropIndex: past a neighbour\'s middle swaps with it', () => {
    // row 0 centre 30 → 111 passes row 1's middle (110)
    assert.equal(dropIndex(rows, 0, 81), 1);
    assert.equal(dropIndex(rows, 0, 79), 0);
    // row 3 centre 250 → 189 passes row 2's middle (190)
    assert.equal(dropIndex(rows, 3, -61), 2);
});

test('dropIndex: jumps any distance and clamps to the ends', () => {
    assert.equal(dropIndex(rows, 0, 1000), 3);
    assert.equal(dropIndex(rows, 3, -1000), 0);
    // row 1 centre 110 → 240 is past row 2 (190) but not row 3 (250)
    assert.equal(dropIndex(rows, 1, 130), 2);
    assert.equal(dropIndex(rows, 1, 141), 3);
});

test('dropIndex: unknown row stays put', () => {
    assert.equal(dropIndex(rows, 9, 100), 9);
    assert.equal(dropIndex([], 0, 100), 0);
});

test('makeRoomOffset: rows in the gap shift by the dragged height', () => {
    // dragging 0 down to 2: rows 1 and 2 move up
    assert.deepEqual([0, 1, 2, 3].map(i => makeRoomOffset(i, 0, 2, 60)), [0, -60, -60, 0]);
    // dragging 3 up to 1: rows 1 and 2 move down
    assert.deepEqual([0, 1, 2, 3].map(i => makeRoomOffset(i, 3, 1, 60)), [0, 60, 60, 0]);
    assert.deepEqual([0, 1, 2].map(i => makeRoomOffset(i, 1, 1, 60)), [0, 0, 0]);
});

test('moveItem: moves without mutating', () => {
    const items = ['a', 'b', 'c', 'd'];
    assert.deepEqual(moveItem(items, 0, 2), ['b', 'c', 'a', 'd']);
    assert.deepEqual(moveItem(items, 3, 0), ['d', 'a', 'b', 'c']);
    assert.deepEqual(items, ['a', 'b', 'c', 'd']);
});
