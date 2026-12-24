/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { paletteById } from '../systems/room/palette';
import { STYLES } from '../systems/room/settings';
import { WORLDS, WorldId, worldVars } from '../systems/room/worlds';
import { BURN_MS, CANDLES, Circle, MAX_SPARK, SPIRITS, lightCandle } from '../systems/room/worlds/circle';
import { STARS } from '../systems/room/worlds/constellations';
import { BLOOM, LIGHTS, PLOTS, SEEDS, WET_MS, addHype, hypeAt } from '../systems/room/worlds/play';

const server = createRequire(`${process.cwd()}/`)('../server/services/roomPlay.js');

test('the server has the same garden, and takes every star, light, seed and candle of the client', () => {
    assert.deepEqual([server.PLOTS, server.BLOOM, server.WET_MS, server.SEEDS], [PLOTS, BLOOM, WET_MS, [...SEEDS]]);
    assert.ok(server.parseAct({ act: 'link', a: 0, b: STARS.length - 1 }));
    assert.equal(server.parseAct({ act: 'link', a: 0, b: STARS.length }), null);
    assert.ok(server.parseAct({ act: 'light', color: LIGHTS.length - 1 }));
    assert.equal(server.parseAct({ act: 'light', color: LIGHTS.length }), null);
    assert.ok(server.parseAct({ act: 'candle', candle: CANDLES - 1, spark: MAX_SPARK }));
    assert.equal(server.parseAct({ act: 'candle', candle: CANDLES, spark: 0 }), null);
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

const seeded = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
};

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

/** Light candles one after the other, `gap` ms apart. */
const lightAll = (order: number[], gap = 100, spark = (candle: number) => candle * 7) => {
    let circle: Circle = [];
    const came: string[] = [];
    for (const [i, candle] of order.entries()) {
        const next = lightCandle(circle, candle, spark(candle), i * gap);
        circle = next.circle;
        if (next.visitor) came.push(next.visitor);
    }
    return { circle, came };
};
const inOrder = Array.from({ length: CANDLES }, (_, i) => i);

test('all twelve candles bring one spirit, the same for everyone, and go out', () => {
    assert.deepEqual(lightAll(inOrder.slice(1)).came, []);
    const { circle, came } = lightAll(inOrder);
    assert.equal(came.length, 1);
    assert.deepEqual(circle, []);
    assert.deepEqual(lightAll(inOrder, 50).came, came);
    assert.deepEqual(lightAll([0, 0, ...inOrder]).came, came, 'a burning one counts once');
    assert.deepEqual(lightAll(inOrder, BURN_MS / 10).came, [], 'the first went out before the last');
});

test('any spirit can come, and each has a picture', () => {
    const seen = new Set<string>();
    const random = seeded(5);
    for (let i = 0; i < 400; i++) seen.add(lightAll(inOrder, 100, () => Math.floor(random() * (MAX_SPARK + 1))).came[0]);
    assert.deepEqual([...seen].sort(), [...SPIRITS].sort());
    for (const id of SPIRITS) assert.ok(WORLDS.lodge.decorations.some(d => d.id === id), id);
});
