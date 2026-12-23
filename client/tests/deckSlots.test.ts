/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeckSlots, slotsFor } from '../systems/sync/deckSlots';

const start: DeckSlots = { uid: 'a', deck: 0, warm: 'b', flipped: false };

test('a hard switch to the warmed-up song swaps the players, and back again', () => {
    const second = slotsFor(start, 'b', 0);
    assert.equal(second.flipped, true);
    assert.equal(slotsFor({ ...second, warm: 'c' }, 'c', 0).flipped, false);
});

test('a hard switch to any other song stays on the same player', () => {
    assert.equal(slotsFor(start, 'x', 0).flipped, false);
    assert.equal(slotsFor({ ...start, warm: undefined }, undefined, 0).flipped, false);
});

test('a mix changes the deck itself, so the players keep their places', () => {
    assert.equal(slotsFor(start, 'b', 1).flipped, false);
    assert.equal(slotsFor({ ...start, flipped: true }, 'b', 1).flipped, true);
});

test('pausing or seeking changes nothing', () => {
    assert.equal(slotsFor(start, 'a', 0), start);
});
