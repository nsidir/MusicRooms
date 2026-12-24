/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { paletteById } from '../systems/room/palette';
import { STYLES } from '../systems/room/settings';
import { WORLDS, WorldId, worldVars } from '../systems/room/worlds';
import { STARS } from '../systems/room/worlds/constellations';
import { BLOOM, LIGHTS, PLOTS, SEEDS, WET_MS, addHype, hypeAt } from '../systems/room/worlds/play';

const server = createRequire(`${process.cwd()}/`)('../server/services/roomPlay.js');

test('the server has the same garden, and takes every star, light and seed of the client', () => {
    assert.deepEqual([server.PLOTS, server.BLOOM, server.WET_MS, server.SEEDS], [PLOTS, BLOOM, WET_MS, [...SEEDS]]);
    assert.ok(server.parseAct({ act: 'link', a: 0, b: STARS.length - 1 }));
    assert.equal(server.parseAct({ act: 'link', a: 0, b: STARS.length }), null);
    assert.ok(server.parseAct({ act: 'light', color: LIGHTS.length - 1 }));
    assert.equal(server.parseAct({ act: 'light', color: LIGHTS.length }), null);
});

test('every world is a style with all the themed colours', () => {
    const names = Object.keys(worldVars('reef', paletteById('default')));
    for (const id of Object.keys(WORLDS) as WorldId[]) {
        assert.ok(STYLES.some(s => s.id === id));
        assert.deepEqual(Object.keys(worldVars(id, paletteById('default'))), names);
        assert.ok(Object.values(WORLDS[id].colors).every(c => /^#[0-9A-F]{6}$/i.test(c)), id);
    }
    assert.equal(worldVars('reef', paletteById('ocean'))['--color-primary'], '34 166 242');
    assert.equal(worldVars('reef', paletteById('ocean'))['--color-dark'], worldVars('reef', paletteById('default'))['--color-dark']);
});

test('stars are apart and in the scene', () => {
    for (const [i, a] of STARS.entries()) {
        assert.ok(a.x > 0.02 && a.x < 0.98 && a.y > 0.05 && a.y < 0.6, `${i}`);
        // On a phone (330 x 118) too
        for (const b of STARS.slice(i + 1)) assert.ok(Math.hypot((a.x - b.x) * 330, (a.y - b.y) * 118) > 8, `${i}`);
    }
});

test('hype adds up, calms down, and starts again after the fireworks', () => {
    let hype = { level: 0, at: 0 };
    let shows = 0;
    for (let i = 0; i < 20; i++) {
        const next = addHype(hype, 1000);
        hype = next.hype;
        if (next.full) shows += 1;
    }
    assert.equal(shows, 1);
    assert.equal(hype.level, 0);
    const once = addHype(hype, 1000).hype;
    assert.ok(hypeAt(once, 1000) > hypeAt(once, 1500));
    assert.equal(hypeAt(once, 60000), 0);
});
