const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, videoId } = require('./helpers');

const rs = require(path.join(root, 'services/roomService'));
const engine = require(path.join(root, 'services/cinema/torrentEngine'));
const subs = require(path.join(root, 'services/cinema/subtitles'));

// --- Queue reordering ---

test('moveInQueue moves an item by uid and clamps the target', async () => {
    await rs.createRoom('move-room', 'dj', 'Room', 'default');
    for (let i = 0; i < 4; i++) await rs.addToQueue('move-room', videoId());
    const before = (await rs.getRoom('move-room')).queue.map(i => i.uid);

    let room = await rs.moveInQueue('move-room', before[3], 0);
    assert.deepEqual(room.queue.map(i => i.uid), [before[3], before[0], before[1], before[2]]);

    room = await rs.moveInQueue('move-room', before[3], 99);
    assert.deepEqual(room.queue.map(i => i.uid), before);

    assert.equal(await rs.moveInQueue('move-room', before[0], 0), null, 'no-op move');
    assert.equal(await rs.moveInQueue('move-room', 'missing', 1), null);
    assert.equal(await rs.moveInQueue('move-room', before[0], '1'), null);
});

test('clearQueue empties the queue but keeps the song on deck from a DJ list', async () => {
    await rs.createRoom('clear-room', 'dj', 'Room', 'default');
    for (let i = 0; i < 3; i++) await rs.addToQueue('clear-room', videoId());
    let room = await rs.clearQueue('clear-room');
    assert.deepEqual(room.queue, []);
    assert.equal(await rs.clearQueue('clear-room'), null, 'nothing to clear');

    await rs.addToQueue('clear-room', videoId());
    room = await rs.getRoom('clear-room');
    room.queue.unshift({ uid: 'deck', videoId: videoId(), title: 'On deck', rotation: true });
    await rs.saveRoom('clear-room', room);
    room = await rs.clearQueue('clear-room');
    assert.deepEqual(room.queue.map(i => i.uid), ['deck']);
    assert.equal(await rs.clearQueue('missing-room'), null);
});

// --- Subtitles ---

test('pickSubtitles matches the video, skips other episodes, ranks by name', () => {
    const files = [
        { name: 'Show/Show.S01E01.mkv', length: 1e9 },
        { name: 'Show/Show.S01E02.mkv', length: 1e9 },
        { name: 'Show/Subs/Show.S01E02.English.srt', length: 5e4 },
        { name: 'Show/Show.S01E02.srt', length: 5e4 },
        { name: 'Show/Show.S01E01.srt', length: 5e4 },
        { name: 'Show/readme.txt', length: 10 },
    ];
    assert.deepEqual(engine.pickSubtitles(files, 1, 1, 2).map(s => s.idx), [3, 2]);

    const film = [
        { name: 'Film (1990)/Film.1990.1080p.mp4', length: 2e9 },
        { name: 'Film (1990)/Subs/2_English.srt', length: 6e4 },
        { name: 'Film (1990)/Subs/3_Spanish.srt', length: 6e4 },
    ];
    assert.deepEqual(engine.pickSubtitles(film, 0).map(s => s.idx), [1, 2]);
});

test('toVtt converts SubRip and passes WebVTT through', () => {
    const srt = '﻿1\r\n00:00:01,500 --> 0:00:03,25 X1:10 Y1:20\r\nHello\r\n\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nWorld\r\n';
    assert.equal(subs.toVtt(srt), 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.250\nHello\n\n2\n00:00:04.000 --> 00:00:05.000\nWorld\n');
    assert.equal(subs.toVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n');
});

test('decodeSubtitle falls back to Windows-1252 for non-UTF-8 files', () => {
    assert.equal(subs.decodeSubtitle(Buffer.from('caf\xe9\r\n', 'latin1')), 'café\n');
    assert.equal(subs.decodeSubtitle(Buffer.from('﻿café', 'utf8')), 'café');
});

test('subtitle languages from addon codes and file names', () => {
    assert.equal(subs.languageName('eng'), 'English');
    assert.equal(subs.languageName('pob'), 'Portuguese (Brazil)');
    assert.equal(subs.languageFromFilename('Subs/2_English.srt'), 'eng');
    assert.equal(subs.languageFromFilename('Movie.2019.1080p.fr.srt'), 'fre');
    assert.equal(subs.languageFromFilename('Movie.2019.1080p.srt'), null);
});

test('rankAddonSubtitles prefers the matching release and caps each language', () => {
    const list = [
        { id: '1', lang: 'eng', url: 'https://x/1', movieReleaseName: 'Show.S02E03.720p.HDTV.x264-OTHER' },
        { id: '2', lang: 'eng', url: 'https://x/2', movieReleaseName: 'Show.S02E03.1080p.AMZN.WEB-DL.DDP2.0.H.264-Kitsune' },
        { id: '3', lang: 'eng', url: 'http://insecure/3' },
        ...Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, lang: 'gre', url: `https://x/g${i}` })),
    ];
    const ranked = subs.rankAddonSubtitles(list, 'Show S02E03 REPACK 1080p AMZN WEB-DL DDP2 0 H 264-Kitsune.mkv');
    assert.deepEqual(ranked.filter(s => s.lang === 'eng').map(s => s.id), ['2', '1']);
    assert.equal(ranked.filter(s => s.lang === 'gre').length, 8);
});
