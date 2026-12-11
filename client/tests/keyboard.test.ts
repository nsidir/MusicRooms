/// <reference types="node" />
/** Room for the on-screen keyboard. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyboardPadding } from '../systems/layout/keyboard';

test('keyboardPadding: Android pads by the reported height', () => {
    assert.equal(keyboardPadding('android', 300, 48), 300);
    assert.equal(keyboardPadding('android', 0, 48), 0);
});

test('keyboardPadding: iOS leaves out the safe area already padded', () => {
    assert.equal(keyboardPadding('ios', 336, 34), 302);
    assert.equal(keyboardPadding('ios', 0, 34), 0);
});
