import { AHEAD, BEHIND, bufferedUntil, gapJump, isFilmOver, Ranges } from './buffer';

interface Source {
    url: string;
    duration: number;
    tsOffset: number;
    mime: string;
}

const SEEK_DEBOUNCE_MS = 200;
const MAX_FAILURES = 6;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export const canPlayConverted = (mime: string): boolean =>
    typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(mime);

/**
 * Plays a film whose sound the server converts (see audioConverter on the
 * server). That stream has no byte positions to jump to: it starts at a given
 * second and runs on. So it is read piece by piece into a MediaSource, only a
 * little ahead of the playhead, and asked for again when the viewer jumps
 * outside what is buffered. To the rest of the player it is an ordinary
 * <video> with the film's full length. Returns a function that stops it.
 */
export const playConverted = (video: HTMLVideoElement, source: Source, onError: () => void): (() => void) => {
    const media = new MediaSource();
    const objectUrl = URL.createObjectURL(media);
    let buffer: SourceBuffer;
    let request: AbortController | null = null;
    let seekTimer: ReturnType<typeof setTimeout> | undefined;

    const ranges = (): Ranges =>
        Array.from({ length: buffer.buffered.length }, (_, i) => [buffer.buffered.start(i), buffer.buffered.end(i)] as const);

    /** Waits for the buffer to take new work; throws when `signal` says the work is no longer wanted. */
    const ready = async (signal: AbortSignal) => {
        while (buffer.updating) await new Promise(resolve => buffer.addEventListener('updateend', resolve, { once: true }));
        signal.throwIfAborted();
    };

    /** Drops what was watched more than `keep` seconds ago. */
    const dropWatched = async (keep: number, signal: AbortSignal) => {
        const until = video.currentTime - keep;
        if (!buffer.buffered.length || buffer.buffered.start(0) >= until) return;
        buffer.remove(0, until);
        await ready(signal);
    };

    const append = async (piece: Uint8Array<ArrayBuffer>, signal: AbortSignal) => {
        for (;;) {
            await ready(signal);
            try {
                buffer.appendBuffer(piece);
                return await ready(signal);
            } catch (e: any) {
                if (e?.name !== 'QuotaExceededError') throw e;
                // Full (4K fills it within seconds): go on once some has been watched
                await dropWatched(2, signal);
                await sleep(500);
            }
        }
    };

    /** Reads the stream from `from` seconds on, until it ends. */
    const read = async (from: number, signal: AbortSignal) => {
        const res = await fetch(`${source.url}?t=${from.toFixed(2)}`, { signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            await append(value, signal);
            const jump = gapJump(ranges(), video.currentTime);
            if (jump !== null) video.currentTime = jump;
            while (bufferedUntil(ranges(), video.currentTime) - video.currentTime > AHEAD) {
                await sleep(500);
                signal.throwIfAborted();
            }
            await dropWatched(BEHIND, signal);
        }
    };

    /** Continues the film from second `t`, keeping what is buffered there. */
    const load = async (t: number) => {
        request?.abort();
        const { signal } = request = new AbortController();
        try {
            await ready(signal);
            let from = bufferedUntil(ranges(), t);
            // Never cleared under a playing film: its picture would freeze until the next keyframe
            if (from === t) {
                if (buffer.buffered.length) {
                    buffer.remove(0, Infinity);
                    await ready(signal);
                }
                // A little early, so the exact second asked for has both picture and sound
                from = Math.max(0, t - 1);
            }
            for (let failures = 0; failures < MAX_FAILURES;) {
                buffer.abort(); // forget a piece that was cut off halfway
                buffer.timestampOffset = -source.tsOffset;
                const ended = await read(from, signal).then(() => true, () => false);
                await ready(signal);
                const until = ranges().at(-1)?.[1] ?? from;
                if (ended && isFilmOver(from, until, source.duration)) return media.endOfStream();
                failures = until > from + 1 ? 0 : failures + 1;
                from = Math.max(from, until);
                if (!ended) await sleep(1000 * failures);
                signal.throwIfAborted();
            }
            onError();
        } catch {
            // the viewer jumped elsewhere or left
        }
    };

    const onSeeking = () => {
        if (!buffer) return;
        const loading = !request?.signal.aborted;
        if (loading && bufferedUntil(ranges(), video.currentTime) > video.currentTime) return;
        clearTimeout(seekTimer);
        request?.abort();
        seekTimer = setTimeout(() => load(video.currentTime), SEEK_DEBOUNCE_MS);
    };

    media.addEventListener('sourceopen', () => {
        media.duration = source.duration;
        buffer = media.addSourceBuffer(source.mime);
        load(video.currentTime);
    }, { once: true });
    video.addEventListener('seeking', onSeeking);
    video.src = objectUrl;

    return () => {
        clearTimeout(seekTimer);
        request?.abort();
        video.removeEventListener('seeking', onSeeking);
        URL.revokeObjectURL(objectUrl);
    };
};
