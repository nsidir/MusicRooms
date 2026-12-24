/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { paletteById } from '../systems/room/palette';
import { STYLES } from '../systems/room/settings';
import { WORLDS, WorldId, worldVars } from '../systems/room/worlds';
import { Link, STARS, constellations } from '../systems/room/worlds/constellations';
import { CATCH_Y, GAME_SECONDS, Game, newGame, step } from '../systems/room/worlds/noteGame';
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

/** A whole game, with a player that is always at `aim`. */
const playAll = (aim: (game: Game) => number, random: () => number) => {
    let game = newGame();
    let steps = 0;
    while (game.left > 0) {
        game = step(game, 1 / 60, aim(game), 0.06, random);
        assert.ok(++steps < 60 * GAME_SECONDS + 5);
    }
    return game.score;
};
const seeded = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
};

test('the note game: catching scores, bugs cost, and nobody can beat what the server takes', () => {
    const next = (game: Game) => game.drops.filter(d => d.kind !== 'bug' && d.y < CATCH_Y).sort((a, b) => b.y - a.y)[0]?.x ?? 0.5;
    for (let seed = 1; seed < 40; seed++) {
        const score = playAll(next, seeded(seed));
        assert.ok(score > 300, `${score}`);
        assert.ok(server.parseAct({ act: 'score', score }), `${score}`);
    }
    // Every drop a star, all caught
    assert.ok(server.parseAct({ act: 'score', score: playAll(() => 0.05, () => 0) }));
    // Every drop a bug: never under zero
    assert.equal(playAll(() => 0.23, () => 0.2), 0);
});

test('stars are apart and in the scene; five joined ones get a name, the same for everyone', () => {
    for (const [i, a] of STARS.entries()) {
        assert.ok(a.x > 0.02 && a.x < 0.98 && a.y > 0.05 && a.y < 0.6, `${i}`);
        // On a phone (330 x 118) too
        for (const b of STARS.slice(i + 1)) assert.ok(Math.hypot((a.x - b.x) * 330, (a.y - b.y) * 118) > 8, `${i}`);
    }
    const four: Link[] = [[0, 1], [1, 2], [2, 3]];
    assert.deepEqual(constellations(four), []);
    const [five] = constellations([...four, [3, 9]]);
    assert.deepEqual(five.stars, [0, 1, 2, 3, 9]);
    assert.equal(constellations([[3, 9], [2, 3], [0, 1], [1, 2]])[0].name, five.name);
    assert.equal(constellations([...four, [3, 9], [10, 11], [11, 12], [12, 13], [13, 14]]).length, 2);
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
