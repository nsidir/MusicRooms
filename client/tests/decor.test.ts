/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DECORATIONS, DECOR_SECTIONS, DEFAULT_DECOR, roomDecor, shelfLayout, seasonOf, surpriseDecor, toggleDecor, windowSeason } from '../systems/room/decor';

const ids = (list: { id: string }[]) => list.map(d => d.id);

test('the server knows the same decorations', () => {
    const source = readFileSync('../server/services/roomSettings.js', 'utf8');
    const list = /const DECORATIONS = \[([^\]]*)\]/.exec(source)![1];
    assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map(m => m[1]), ids(DECORATIONS));
});

test('every decoration is in the picker once and every picture is there', () => {
    assert.deepEqual(ids(DECOR_SECTIONS.flatMap(s => s.items)).sort(), ids(DECORATIONS).sort());
    const art = readFileSync('components/room/decorArt.ts', 'utf8');
    for (const d of DECORATIONS.filter(d => !['air', 'window'].includes(d.place))) assert.ok(art.includes(` ${d.id}: require(`), d.id);
    for (const [, file] of art.matchAll(/require\('\.\.\/\.\.\/([^']+)'\)/g)) assert.ok(existsSync(file), file);
});

test('no choice yet is the window, the plant and the cat; an empty one is a bare room', () => {
    assert.deepEqual(ids(roomDecor(undefined)), DEFAULT_DECOR);
    assert.deepEqual(roomDecor([]), []);
    assert.deepEqual(ids(roomDecor(['cat', 'dragon', 'fairy', 'ivy', 'books'])), ['books', 'cat', 'fairy']);
});

test('a tap adds or removes; across the top and in the air a new pick replaces the last', () => {
    assert.deepEqual(toggleDecor(['cat'], 'mug'), ['cat', 'mug']);
    assert.deepEqual(toggleDecor(['cat', 'mug'], 'cat'), ['mug']);
    assert.deepEqual(toggleDecor(['cat', 'fairy', 'snow'], 'ivy'), ['cat', 'snow', 'ivy']);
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
    for (let i = 0; i < 200; i++) {
        const picked = surpriseDecor();
        assert.deepEqual(ids(roomDecor(picked)).sort(), [...picked].sort());
        assert.ok(picked.length >= 4);
    }
    assert.ok(surpriseDecor(() => 0.999).every(id => ids(DECORATIONS).includes(id)));
});

test('everything fits on the shelf, on a phone too', () => {
    const all = DECORATIONS.filter(d => d.place === 'shelf');
    for (const width of [280, 330, 830]) {
        for (let n = 1; n <= all.length; n++) {
            const items = all.slice(0, n);
            const { scale, gap } = shelfLayout(items, width);
            const used = items.reduce((sum, d) => sum + d.width! * scale, 0) + (n - 1) * gap;
            assert.ok(used <= width + 0.01, `${n} on ${width}: ${used}`);
            assert.ok(scale > 0 && scale <= 1);
        }
    }
    assert.equal(shelfLayout(all.slice(0, 2), 830).scale, 1);
});
