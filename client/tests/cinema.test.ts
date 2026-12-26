/// <reference types="node" />
/**
 * Cinema mode sync decisions: follower drift handling and DJ player events.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bufferedUntil, gapJump, isFilmOver } from '../systems/cinema/buffer';
import { followAction, leaderCommand, NUDGE_RATE, SEEK_THRESHOLD } from '../systems/cinema/sync';
import { autoPick, groupSubtitles, shiftVtt, SubtitleOption } from '../systems/cinema/subtitles';

test('followers stay put when in sync and while buffering', () => {
    assert.deepEqual(followAction(100.1, 100, false), { kind: 'none', rate: 1 });
    assert.deepEqual(followAction(50, 100, true), { kind: 'none', rate: 1 });
});

test('followers nudge the rate for small drift', () => {
    assert.deepEqual(followAction(101, 100, false), { kind: 'nudge', rate: 1 - NUDGE_RATE });
    assert.deepEqual(followAction(99, 100, false), { kind: 'nudge', rate: 1 + NUDGE_RATE });
});

test('followers seek when far off, never before 0', () => {
    assert.deepEqual(followAction(100 + SEEK_THRESHOLD + 1, 100, false), { kind: 'seek', to: 100, rate: 1 });
    assert.deepEqual(followAction(10, -1, false), { kind: 'seek', to: 0, rate: 1 });
});

test('DJ play / pause map to resume / pause only when the room disagrees', () => {
    assert.deepEqual(leaderCommand('playing', 42, true, 40), { kind: 'resume', position: 42 });
    assert.equal(leaderCommand('playing', 42, false, 42), null);
    assert.deepEqual(leaderCommand('paused', 42, false, 42), { kind: 'pause', position: 42 });
    assert.equal(leaderCommand('paused', 42, true, 42), null);
});

test('DJ seeks are broadcast only when they move away from the room playhead', () => {
    assert.deepEqual(leaderCommand('seeked', 600, false, 100), { kind: 'seek', position: 600 });
    assert.equal(leaderCommand('seeked', 100.5, false, 100), null);
    assert.deepEqual(leaderCommand('ended', 5000, false, 5000), { kind: 'ended' });
    assert.equal(leaderCommand('waiting', 1, false, 1), null);
});

test('the DJ mixer only sees the queue up to the first film', async () => {
    const { mixableQueue } = await import('../systems/mix/types.js');
    const song = (uid: string) => ({ uid, videoId: uid, title: uid });
    const film = { uid: 'f', videoId: 'cinema-x', title: 'Film', kind: 'cinema' as const };
    assert.deepEqual(mixableQueue([song('a'), song('b')]).map(i => i.uid), ['a', 'b']);
    assert.deepEqual(mixableQueue([song('a'), film, song('b')]).map(i => i.uid), ['a']);
    assert.deepEqual(mixableQueue([film, song('b')]), []);
});

// --- Subtitles ---

test('shiftVtt moves cue timings and clamps at zero', () => {
    const vtt = 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nAt 00:00:01.500 it says\n\n00:59.000 --> 01:00.250\nx\n';
    assert.equal(
        shiftVtt(vtt, 2),
        'WEBVTT\n\n1\n00:00:03.500 --> 00:00:05.000\nAt 00:00:01.500 it says\n\n00:01:01.000 --> 00:01:02.250\nx\n'
    );
    assert.ok(shiftVtt(vtt, -2).includes('00:00:00.000 --> 00:00:01.000'));
    assert.equal(shiftVtt(vtt, 0), vtt);
});

const opt = (id: string, lang: string, language: string): SubtitleOption =>
    ({ id, lang, language, source: 'opensubtitles', name: null, path: `/x/${id}` });

test('subtitle groups put the preferred language first, unknown last', () => {
    const options = [opt('1', 'und', 'Unknown language'), opt('2', 'gre', 'Greek'), opt('3', 'eng', 'English'), opt('4', 'eng', 'English'), opt('5', 'fre', 'French')];
    assert.deepEqual(groupSubtitles(options, 'gre').map(g => g.lang), ['gre', 'eng', 'fre', 'und']);
    assert.deepEqual(groupSubtitles(options, null).map(g => g.lang), ['eng', 'fre', 'gre', 'und']);
    assert.equal(autoPick(options, 'eng')?.id, '3');
    assert.equal(autoPick(options, null), null);
});

test('converted films: how far playback can go on from here', () => {
    const ranges = [[0, 10], [20, 35]] as const;
    assert.equal(bufferedUntil(ranges, 5), 10);
    assert.equal(bufferedUntil(ranges, 22), 35);
    assert.equal(bufferedUntil(ranges, 15), 15);
});

test('converted films: only a small gap right ahead is stepped over', () => {
    assert.equal(gapJump([[0.08, 10]], 0), 0.09);
    assert.equal(gapJump([[0, 10]], 5), null);
    assert.equal(gapJump([[20, 30]], 5), null);
    assert.equal(gapJump([], 0), null);
});

test('converted films: a stream cut short is not the end of the film', () => {
    assert.equal(isFilmOver(0, 5398, 5400), true);
    assert.equal(isFilmOver(0, 1200, 5400), false);
    // The file states more than it holds, and asking again brought nothing
    assert.equal(isFilmOver(5000, 5000.2, 5400), true);
});
