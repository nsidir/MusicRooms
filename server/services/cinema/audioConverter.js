// Sound for films whose soundtrack browsers can't decode.
//
// Many releases carry Dolby (AC-3, E-AC-3, TrueHD) or DTS audio. A browser
// plays such a file's picture and silently leaves the sound out, so these
// films are repackaged by ffmpeg while they stream: the picture is copied as
// it is and only the sound is converted, to stereo AAC. The result is
// fragmented MP4 that starts anywhere in the film; the web player feeds it to
// a MediaSource (client/systems/cinema/convertedStream.ts).

const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);

const PROBE_TIMEOUT_MS = 25_000;
/** Added to every timestamp, because sound starting just before 0 can't be stored; players subtract it. */
const TS_OFFSET = 10;

const BROWSER_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);

// The files come from strangers: only open real video containers, not e.g. a
// playlist named .mkv that points at addresses inside the server's network
const INPUT_GUARD = [
    '-protocol_whitelist', 'http,tcp',
    '-format_whitelist', 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,mpegts,mpeg',
];

const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
const H264_PROFILES = { 'Constrained Baseline': 0x42, Baseline: 0x42, Main: 0x4d, High: 0x64, 'High 10': 0x6e };

/** The codec name browsers know a video stream by, or null when it can't go into the MP4. */
const videoCodec = (v) => {
    if (v.codec_name === 'h264') return `avc1.${hex2(H264_PROFILES[v.profile] ?? 0x64)}00${hex2(v.level > 0 ? v.level : 40)}`;
    if (v.codec_name === 'hevc') return `hev1.${v.profile === 'Main 10' ? '2.4' : '1.6'}.L${v.level > 0 ? v.level : 153}.B0`;
    return null;
};

/**
 * From ffprobe's output: what a player needs to play the converted stream, or
 * null when the film's own sound plays in browsers (or it can't be converted).
 */
const conversionFor = ({ streams = [], format = {} }) => {
    const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const sound = streams.filter((s) => s.codec_type === 'audio');
    const main = sound.find((s) => s.disposition?.default) ?? sound[0];
    const duration = Number(format.duration);
    if (!video || !main || BROWSER_AUDIO.has(main.codec_name) || !(duration > 0)) return null;

    const codec = videoCodec(video);
    if (!codec) return null;
    return { audioIdx: main.index, duration, tsOffset: TS_OFFSET, mime: `video/mp4; codecs="${codec}, mp4a.40.2"` };
};

/** Looks at the film at `url`; null = play it as it is. */
const probe = async (url) => {
    try {
        const { stdout } = await run('ffprobe', [
            '-v', 'error', ...INPUT_GUARD,
            '-show_entries', 'format=duration:stream=index,codec_type,codec_name,profile,level:stream_disposition=default,attached_pic',
            '-of', 'json', url,
        ], { timeout: PROBE_TIMEOUT_MS, killSignal: 'SIGKILL' });
        return conversionFor(JSON.parse(stdout));
    } catch (err) {
        console.error('[Cinema] could not read the film\'s audio format:', err.code === 'ENOENT' ? 'ffprobe is not installed' : err.message);
        return null;
    }
};

const convertArgs = (url, audioIdx, start) => [
    '-v', 'error', '-nostdin', ...INPUT_GUARD,
    '-ss', String(start), '-copyts', '-i', url,
    '-map', '0:V:0', '-map', `0:${audioIdx}`,
    '-c:v', 'copy', '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
    '-output_ts_offset', String(TS_OFFSET), '-avoid_negative_ts', 'disabled',
    // A piece per second, so the first picture doesn't wait for a whole keyframe interval
    // delay_moov: without it the picture of films with B-frames runs some frames behind the sound
    '-f', 'mp4', '-frag_duration', '1000000', '-movflags', 'frag_keyframe+empty_moov+default_base_moof+frag_discont+delay_moov',
    'pipe:1',
];

/** Streams the film at `url` from `start` seconds with converted sound, for as long as the player reads. */
const serve = (res, { url, audioIdx, start }) => {
    const ffmpeg = spawn('ffmpeg', convertArgs(url, audioIdx, start), { stdio: ['ignore', 'pipe', 'pipe'] });
    let problem = '';
    ffmpeg.stderr.on('data', (d) => { problem = (problem + d).slice(-500); });
    res.on('close', () => ffmpeg.kill('SIGKILL'));
    ffmpeg.on('error', (err) => { problem = err.message; });

    res.set({ 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
    ffmpeg.stdout.pipe(res, { end: false });
    ffmpeg.on('close', (code) => {
        if (res.destroyed) return;
        if (code === 0) return res.end();
        console.error('[Cinema] audio conversion failed:', problem.trim());
        // Cut off rather than ended: the player must not take it for the end of the film
        if (res.headersSent) res.destroy();
        else res.status(502).end();
    });
};

module.exports = { conversionFor, probe, convertArgs, serve };
