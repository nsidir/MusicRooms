/// <reference types="node" />
/** The native YouTube player's page scripts and pacing (systems/sync/youtubeEmbed). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    EMBED_AD, EMBED_BRIDGE_SCRIPT, EMBED_NO_ADS_SCRIPT, EMBED_PAGE_URL, EMBED_REPLY, EmbedPacing, INITIAL_SEEK_LEAD_S,
    MAX_SEEK_LEAD_S, embedCommand, embedPageUrl, embedQuery, enforcement, parksInBackground
} from '../systems/sync/youtubeEmbed';

/** Runs the bridge in a fake player page; returns what the player was asked and what the page posted. */
const bridgePage = () => {
    const calls: string[] = [];
    const posted: any[] = [];
    let rate = 1;
    const player = {
        playVideo: () => calls.push('play'),
        pauseVideo: () => calls.push('pause'),
        mute: () => calls.push('mute'),
        unMute: () => calls.push('unmute'),
        setVolume: (v: number) => calls.push(`volume ${v}`),
        seekTo: (s: number, ahead: boolean) => calls.push(`seek ${s} ${ahead}`),
        getAvailablePlaybackRates: () => [0.5, 1, 1.25, 1.5],
        getPlaybackRate: () => rate,
        setPlaybackRate: (r: number) => { rate = r; calls.push(`rate ${r}`); },
        loadVideoById: (id: string) => calls.push(`load ${id}`),
        cueVideoById: (id: string) => calls.push(`cue ${id}`),
        getCurrentTime: () => 42.5,
        getDuration: () => 200,
    };
    const window: any = { player, ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) } };
    const exec = (js: string) => new Function('window', js)(window);
    exec(EMBED_BRIDGE_SCRIPT);
    return { calls, posted, exec, window };
};

test('the page URL carries the video and whether YouTube shows its controls', () => {
    const url = embedPageUrl('abc_123-XY', true);
    assert.ok(url.startsWith(`${EMBED_PAGE_URL}?data=`));
    const data = JSON.parse(new URL(url).searchParams.get('data') as string);
    assert.equal(data.videoId_s, 'abc_123-XY');
    assert.equal(data.controls_s, 1);
    assert.equal(JSON.parse(new URL(embedPageUrl('x', false)).searchParams.get('data') as string).controls_s, 0);
});

test('bridge commands reach the player', () => {
    const p = bridgePage();
    p.exec(embedCommand('pause'));
    p.exec(embedCommand('play'));
    p.exec(embedCommand('seek', 12.5));
    p.exec(embedCommand('load', 'vid1'));
    p.exec(embedCommand('cue', 'vid2'));
    assert.deepEqual(p.calls, ['pause', 'play', 'seek 12.5 true', 'load vid1', 'cue vid2']);
});

test('volume mutes at 0 and unmutes above', () => {
    const p = bridgePage();
    p.exec(embedCommand('volume', 0));
    p.exec(embedCommand('volume', 60));
    assert.deepEqual(p.calls, ['volume 0', 'mute', 'volume 60', 'unmute']);
});

test('playback rate goes to the nearest one YouTube offers, only when it changes', () => {
    const p = bridgePage();
    p.exec(embedCommand('rate', 1.3));
    p.exec(embedCommand('rate', 1.2));
    p.exec(embedCommand('rate', 1.03));
    assert.deepEqual(p.calls, ['rate 1.25', 'rate 1']);
});

test('queries are answered with their id', () => {
    const p = bridgePage();
    p.exec(embedQuery(7, 'time'));
    p.exec(embedQuery(8, 'duration'));
    assert.deepEqual(p.posted, [
        { eventType: EMBED_REPLY, data: { id: 7, value: 42.5 } },
        { eventType: EMBED_REPLY, data: { id: 8, value: 200 } },
    ]);
});

test('before the player exists commands do nothing and queries answer null', () => {
    const p = bridgePage();
    const player = p.window.player;
    p.window.player = undefined;
    p.exec(embedCommand('play'));
    p.exec(embedQuery(1, 'time'));
    p.window.player = player;
    assert.deepEqual(p.calls, []);
    assert.deepEqual(p.posted, [{ eventType: EMBED_REPLY, data: { id: 1, value: null } }]);
});

test('defining the bridge again keeps the first one', () => {
    const p = bridgePage();
    const first = p.window.__musicRooms;
    p.exec(EMBED_BRIDGE_SCRIPT);
    assert.equal(p.window.__musicRooms, first);
});

test('commands are safe to inject before the bridge is defined', () => {
    const window: any = {};
    assert.doesNotThrow(() => new Function('window', embedCommand('play'))(window));
});

/** Runs the no-ads script in a fake frame of `hostname`. */
const adsFrame = (hostname: string) => {
    const timers: (() => void)[] = [];
    const posted: any[] = [];
    const JSONCopy = { parse: JSON.parse, stringify: JSON.stringify };
    class FakeResponse {
        constructor(private body: unknown) { }
        json() { return Promise.resolve(this.body); }
    }
    const player: any = { className: 'html5-video-player', querySelector: () => video };
    const video: any = { duration: 15, currentTime: 2 };
    let skip: any = null;
    const document = {
        querySelector: (selector: string) => (selector === '.html5-video-player' ? player : selector.includes('skip') ? skip : null),
    };
    const window: any = { ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) } };
    window.Response = FakeResponse;
    new Function('window', 'location', 'document', 'JSON', 'Response', 'setInterval', EMBED_NO_ADS_SCRIPT)(
        window, { hostname }, document, JSONCopy, FakeResponse, (fn: () => void) => timers.push(fn)
    );
    return {
        JSON: JSONCopy, Response: FakeResponse, player, video, posted, window,
        setSkip: (b: any) => { skip = b; },
        tick: () => timers.forEach(t => t()),
    };
};

test('ads are stripped from YouTube\'s player data', async () => {
    const f = adsFrame('www.youtube.com');
    const parsed = f.JSON.parse(JSON.stringify({
        streamingData: { formats: [] }, adPlacements: [1], playerAds: [2], adSlots: [3],
        playerResponse: { adPlacements: [4], videoDetails: {} },
    }));
    assert.deepEqual(parsed, { streamingData: { formats: [] }, playerResponse: { videoDetails: {} } });
    assert.deepEqual(f.JSON.parse('[1,2]'), [1, 2]);
    assert.equal(f.JSON.parse('"text"'), 'text');
    const fetched = await new f.Response({ adSlots: [], ok: true }).json();
    assert.deepEqual(fetched, { ok: true });
});

test('an ad that plays anyway is skipped and reported while it shows', () => {
    const f = adsFrame('www.youtube.com');
    f.tick();
    assert.deepEqual(f.posted, []);
    f.player.className = 'html5-video-player ad-showing playing-mode';
    const clicks: string[] = [];
    f.setSkip({ click: () => clicks.push('skip') });
    f.tick();
    assert.deepEqual(f.posted, [{ eventType: EMBED_AD, data: true }]);
    assert.deepEqual(clicks, ['skip']);
    assert.equal(f.video.currentTime, 15);
    f.tick();
    assert.equal(f.posted.length, 1); // reported once
    f.player.className = 'html5-video-player playing-mode';
    f.tick();
    assert.deepEqual(f.posted[1], { eventType: EMBED_AD, data: false });
});

test('the no-ads script leaves other frames alone', () => {
    const f = adsFrame('lonelycpp.github.io');
    assert.deepEqual(f.JSON.parse('{"adPlacements":[1]}'), { adPlacements: [1] });
    f.player.className = 'html5-video-player ad-showing';
    f.tick();
    assert.deepEqual(f.posted, []);
    assert.equal(adsFrame('www.youtube-nocookie.com').JSON.parse('{"adSlots":[1]}').adSlots, undefined);
    assert.equal(adsFrame('m.youtube.com.evil.example').JSON.parse('{"adSlots":[1]}').adSlots?.length, 1);
});

test('a held deck is put back to the room\'s play / pause', () => {
    assert.equal(enforcement(true, 'paused'), 'play');
    assert.equal(enforcement(true, 'cued'), 'play');
    assert.equal(enforcement(true, 'unstarted'), 'play');
    assert.equal(enforcement(true, 'playing'), null);
    assert.equal(enforcement(true, 'buffering'), null);
    assert.equal(enforcement(true, 'ended'), null);
    assert.equal(enforcement(false, 'playing'), 'pause');
    assert.equal(enforcement(false, 'buffering'), 'pause');
    assert.equal(enforcement(false, 'paused'), null);
});

test('drift is only checked once the player plays steadily', () => {
    const p = new EmbedPacing();
    assert.equal(p.steady(10_000), false); // unstarted
    p.onState('buffering', 10_000);
    assert.equal(p.steady(10_500), false);
    p.onState('playing', 11_000);
    assert.equal(p.steady(11_500), false); // just started
    assert.equal(p.steady(12_000), true);
    p.onState('paused', 13_000);
    assert.equal(p.steady(14_000), false);
});

test('after a seek, drift waits until it has buffered and played a moment', () => {
    const p = new EmbedPacing();
    p.onState('playing', 0);
    p.onSeek(5_000);
    assert.equal(p.steady(5_500), false); // seek may not have started buffering yet
    p.onState('buffering', 5_200);
    assert.equal(p.steady(9_000), false); // still buffering: no seek storm
    p.onState('playing', 9_000);
    assert.equal(p.steady(9_500), false);
    assert.equal(p.steady(10_000), true);
});

test('a seek inside the buffer (no state change) is trusted after a moment', () => {
    const p = new EmbedPacing();
    p.onState('playing', 0);
    p.onSeek(5_000);
    assert.equal(p.steady(6_000), false);
    assert.equal(p.steady(6_500), true);
});

test('an ad holds drift checks', () => {
    const p = new EmbedPacing();
    p.onState('playing', 0);
    p.ad = true;
    assert.equal(p.steady(10_000), false);
    p.ad = false;
    assert.equal(p.steady(10_000), true);
});

test('seeks are led by about as long as they take to resume', () => {
    const p = new EmbedPacing();
    assert.equal(p.lead, INITIAL_SEEK_LEAD_S);
    p.onState('playing', 0);
    p.onSeek(1_000);
    p.onState('buffering', 1_100);
    p.onState('playing', 3_500); // took 2.5 s
    assert.equal(p.lead, (INITIAL_SEEK_LEAD_S + 2.5) / 2);
    // A gap far longer than a seek (paused meanwhile) isn't counted
    p.onSeek(10_000);
    p.onState('paused', 10_100);
    p.onState('playing', 60_000);
    assert.equal(p.lead, (INITIAL_SEEK_LEAD_S + 2.5) / 2);
    // Never more than the cap
    for (let i = 0; i < 10; i++) {
        const at = 100_000 + i * 10_000;
        p.onSeek(at);
        p.onState('buffering', at + 1);
        p.onState('playing', at + 5_900);
    }
    assert.ok(p.lead <= MAX_SEEK_LEAD_S);
});

test('a fresh page starts unknown but keeps the measured lead', () => {
    const p = new EmbedPacing();
    p.onState('playing', 0);
    p.onSeek(1_000);
    p.onState('buffering', 1_001);
    p.onState('playing', 2_000);
    const lead = p.lead;
    p.ad = true;
    p.reset();
    assert.equal(p.state, 'unstarted');
    assert.equal(p.ad, false);
    assert.equal(p.lead, lead);
});

test('in the background only a player you hear plays on, with background playback on', () => {
    // In the app: every player plays
    assert.equal(parksInBackground(true, false, 0), false);
    assert.equal(parksInBackground(true, true, 80), false);
    // Background playback on: the one you hear plays on; muted pictures (the
    // audio engine plays the song) and silent decks pause
    assert.equal(parksInBackground(false, true, 80), false);
    assert.equal(parksInBackground(false, true, 0), true);
    // Background playback off: all pause
    assert.equal(parksInBackground(false, false, 80), true);
});
