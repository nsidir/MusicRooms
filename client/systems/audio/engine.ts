/**
 * Room playback engine: makes two Web Audio decks follow the room state the
 * same way the YouTube followers do — play / pause / seek from `currentVideo`,
 * scheduled starts exactly on time, the outgoing deck of a transition playing
 * until `endsAt` with its automation, and a periodic drift check.
 *
 * Dependencies (clock, context, buffers, socket) are injected so the engine
 * itself runs against fakes in unit tests; see roomAudio.ts for the real wiring.
 */
import type { RoomTransition } from '../mix/types';
import type { RoomVideoState } from '../sync/SyncManager';
import { BufferLike, CtxLike, DeckGraph, GainLike } from './graph';
import { automationKey, DeckPlan, expectedPosition, planDecks } from './plan';
import {
    applyEvents, CLICK_RAMP_S, HANDOVER_FADE_S, makeTimeBase, outputLatencyOf, planHold,
    rampToContext, startPoint, TimeBase, tempoKey
} from './schedule';

export interface RoomInput {
    roomId: string;
    currentVideo: RoomVideoState | null;
    transition: RoomTransition | null;
    /** Upcoming queue videoIds (the first one is preloaded). */
    upcoming: string[];
    isDJ: boolean;
    /**
     * Play through the engine at all (see mode.ts: DJ Mix on, audio available,
     * Web Audio supported). Off = every deck stays on YouTube audio.
     */
    enabled: boolean;
}

export interface EngineDeps {
    /** The shared context, or null where the engine isn't supported (native, SSR). */
    getContext(): CtxLike | null;
    /** Server time (ms). */
    now(): number;
    /** A decoded buffer if it's already loaded. */
    peekBuffer(videoId: string): BufferLike | null;
    /** Start (or join) loading a buffer. Rejects when the audio is unavailable. */
    loadBuffer(videoId: string): Promise<unknown>;
    /** Try to resume a suspended context (may need a user gesture). */
    resume(): void;
    /** The DJ's engine-played track reached its end. */
    onTrackEnded(roomId: string, videoId: string): void;
}

export interface EngineSnapshot {
    /** Per deck: the engine is playing this deck's track (its YouTube player must stay muted). */
    active: [boolean, boolean];
    /** Audio is ready but the context is suspended — needs a tap. */
    needsUnlock: boolean;
    /** Room playback level while a preview plays (1 = normal). */
    duck: number;
}

/** Re-sync a deck when its timeline is off by more than this (s). */
export const DRIFT_TOLERANCE_S = 0.06;
export const DRIFT_CHECK_MS = 2000;
export const TICK_MS = 250;
/** Earliest a (re)start may be scheduled after "now" (s). */
export const START_LEAD_S = 0.03;

const sameSnapshot = (a: EngineSnapshot, b: EngineSnapshot) =>
    a.active[0] === b.active[0] && a.active[1] === b.active[1] && a.needsUnlock === b.needsUnlock && a.duck === b.duck;

export class RoomAudioEngine {
    private input: RoomInput | null = null;
    private ctx: CtxLike | null = null;
    private master: GainLike | null = null;
    /** The listener's own volume, after the room's master (ducking) gain. */
    private listener: GainLike | null = null;
    private listenerLevel = 1;
    private decks: DeckGraph[] = [];
    private snapshot: EngineSnapshot = { active: [false, false], needsUnlock: false, duck: 1 };
    private listeners = new Set<() => void>();
    private timer: ReturnType<typeof setInterval> | null = null;
    private lastDriftCheck = 0;
    private endedKey: string | null = null;
    private requested = new Set<string>();

    constructor(private deps: EngineDeps) { }

    // --- React store ---

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };

    getSnapshot = (): EngineSnapshot => this.snapshot;

    private setSnapshot(next: EngineSnapshot) {
        if (sameSnapshot(this.snapshot, next)) return;
        this.snapshot = next;
        this.listeners.forEach(l => l());
    }

    // --- Room input ---

    /** New room state (call on every change). */
    update(input: RoomInput) {
        this.input = input;
        this.preload();
        if (!this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
        this.reconcile(true);
    }

    /** Leave the room: stop everything. */
    clear() {
        this.input = null;
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        const now = this.ctx?.currentTime ?? 0;
        this.decks.forEach(d => { d.release(now, { killEcho: true }); d.autoKey = ''; });
        this.setSnapshot({ ...this.snapshot, active: [false, false], needsUnlock: false });
    }

    /** Fade the room's playback to `level` (preview ducking); YouTube decks follow via the snapshot. */
    duck(level: number, rampS = 0.15) {
        if (this.master && this.ctx) {
            const now = this.ctx.currentTime;
            applyEvents(this.master.gain, planHold(level, now, rampS), now);
        }
        this.setSnapshot({ ...this.snapshot, duck: level });
    }

    /** This listener's own volume (0..1), on top of everything the room controls. */
    setListenerVolume(level: number) {
        this.listenerLevel = Math.min(1, Math.max(0, level));
        if (this.listener && this.ctx) {
            const now = this.ctx.currentTime;
            applyEvents(this.listener.gain, planHold(this.listenerLevel, now, 0.05), now);
        }
    }

    /** Duration (from the buffer) and room position of the current track, when the engine plays it. */
    timing(): { duration: number; position: number } | null {
        const cur = this.input?.currentVideo;
        if (!cur) return null;
        const deck = cur.deck ?? 0;
        if (!this.snapshot.active[deck]) return null;
        const buffer = this.bufferFor(deck, cur.videoId);
        if (!buffer) return null;
        return { duration: buffer.duration, position: expectedPosition(cur, this.deps.now()) };
    }

    /** Duration of a loaded track, if any. */
    duration(videoId: string): number | null {
        return this.deps.peekBuffer(videoId)?.duration ?? null;
    }

    // --- Internals ---

    private tick() {
        const checkDrift = Date.now() - this.lastDriftCheck >= DRIFT_CHECK_MS;
        this.reconcile(checkDrift);
        this.checkTrackEnd();
    }

    private preload() {
        const input = this.input;
        if (!input || !input.enabled || !this.deps.getContext()) return;
        const ids = [
            input.currentVideo?.videoId,
            input.transition?.from?.videoId,
            input.upcoming[0]
        ].filter((id): id is string => !!id);
        for (const id of ids) {
            if (this.deps.peekBuffer(id) || this.requested.has(id)) continue;
            this.requested.add(id);
            this.deps.loadBuffer(id)
                .then(() => this.reconcile(true))
                .catch(() => { /* stays on the YouTube fallback */ })
                .finally(() => this.requested.delete(id));
        }
    }

    private ensureGraph(ctx: CtxLike) {
        if (this.ctx === ctx && this.master) return;
        this.ctx = ctx;
        this.master = ctx.createGain();
        applyEvents(this.master.gain, [{ type: 'set', value: this.snapshot.duck, time: ctx.currentTime }], ctx.currentTime);
        this.listener = ctx.createGain();
        applyEvents(this.listener.gain, [{ type: 'set', value: this.listenerLevel, time: ctx.currentTime }], ctx.currentTime);
        this.master.connect(this.listener);
        this.listener.connect(ctx.destination);
        this.decks = [new DeckGraph(ctx, this.master), new DeckGraph(ctx, this.master)];
        // A source running out reports the track end straight away: on Android the
        // tick timer doesn't run while the app is in the background
        this.decks.forEach(d => { d.onVoiceEnded = () => this.checkTrackEnd(); });
    }

    private bufferFor(deck: number, videoId: string): BufferLike | null {
        const v = this.decks[deck]?.voice;
        if (v && v.videoId === videoId) return v.buffer;
        return this.deps.peekBuffer(videoId);
    }

    /** Bring both decks in line with the room. `checkDrift` also re-syncs drifted timelines. */
    reconcile(checkDrift: boolean) {
        const input = this.input;
        const ctx = input?.enabled ? this.deps.getContext() : null;
        if (!input || !ctx) {
            // Engine off (DJ Mix turned off mid-track): YouTube takes over at
            // full volume while we fade out
            if (this.ctx) {
                const now = this.ctx.currentTime;
                this.decks.forEach(d => {
                    if (d.voice) d.release(now, { killEcho: true, fade: HANDOVER_FADE_S });
                    d.autoKey = '';
                });
            }
            this.setSnapshot({ ...this.snapshot, active: [false, false], needsUnlock: false });
            return;
        }
        this.ensureGraph(ctx);
        if (checkDrift) this.lastDriftCheck = Date.now();

        const now = this.deps.now();
        const base = makeTimeBase(ctx.currentTime, now, outputLatencyOf(ctx));
        const plans = planDecks(input.currentVideo, input.transition, now);
        const active: [boolean, boolean] = [false, false];
        let wantsSound = false;

        plans.forEach((plan, i) => {
            const deck = this.decks[i];
            if (!plan) {
                // Idle: let it stop (an echo tail rings out)
                if (deck.voice) deck.release(base.ctxNow);
                return;
            }
            const buffer = this.bufferFor(i, plan.videoId);
            if (!buffer) {
                // Not loaded (yet): this deck plays through YouTube
                if (deck.voice) deck.release(base.ctxNow, { killEcho: true });
                deck.autoKey = '';
                return;
            }
            active[i] = true;
            if (!plan.paused) wantsSound = true;

            const key = automationKey(plan);
            if (key !== deck.autoKey) {
                if (plan.blend) deck.applyBlend(plan.blend, base);
                else deck.applyNeutral(base.ctxNow);
                deck.autoKey = key;
            }
            // Taking over from the YouTube player (track just loaded, or DJ Mix
            // switched on mid-track): cross-fade instead of a hard start
            const handover = !this.snapshot.active[i];
            this.syncVoice(deck, plan, buffer, base, checkDrift, handover);
        });

        const suspended = ctx.state !== 'running';
        if (suspended && wantsSound) this.deps.resume();
        this.setSnapshot({ ...this.snapshot, active, needsUnlock: suspended && wantsSound });
    }

    private syncVoice(
        deck: DeckGraph, plan: DeckPlan, buffer: BufferLike, base: TimeBase, checkDrift: boolean, handover: boolean
    ) {
        if (plan.paused) {
            if (deck.voice) deck.release(base.ctxNow, { killEcho: true });
            return;
        }

        const sp = startPoint(plan.position, plan.startedAt, base, base.ctxNow + START_LEAD_S, plan.tempo);
        const stopCtx = plan.stopAt !== null ? base.toCtx(plan.stopAt) : null;
        if (sp.offset >= buffer.duration - 0.005 || (stopCtx !== null && stopCtx <= sp.when)) {
            // Nothing left to play
            if (deck.voice) deck.release(base.ctxNow);
            return;
        }

        const v = deck.voice;
        const tKey = tempoKey(plan.tempo);
        const same = !!v && v.videoId === plan.videoId && v.uid === plan.uid && !deck.voiceEnded(base.ctxNow);
        if (same && v) {
            // A tempo ramp was added (ahead of a mix): bend the playing source, then make sure it lines up
            const retimed = v.tempoKey !== tKey;
            if (retimed) deck.setTempo(rampToContext(plan.tempo, base), tKey);
            // Compare where the source will be with where the room will be, at the next schedulable moment
            const drift = (deck.positionAt(sp.when) ?? 0) - sp.offset;
            if (!(checkDrift || retimed) || Math.abs(drift) <= DRIFT_TOLERANCE_S) {
                if (stopCtx !== null) deck.scheduleStop(stopCtx);
                return;
            }
            console.log(`[Audio] Deck drift ${(drift * 1000).toFixed(0)}ms — resyncing`);
        }

        // A start scheduled by the room (mix / gapless) begins sample-exact; anything
        // joining mid-track fades in (longer when taking over from YouTube).
        const scheduled = plan.startedAt > base.serverNow && sp.offset === plan.position;
        const fadeIn = scheduled ? 0 : handover ? HANDOVER_FADE_S : CLICK_RAMP_S;
        deck.start(buffer, sp.when, sp.offset, {
            videoId: plan.videoId, uid: plan.uid, fadeIn, tempo: rampToContext(plan.tempo, base), tempoKey: tKey
        });
        if (stopCtx !== null) deck.scheduleStop(stopCtx);
    }

    /** DJ only: tell the server when the engine-played current track runs out. */
    private checkTrackEnd() {
        const input = this.input;
        const cur = input?.currentVideo;
        if (!input || !cur || !input.isDJ || cur.paused) return;
        const deck = cur.deck ?? 0;
        if (!this.snapshot.active[deck]) return;
        const buffer = this.bufferFor(deck, cur.videoId);
        if (!buffer) return;

        const key = `${cur.uid ?? ''}:${cur.videoId}:${cur.startedAt}`;
        if (this.endedKey === key) return;
        if (expectedPosition(cur, this.deps.now()) >= buffer.duration - 0.05) {
            this.endedKey = key;
            this.deps.onTrackEnded(input.roomId, cur.videoId);
        }
    }
}
