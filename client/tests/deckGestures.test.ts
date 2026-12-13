/// <reference types="node" />
/** Where the DJ's double-tap / hold on the picture takes the room (systems/sync/deckGestures). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAST_RATE, SEEK_STEP_S, fastForwardAhead, seekTarget } from '../systems/sync/deckGestures';

test('a seek moves the room from where it is now', () => {
    assert.equal(seekTarget(42, SEEK_STEP_S, 200), 52);
    assert.equal(seekTarget(42, -SEEK_STEP_S, 200), 32);
    assert.equal(seekTarget(42, 3 * SEEK_STEP_S, null), 72);
});

test('a seek stays inside the track', () => {
    assert.equal(seekTarget(4, -SEEK_STEP_S, 200), 0);
    assert.equal(seekTarget(195, SEEK_STEP_S, 200), 199); // its last second: the track ends by itself
    assert.equal(seekTarget(195, SEEK_STEP_S, null), 205); // length unknown
});

test('a held fast-forward gains what 2× covers beyond normal play', () => {
    assert.equal(FAST_RATE, 2);
    assert.equal(fastForwardAhead(0), 0);
    assert.equal(fastForwardAhead(3000), 3);
    assert.equal(fastForwardAhead(-50), 0);
});
