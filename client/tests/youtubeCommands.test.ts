/// <reference types="node" />
/** The command listener injected into the native YouTube player's page. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YOUTUBE_COMMANDS_SCRIPT } from '../systems/sync/youtubeCommands';

type Listener = (event: { data: string }) => void;

/** Runs the script in a fake page; returns how to post messages and what the player received. */
const page = () => {
    const calls: string[] = [];
    const listeners: Record<'window' | 'document', Listener[]> = { window: [], document: [] };
    const target = (name: 'window' | 'document') => ({ addEventListener: (_type: string, fn: Listener) => listeners[name].push(fn) });
    const player = {
        playVideo: () => calls.push('play'),
        pauseVideo: () => calls.push('pause'),
        mute: () => calls.push('mute'),
        unMute: () => calls.push('unmute'),
        setVolume: (v: number) => calls.push(`volume ${v}`),
        setPlaybackRate: (r: number) => calls.push(`rate ${r}`),
    };
    const window: any = { ...target('window'), player };
    const document = target('document');
    const run = () => new Function('window', 'document', YOUTUBE_COMMANDS_SCRIPT)(window, document);
    run();
    const post = (on: 'window' | 'document', data: unknown) =>
        listeners[on].forEach(fn => fn({ data: typeof data === 'string' ? data : JSON.stringify(data) }));
    return { calls, post, run, window, listeners };
};

test('runs the library\'s JSON commands on the player', () => {
    const p = page();
    p.post('document', { eventName: 'setVolume', meta: { volume: 40 } });
    p.post('document', { eventName: 'pauseVideo', meta: {} });
    p.post('document', { eventName: 'playVideo', meta: {} });
    p.post('document', { eventName: 'muteVideo', meta: {} });
    p.post('document', { eventName: 'unMuteVideo', meta: {} });
    p.post('document', { eventName: 'setPlaybackRate', meta: { playbackRate: 1.5 } });
    assert.deepEqual(p.calls, ['volume 40', 'pause', 'play', 'mute', 'unmute', 'rate 1.5']);
});

test('hears iOS messages on window too', () => {
    const p = page();
    p.post('window', { eventName: 'setVolume', meta: { volume: 70 } });
    assert.deepEqual(p.calls, ['volume 70']);
});

test('ignores non-JSON, unknown commands, and messages before the player exists', () => {
    const p = page();
    p.post('document', 'playVideo');
    p.post('document', { eventName: 'seekTo', meta: {} });
    const player = p.window.player;
    p.window.player = undefined;
    p.post('document', { eventName: 'playVideo', meta: {} });
    p.window.player = player;
    assert.deepEqual(p.calls, []);
});

test('injecting twice does not double the commands', () => {
    const p = page();
    p.run();
    assert.equal(p.listeners.document.length, 1);
});
