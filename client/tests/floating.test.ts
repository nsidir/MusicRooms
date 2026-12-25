import test from 'node:test';
import assert from 'node:assert/strict';
import { addFloating, FloatingMessage, holdTime, MAX_FLOATING } from '../systems/chat/floating';

const say = (id: string) => ({ id, sender: 'Ann', text: `message ${id}`, timestamp: 0 });
const ids = (list: FloatingMessage[], leaving: boolean) => list.filter(f => f.leaving === leaving).map(f => f.message.id);

test('a new message floats below the ones already there', () => {
    const list = ['a', 'b'].reduce((all, id) => addFloating(all, say(id)), [] as FloatingMessage[]);
    assert.deepEqual(ids(list, false), ['a', 'b']);
});

test('notices and repeated messages do not float', () => {
    const list = addFloating([], say('a'));
    assert.equal(addFloating(list, { ...say('b'), system: true }), list);
    assert.equal(addFloating(list, say('a')), list);
});

test('the oldest leave when there are too many', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'].reduce((all, id) => addFloating(all, say(id)), [] as FloatingMessage[]);
    assert.deepEqual(ids(list, true), ['a', 'b']);
    assert.equal(ids(list, false).length, MAX_FLOATING);
});

test('longer messages stay longer, up to a limit', () => {
    assert.ok(holdTime('a much longer message') > holdTime('hi'));
    assert.equal(holdTime('x'.repeat(5000)), holdTime('x'.repeat(1000)));
});
