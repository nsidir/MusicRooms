/// <reference types="node" />
/** Launch screen: when the online/offline choice is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchSettled } from '../systems/layout/launch';

test('not settled before the network state is read', () => {
    assert.equal(launchSettled({ internet: true, server: null, networkChecked: false }), false);
    assert.equal(launchSettled({ internet: true, server: true, networkChecked: false }), false);
});

test('waits for the server when there is internet', () => {
    assert.equal(launchSettled({ internet: true, server: null, networkChecked: true }), false);
    assert.equal(launchSettled({ internet: true, server: true, networkChecked: true }), true);
    assert.equal(launchSettled({ internet: true, server: false, networkChecked: true }), true);
});

test('no internet settles at once, without waiting for the server', () => {
    assert.equal(launchSettled({ internet: false, server: null, networkChecked: true }), true);
});
