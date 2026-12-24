/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { christmasVars, flakeCount, snowflakes } from '../systems/room/christmas';
import { PALETTES, paletteVars } from '../systems/room/settings';

test('snow is spread over the page and always the same', () => {
    const flakes = snowflakes(60);
    assert.deepEqual(flakes, snowflakes(60));
    for (const [i, f] of flakes.entries()) {
        assert.ok(f.x >= i / 60 && f.x < (i + 1) / 60);
        assert.ok(f.start >= 0 && f.start < 1 && f.seconds > 0);
    }
    assert.deepEqual([flakeCount(320), flakeCount(5000)], [40, 120]);
});

test('Christmas keeps the colours of a chosen palette', () => {
    const ocean = PALETTES.find(p => p.id === 'ocean')!;
    const vars: Record<string, string> = christmasVars(ocean);
    for (const [name, value] of Object.entries(paletteVars(ocean))) assert.equal(vars[name], value);
    assert.notEqual(christmasVars(PALETTES[0])['--color-primary'], paletteVars(PALETTES[0])['--color-primary']);
});
