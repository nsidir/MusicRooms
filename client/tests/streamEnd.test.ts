import test from 'node:test';
import assert from 'node:assert/strict';
import { isTrackEnd } from '../systems/stream/end';

test('an end at the room playhead is a track end', () => {
    assert.equal(isTrackEnd(212.8, 213), true);
    assert.equal(isTrackEnd(215, 213), true);
});

test('an end just after the song started is not a track end', () => {
    assert.equal(isTrackEnd(0.4, 213), false);
    assert.equal(isTrackEnd(30, 213), false);
});

test('an end with no known duration is not a track end', () => {
    assert.equal(isTrackEnd(10, 0), false);
    assert.equal(isTrackEnd(10, NaN), false);
});
