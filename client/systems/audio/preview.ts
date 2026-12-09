/**
 * Local transition preview for the editor: plays the end of the outgoing track,
 * the blend with its full automation, and the start of the incoming track —
 * on this client only (never touches the room). Room playback is ducked while
 * it plays and restored afterwards.
 */
import { ResolvedTransition } from '../mix/types';
import { loadTrackBuffer } from './buffers';
import { getAudioContext, resumeAudioContext } from './context';
import { isAudioEngineSupported as engineSupported } from './mode';
import { DeckGraph, GainLike } from './graph';
import { roomAudio } from './roomAudio';
import { applyEvents, CLICK_RAMP_S, planHold } from './schedule';
import { previewTimeline } from './previewTimeline';

export interface PreviewRequest {
    fromVideoId: string;
    toVideoId: string;
    spec: ResolvedTransition;   // automation + length (s) + tempo ramp
    mixStart: number;           // seconds into the outgoing track where the blend starts (its audio, ramp included)
    inStart: number;            // seconds into the incoming track at the blend start
    preroll?: number;           // seconds of the outgoing track before the blend (default 4)
    postroll?: number;          // seconds of the incoming track after the blend (default 4)
    bpm?: number | null;        // outgoing tempo during the blend (echo timing)
}

export interface PreviewHandle {
    stop(): void;
    /** 0..1 progress through the whole preview (preroll + blend + postroll). */
    progress(): number;
    /** Seconds relative to the blend start (negative during the preroll). */
    blendTime(): number;
    /** Resolves when playback finishes or is stopped. */
    done: Promise<void>;
}

/** Room playback level while previewing. */
const DUCK_LEVEL = 0.12;
/** Lead time before the preview starts (s), so both sources schedule cleanly. */
const LEAD_S = 0.08;

let currentPreview: PreviewHandle | null = null;

export function isAudioEngineSupported(): boolean {
    return engineSupported();
}

/** Rejects if audio can't be loaded. Plays locally only (never touches the room); ducks this client's room playback while previewing and restores it after. */
export async function previewTransition(req: PreviewRequest): Promise<PreviewHandle> {
    // Resume first, while we're still inside the user's gesture
    const resumed = resumeAudioContext();
    const ctx = getAudioContext();
    if (!ctx) throw new Error('Audio preview is not supported on this platform');

    currentPreview?.stop();

    const [outBuffer, inBuffer] = await Promise.all([
        loadTrackBuffer(req.fromVideoId),
        loadTrackBuffer(req.toVideoId)
    ]);
    await resumed;

    // Another preview may have started while we were loading
    currentPreview?.stop();

    const t = previewTimeline({
        outDuration: outBuffer.duration,
        inDuration: inBuffer.duration,
        length: req.spec.length,
        mixStart: req.mixStart,
        inStart: req.inStart,
        preroll: req.preroll ?? 4,
        postroll: req.postroll ?? 4,
        tempo: req.spec.tempo ?? null
    }, ctx.currentTime + LEAD_S);

    const master: GainLike = ctx.createGain();
    master.connect(ctx.destination);
    const outDeck = new DeckGraph(ctx, master);
    const inDeck = new DeckGraph(ctx, master);

    // Clock for the automation: "server time" = context time in ms, no latency
    const base = {
        ctxNow: ctx.currentTime,
        serverNow: ctx.currentTime * 1000,
        latency: 0,
        toCtx: (ms: number) => ms / 1000
    };
    const blend = { startAt: t.blendStart * 1000, length: t.length, automation: req.spec.automation, bpm: req.bpm ?? null };
    outDeck.applyBlend({ ...blend, side: 'out' }, base);
    inDeck.applyBlend({ ...blend, side: 'in' }, base);

    outDeck.start(outBuffer, t.start, t.outOffset, { videoId: req.fromVideoId, fadeIn: CLICK_RAMP_S, tempo: t.outTempo });
    outDeck.scheduleStop(t.outStop);
    inDeck.start(inBuffer, t.blendStart, req.inStart, { videoId: req.toVideoId, fadeIn: 0 });
    inDeck.scheduleStop(t.end);

    roomAudio.duck(DUCK_LEVEL);

    let finished = false;
    let resolveDone!: () => void;
    const done = new Promise<void>(resolve => { resolveDone = resolve; });

    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        const now = ctx.currentTime;
        applyEvents(master.gain, planHold(0, now, 0.05), now);
        outDeck.dispose();
        inDeck.dispose();
        setTimeout(() => { try { master.disconnect(); } catch { } }, 300);
        roomAudio.duck(1);
        if (currentPreview === handle) currentPreview = null;
        resolveDone();
    };

    const timer = setTimeout(finish, Math.max(0, (t.end - ctx.currentTime) * 1000) + 100);

    const handle: PreviewHandle = {
        stop: finish,
        progress: () => {
            if (finished) return 1;
            const total = t.end - t.start;
            return total > 0 ? Math.min(1, Math.max(0, (ctx.currentTime - t.start) / total)) : 1;
        },
        blendTime: () => Math.min(t.end, Math.max(t.start, ctx.currentTime)) - t.blendStart,
        done
    };
    currentPreview = handle;
    return handle;
}
