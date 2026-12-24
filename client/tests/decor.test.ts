/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
    CATALOGUE, DecorStyle, cleanDecor, decorSections, roomDecor, shelfLayout, seasonOf, surpriseDecor, toggleDecor, windowSeason,
} from '../systems/room/decor';
import { WORLDS } from '../systems/room/worlds';

const ids = (list: { id: string }[]) => list.map(d => d.id);
const styles = Object.keys(CATALOGUE) as DecorStyle[];
const server = createRequire(`${process.cwd()}/`)('../server/services/roomDecor.js');

test('the server knows the same decorations', () => {
    assert.deepEqual(server.DECORATIONS, Object.fromEntries(styles.map(style => [style, ids(CATALOGUE[style].decorations)])));
});

test('every decoration is in the picker once, and the defaults are a room it could make', () => {
    for (const style of styles) {
        const { decorations, defaults } = CATALOGUE[style];
        assert.equal(new Set(ids(decorations)).size, decorations.length, style);
        assert.deepEqual(ids(decorSections(style).flatMap(s => s.items)).sort(), ids(decorations).sort());
        assert.deepEqual(ids(roomDecor(style, undefined)).sort(), [...defaults].sort());
    }
});

test('every picture is there', () => {
    const files = (source: string) => [...source.matchAll(/require\('(?:\.\.\/)+([^']+)'\)/g)].map(m => m[1]);
    const den = readFileSync('components/room/decorArt.ts', 'utf8');
    for (const d of CATALOGUE.den.decorations.filter(d => !['air', 'view'].includes(d.place))) assert.ok(den.includes(` ${d.id}: require(`), d.id);
    for (const file of files(den)) assert.ok(existsSync(file), file);
    for (const [style, { decorations }] of Object.entries(WORLDS)) {
        const art = files(readFileSync(`components/room/worlds/art/${style}.ts`, 'utf8'));
        for (const file of art) assert.ok(existsSync(file), file);
        for (const id of ['page', ...ids(decorations.filter(d => d.place !== 'air'))]) assert.ok(art.includes(`assets/images/worlds/${style}/${id}.webp`), `${style} ${id}`);
    }
});

test('no choice yet is the defaults; an empty one is a bare room', () => {
    assert.deepEqual(ids(roomDecor('den', undefined)), ['window', 'plant', 'cat']);
    assert.deepEqual(roomDecor('den', []), []);
    assert.deepEqual(ids(roomDecor('den', ['cat', 'dragon', 'fairy', 'ivy', 'books'])), ['books', 'cat', 'fairy']);
    assert.deepEqual(ids(roomDecor('reef', ['view-kelp', 'view-abyss', 'cat', 'whale'])), ['view-kelp', 'whale']);
});

test('picks are kept by style; a bare list is from before there were others', () => {
    assert.deepEqual(cleanDecor(['cat', 'dragon']), { den: ['cat'] });
    assert.deepEqual(cleanDecor({ reef: ['whale', 'cat'], den: [], moon: ['x'], orbit: 'ufo' }), { reef: ['whale'], den: [] });
    assert.deepEqual(cleanDecor(undefined), {});
});

test('a tap adds or removes; a view, across the top and in the air a new pick replaces the last', () => {
    assert.deepEqual(toggleDecor('den', ['cat'], 'mug'), ['cat', 'mug']);
    assert.deepEqual(toggleDecor('den', ['cat', 'mug'], 'cat'), ['mug']);
    assert.deepEqual(toggleDecor('den', ['cat', 'fairy', 'snow'], 'ivy'), ['cat', 'snow', 'ivy']);
    assert.deepEqual(toggleDecor('orbit', ['view-moon', 'ufo'], 'view-mars'), ['ufo', 'view-mars']);
    assert.deepEqual(toggleDecor('orbit', ['ufo'], 'comet'), ['ufo', 'comet']);
});

test('the window shows the season of the day, turned round in the south', () => {
    const day = (month: number) => new Date(2026, month - 1, 15);
    assert.deepEqual([12, 1, 2, 3, 5, 6, 8, 9, 11].map(m => seasonOf(day(m), 'Europe/Athens')),
        ['winter', 'winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn']);
    assert.deepEqual([12, 3, 7, 10].map(m => seasonOf(day(m), 'Australia/Sydney')), ['summer', 'autumn', 'winter', 'spring']);
    assert.equal(windowSeason('window-summer', day(1)), 'summer');
    assert.equal(windowSeason('window', day(7)), seasonOf(day(7), Intl.DateTimeFormat().resolvedOptions().timeZone));
});

test('a surprise is always a room the picker could make', () => {
    for (const style of styles) {
        for (let i = 0; i < 100; i++) {
            const picked = surpriseDecor(style);
            assert.deepEqual(ids(roomDecor(style, picked)).sort(), [...picked].sort());
            assert.ok(picked.length >= 4);
        }
        assert.ok(surpriseDecor(style, () => 0.999).every(id => ids(CATALOGUE[style].decorations).includes(id)));
    }
});

test('everything fits on the shelf, on a phone too', () => {
    for (const style of styles) {
        const all = CATALOGUE[style].decorations.filter(d => d.place === 'shelf');
        for (const width of [280, 330, 830]) {
            for (let n = 1; n <= all.length; n++) {
                const items = all.slice(0, n);
                const { scale, gap } = shelfLayout(items, width);
                const used = items.reduce((sum, d) => sum + d.width * scale, 0) + (n - 1) * gap;
                assert.ok(used <= width + 0.01, `${style}: ${n} on ${width}: ${used}`);
                assert.ok(scale > 0 && scale <= 1);
            }
        }
        assert.equal(shelfLayout(all.slice(0, 2), 830).scale, 1);
    }
});
