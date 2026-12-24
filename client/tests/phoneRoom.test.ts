/// <reference types="node" />
/** How a phone's screen is shared between the player and the chat. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPOSER, phoneRoom } from '../systems/layout/phoneRoom';

const blocks = { scene: 126, player: 280, under: [60, 64] };

test('the player and the chat fill the space, and the part above ends where something ends', () => {
    for (let space = 440; space < 900; space += 7) {
        const { top, list, sceneFits } = phoneRoom(space, blocks);
        assert.equal(top + list + COMPOSER, space);
        assert.ok(list >= 96, `${space}`);
        assert.ok(sceneFits ? [406, 466, 530].includes(top) : top === 280, `${space}: ${top}`);
    }
});

test('a small screen starts at the player, a larger one shows the scene over it', () => {
    assert.equal(phoneRoom(500, blocks).sceneFits, false);
    assert.equal(phoneRoom(630, blocks).sceneFits, true);
    // Nothing over the video: always there
    assert.equal(phoneRoom(500, { ...blocks, scene: 0 }).sceneFits, true);
});

test('with a picker open the player still fits', () => {
    for (const space of [520, 600, 700]) {
        const { picker } = phoneRoom(space, blocks);
        assert.ok(picker >= 140 && picker <= 360);
        assert.ok(blocks.player + picker + COMPOSER <= space, `${space}: ${picker}`);
    }
});

test('while typing on a small screen the messages stay readable', () => {
    assert.equal(phoneRoom(380, blocks).list, 96);
});
