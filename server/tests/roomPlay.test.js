const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseAct, applyAct, PLOTS, BLOOM, WET_MS } = require('../services/roomPlay');

test('acts are known, valid, and carry only their own fields', () => {
    assert.deepEqual(parseAct({ act: 'feed', x: 0.5, extra: 1 }), { act: 'feed', x: 0.5 });
    assert.deepEqual(parseAct({ act: 'plant', plot: 0, seed: 'tulip' }), { act: 'plant', plot: 0, seed: 'tulip' });
    for (const bad of [
        null, {}, { act: 'toString' }, { act: 'constructor' }, { act: ['feed'], x: 0 }, { act: 'feed' }, { act: 'feed', x: 2 }, { act: 'feed', x: NaN },
        { act: 'link', a: 1, b: 1 }, { act: 'link', a: -1, b: 2 }, { act: 'light', color: 9 }, { act: 'light', color: '1' },
        { act: 'candle', candle: 12, spark: 0 }, { act: 'candle', candle: 0 },
        { act: 'plant', plot: PLOTS, seed: 'tulip' }, { act: 'plant', plot: 0, seed: 'weed' }, { act: 'score', score: 5 }
    ]) assert.equal(parseAct(bad), null, JSON.stringify(bad));
});

test('a bed: planted once, watered when dry, picked when in bloom', () => {
    const room = {};
    const act = (name, now) => applyAct(room, { act: name, plot: 2, seed: 'tulip' }, now);
    assert.equal(act('water', 0), false, 'nothing there');
    assert.equal(act('plant', 0), true);
    assert.equal(act('plant', 0), false, 'taken');
    let now = 1e6;
    for (let stage = 1; stage <= BLOOM; stage++) {
        assert.equal(act('harvest', now), false, 'too early');
        assert.equal(act('water', now), true);
        assert.equal(act('water', now + WET_MS - 1), false, 'still wet');
        assert.equal(room.garden.plots[2].stage, stage);
        now += WET_MS;
    }
    assert.equal(act('water', now), false, 'in bloom');
    assert.equal(act('harvest', now), true);
    assert.deepEqual(room.garden, { plots: Array(PLOTS).fill(null) });
});
