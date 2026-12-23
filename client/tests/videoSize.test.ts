/// <reference types="node" />
/**
 * Unit tests for the room video sizing (no React).
 * Run with `npm test` (compiles with tsconfig.test.json, runs node:test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoHeight } from '../systems/room/videoSize';

test('normal: 16:9 of the width, capped at half the window', () => {
    assert.equal(videoHeight(640, 1000, 'normal'), 360);
    assert.equal(videoHeight(1600, 1000, 'normal'), 500);
});

test('normal: never squeezed below the minimum by a short window', () => {
    assert.equal(videoHeight(1600, 300, 'normal'), 220);
});

test('large: up to 80% of the window', () => {
    assert.equal(videoHeight(1600, 1000, 'large'), 800);
    assert.equal(videoHeight(1280, 1000, 'large'), 720);
});

test('fullscreen: fills the screen, letterboxed to 16:9', () => {
    assert.equal(videoHeight(1920, 1080, 'fullscreen'), 1080);
    assert.equal(videoHeight(1920, 1200, 'fullscreen'), 1080);
    assert.equal(videoHeight(1000, 1080, 'fullscreen'), 562.5);
});

test('unmeasured container falls back to the minimum height', () => {
    assert.equal(videoHeight(0, 1000, 'normal'), 220);
});
