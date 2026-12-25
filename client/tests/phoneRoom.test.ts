/// <reference types="node" />
/** How a phone's screen is shared between the player, the song box and the chat. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPOSER, GRIP, phoneRoom, sceneOffset, settleChat } from '../systems/layout/phoneRoom';

const blocks = { scene: 126, player: 280, under: [60, 62], box: 62 };

test('until it is sized, the part above the chat ends where a block ends', () => {
    for (let space = 520; space < 900; space += 7) {
        const { chat } = phoneRoom(space, blocks, null);
        const top = space - blocks.box - chat;
        assert.ok([280, 340, 402, 406, 466, 528].includes(top), `${space}: ${top}`);
        assert.ok(chat >= GRIP + COMPOSER + 72, `${space}: ${chat}`);
    }
});

test('however far the chat is dragged, the player stays whole and the grip in reach', () => {
    for (let space = 520; space < 900; space += 7) {
        for (const wanted of [-500, 0, 100, 300, 5000]) {
            const { chat } = phoneRoom(space, blocks, wanted);
            assert.ok(chat >= GRIP);
            assert.ok(blocks.player + blocks.box + chat <= space, `${space}, ${wanted}: ${chat}`);
        }
    }
});

test('over the keyboard the message box and some messages stay', () => {
    for (const space of [200, 260, 300]) {
        const { chat } = phoneRoom(space, { ...blocks, box: 0 }, 5000);
        assert.ok(chat >= GRIP + COMPOSER + 72 && chat <= space);
    }
});

test('a picker leaves the player whole', () => {
    for (const space of [520, 600, 700]) {
        const { picking, picker } = phoneRoom(space, { ...blocks, box: 0 }, null);
        assert.ok(picker >= 140);
        assert.ok(blocks.player + picking <= space, `${space}: ${picking}`);
    }
});

test('results never take the song box off the screen', () => {
    for (const space of [150, 300, 520, 900]) {
        assert.ok(phoneRoom(space, blocks, null).results + blocks.box <= space);
    }
});

test('the scene shows whole or not at all', () => {
    assert.equal(sceneOffset(500, 126, 280), 0);
    assert.equal(sceneOffset(406, 126, 280), 0);
    assert.equal(sceneOffset(405, 126, 280), 126);
    assert.equal(sceneOffset(100, 126, 280), 126);
});

test('let go, the chat rests without half a message box', () => {
    assert.equal(settleChat(40), GRIP);
    assert.equal(settleChat(75), GRIP + COMPOSER);
    assert.equal(settleChat(180), 180);
});
