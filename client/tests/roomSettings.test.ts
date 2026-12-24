/// <reference types="node" />
/**
 * Unit tests for the room options helpers (no React).
 * Run with `npm test` (compiles with tsconfig.test.json, runs node:test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    DEFAULT_ROOM_SETTINGS, MAX_DJS, PALETTES, allowsCinema, allowsMix, allowsRequest, allowsSteal, allowsTracks,
    CLASSIC_COLORS, colorVars, normalizeSettings, paletteById, paletteVars,
} from '../systems/room/settings';

test('no settings is the original room', () => {
    assert.deepEqual(normalizeSettings(undefined), DEFAULT_ROOM_SETTINGS);
    assert.equal(allowsTracks(undefined), true);
    assert.equal(allowsCinema(undefined), true);
    assert.equal(allowsMix(undefined), true);
    assert.equal(allowsRequest(undefined), true);
    assert.equal(allowsSteal(undefined), false);
});

test('several DJs only with personal lists, and no lists in a films room', () => {
    assert.equal(normalizeSettings({ djCount: 3 }).djCount, 1);
    assert.equal(normalizeSettings({ personalLists: true, djCount: 3 }).djCount, 3);
    assert.equal(normalizeSettings({ personalLists: true, djCount: 50 }).djCount, MAX_DJS);
    assert.equal(normalizeSettings({ personalLists: true, djCount: 0 }).djCount, 1);
    const films = normalizeSettings({ personalLists: true, djCount: 3, content: 'movies' });
    assert.deepEqual([films.personalLists, films.djCount], [false, 1]);
});

test('only a music room can hide the video', () => {
    assert.equal(normalizeSettings({ content: 'music', hideVideo: true }).hideVideo, true);
    for (const content of ['all', 'youtube', 'movies'] as const) {
        assert.equal(normalizeSettings({ content, hideVideo: true }).hideVideo, false);
    }
});

test('a partial theme keeps the rest of the default theme', () => {
    assert.deepEqual(normalizeSettings({ theme: { palette: 'ocean' } as any }).theme, { style: 'classic', palette: 'ocean', backgroundUrl: null, decor: ['window', 'plant', 'cat'] });
});

test('content types gate songs, Cinema and DJ mix', () => {
    const gates = (['all', 'music', 'youtube', 'movies'] as const).map(content =>
        [allowsTracks({ content }), allowsCinema({ content }), allowsMix({ content })]);
    assert.deepEqual(gates, [
        [true, true, true],
        [true, false, true],
        [true, false, false],
        [false, true, false],
    ]);
});

test('seat modes', () => {
    assert.deepEqual((['request', 'steal', 'both'] as const).map(seatMode => [allowsRequest({ seatMode }), allowsSteal({ seatMode })]),
        [[true, false], [false, true], [true, true]]);
});

test('palettes: unknown ids fall back, colours become RGB channels', () => {
    assert.equal(paletteById('nope').id, 'default');
    assert.deepEqual(paletteVars(PALETTES[0]), {
        '--color-primary': '255 51 102',
        '--color-dark': '18 18 18',
        '--color-surface': '30 30 30',
    });
    assert.equal(new Set(PALETTES.map(p => p.id)).size, PALETTES.length);
});

test('a style is kept; a missing or unknown one is the original look', () => {
    assert.equal(normalizeSettings({ theme: { style: 'den' } as any }).theme.style, 'den');
    assert.equal(normalizeSettings({ theme: { style: 'christmas' } as any }).theme.style, 'christmas');
    assert.equal(normalizeSettings({ theme: { style: 'from-the-future' } as any }).theme.style, 'classic');
    assert.equal(normalizeSettings({ theme: { palette: 'gold' } as any }).theme.style, 'classic');
});

test('the classic colours are the ones global.css starts with', () => {
    const css = readFileSync('global.css', 'utf8');
    for (const [name, value] of Object.entries(colorVars(CLASSIC_COLORS))) {
        assert.ok(css.includes(`${name}: ${value};`), `${name}: ${value}`);
    }
});
