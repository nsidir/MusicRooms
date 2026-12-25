// Which films need their sound converted for browsers, and what players are told.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conversionFor } = require('../services/cinema/audioConverter');

const h264 = { index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', level: 41 };
const audio = (index, codec_name, isDefault = 0) => ({ index, codec_type: 'audio', codec_name, disposition: { default: isDefault } });
const film = (...streams) => ({ streams, format: { duration: '5400.5' } });

test('Dolby and DTS sound is converted', () => {
    for (const codec of ['ac3', 'eac3', 'truehd', 'dts']) {
        const conversion = conversionFor(film(h264, audio(1, codec)));
        assert.equal(conversion.audioIdx, 1, codec);
        assert.equal(conversion.duration, 5400.5);
        assert.equal(conversion.mime, 'video/mp4; codecs="avc1.640029, mp4a.40.2"');
    }
});

test('sound browsers can play is left alone', () => {
    for (const codec of ['aac', 'mp3', 'opus', 'vorbis', 'flac']) {
        assert.equal(conversionFor(film(h264, audio(1, codec))), null, codec);
    }
});

test('the main soundtrack decides, not a commentary in another format', () => {
    assert.equal(conversionFor(film(h264, audio(1, 'aac'), audio(2, 'eac3', 1))).audioIdx, 2);
    assert.equal(conversionFor(film(h264, audio(1, 'aac', 1), audio(2, 'ac3'))), null);
});

test('films without sound, length or a video browsers know play as they are', () => {
    assert.equal(conversionFor(film(h264)), null);
    assert.equal(conversionFor({ streams: [h264, audio(1, 'ac3')], format: {} }), null);
    assert.equal(conversionFor(film({ ...h264, codec_name: 'mpeg4' }, audio(1, 'ac3'))), null);
});

test('a cover picture is not mistaken for the film', () => {
    const cover = { index: 0, codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } };
    assert.match(conversionFor(film(cover, { ...h264, index: 1 }, audio(2, 'ac3'))).mime, /avc1/);
});
