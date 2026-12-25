/**
 * One deck's Web Audio graph:
 *
 *   source → voice gain → track level → highpass → lowpass → lowshelf → peaking → highshelf → volume → out
 *                                                                  └→ echo send → delay ⇄ feedback
 *                                                                                  └→ echo return → out
 *
 * Every source gets its own small "voice" gain, so an old source can fade out
 * while a resynced one fades in, and a fixed level matching the track to
 * YouTube's loudness (see loudness.ts). The echo return bypasses the volume so an
 * echo-out tail rings on after the outgoing source has stopped.
 *
 * Written against tiny structural interfaces (CtxLike & co.) rather than the
 * DOM types, so it runs against a fake context in unit tests.
 */
import type { FilterType } from '../mix/automation';
import type { DeckBlend } from './plan';
import {
    ECHO_FEEDBACK, ECHO_MAX_DELAY_S, ECHO_SEND_LANE, EQ_HIGH_HZ, EQ_LOW_HZ, EQ_MID_HZ, EQ_MID_Q,
    FILTER_MAX_HZ, FILTER_MIN_HZ, FILTER_Q, echoDelay, echoSendGain, eqDb, filterCutoffs, volumeGain
} from './params';
import {
    applyEvents, CLICK_RAMP_S, ParamEvent, ParamLike, planHold, planLane, planRate, sourcePosition, TimeBase, voiceEnvelope
} from './schedule';
import { Ramp, rampTimeToAdvance } from '../sync/tempo';

export interface NodeLike {
    connect(destination: any, ...rest: any[]): unknown;
    disconnect(...args: any[]): unknown;
}
export interface GainLike extends NodeLike { gain: ParamLike }
export interface BiquadLike extends NodeLike {
    type: string;
    frequency: ParamLike;
    Q: ParamLike;
    gain: ParamLike;
}
export interface DelayLike extends NodeLike { delayTime: ParamLike }
export interface BufferLike {
    duration: number;
    length?: number;
    numberOfChannels?: number;
    /** Playback level matching YouTube's loudness (see loudness.ts), 1 when not set. */
    level?: number;
}
export interface SourceLike extends NodeLike {
    buffer: any;
    /** Resampling rate (tempo ramps). Optional so minimal fakes can omit it. */
    playbackRate?: ParamLike;
    start(when?: number, offset?: number): void;
    stop(when?: number): void;
    /** Fired by the platform when the source stops (also after an early stop). */
    onended?: ((...args: any[]) => unknown) | null;
}
export interface CtxLike {
    readonly currentTime: number;
    readonly state: string;
    readonly outputLatency?: number;
    readonly baseLatency?: number;
    readonly destination: any;
    createGain(): GainLike;
    createBiquadFilter(): BiquadLike;
    createDelay(maxDelayTime?: number): DelayLike;
    createBufferSource(): SourceLike;
}

/** A playing (or scheduled) source on a deck. */
export interface Voice {
    source: SourceLike;
    gain: GainLike;
    level: GainLike;
    buffer: BufferLike;
    videoId: string;
    uid?: string;
    /** Context time the source starts at, and the buffer offset it starts from. */
    when: number;
    offset: number;
    /** Fade-in length (s), 0 = none. */
    fadeIn: number;
    /** Context time the source is scheduled to stop at (null = plays to the end). */
    stopAt: number | null;
    /** Tempo ramp the source's playbackRate follows (context time), null = normal speed. */
    tempo: Ramp | null;
    /** Identity of the room ramp `tempo` came from (see schedule.tempoKey). */
    tempoKey: string;
}

export interface StartOptions {
    videoId: string;
    uid?: string;
    fadeIn: number;
    tempo?: Ramp | null;
    tempoKey?: string;
}

const set = (param: ParamLike, value: number, time: number) => applyEvents(param, [{ type: 'set', value, time }], time);

export class DeckGraph {
    readonly highpass: BiquadLike;
    readonly lowpass: BiquadLike;
    readonly low: BiquadLike;
    readonly mid: BiquadLike;
    readonly high: BiquadLike;
    readonly volume: GainLike;
    readonly echoSend: GainLike;
    readonly echoDelay: DelayLike;
    readonly echoFeedback: GainLike;
    readonly echoReturn: GainLike;

    voice: Voice | null = null;
    /** Called when a voice's source stops playing (see RoomAudioEngine: track-end check). */
    onVoiceEnded: (() => void) | null = null;
    /** Identity of the automation currently applied (see plan.automationKey). */
    autoKey = '';

    constructor(private ctx: CtxLike, output: NodeLike) {
        this.highpass = ctx.createBiquadFilter();
        this.highpass.type = 'highpass';
        this.lowpass = ctx.createBiquadFilter();
        this.lowpass.type = 'lowpass';
        this.low = ctx.createBiquadFilter();
        this.low.type = 'lowshelf';
        this.mid = ctx.createBiquadFilter();
        this.mid.type = 'peaking';
        this.high = ctx.createBiquadFilter();
        this.high.type = 'highshelf';
        this.volume = ctx.createGain();
        this.echoSend = ctx.createGain();
        this.echoDelay = ctx.createDelay(ECHO_MAX_DELAY_S);
        this.echoFeedback = ctx.createGain();
        this.echoReturn = ctx.createGain();

        const t = ctx.currentTime;
        set(this.highpass.frequency, FILTER_MIN_HZ, t);
        set(this.highpass.Q, FILTER_Q, t);
        set(this.lowpass.frequency, FILTER_MAX_HZ, t);
        set(this.lowpass.Q, FILTER_Q, t);
        set(this.low.frequency, EQ_LOW_HZ, t);
        set(this.mid.frequency, EQ_MID_HZ, t);
        set(this.mid.Q, EQ_MID_Q, t);
        set(this.high.frequency, EQ_HIGH_HZ, t);
        for (const band of [this.low, this.mid, this.high]) set(band.gain, 0, t);
        set(this.volume.gain, 1, t);
        set(this.echoSend.gain, 0, t);
        set(this.echoFeedback.gain, ECHO_FEEDBACK, t);
        set(this.echoReturn.gain, 1, t);

        this.highpass.connect(this.lowpass);
        this.lowpass.connect(this.low);
        this.low.connect(this.mid);
        this.mid.connect(this.high);
        this.high.connect(this.volume);
        this.volume.connect(output);

        this.high.connect(this.echoSend);
        this.echoSend.connect(this.echoDelay);
        this.echoDelay.connect(this.echoFeedback);
        this.echoFeedback.connect(this.echoDelay);
        this.echoDelay.connect(this.echoReturn);
        this.echoReturn.connect(output);
    }

    /** Buffer position heard at context time `ctxNow` (null when nothing is playing). */
    position(ctxNow: number, latency: number): number | null {
        const v = this.voice;
        if (!v || ctxNow < v.when) return v ? v.offset : null;
        return sourcePosition(v.offset, v.when, ctxNow - latency, v.tempo);
    }

    /** Buffer position the voice is scheduled to be at at context time `ctxTime` (no latency). */
    positionAt(ctxTime: number): number | null {
        const v = this.voice;
        if (!v) return null;
        // Before its start, extrapolate back along normal speed (keeps drift checks continuous)
        return ctxTime < v.when ? v.offset - (v.when - ctxTime) : sourcePosition(v.offset, v.when, ctxTime, v.tempo);
    }

    /** True when the voice has stopped (or will have by `ctxNow`) or ran off the end. */
    voiceEnded(ctxNow: number): boolean {
        const v = this.voice;
        if (!v) return true;
        if (v.stopAt !== null && ctxNow >= v.stopAt) return true;
        return ctxNow >= rampTimeToAdvance(v.tempo, v.when, v.buffer.duration - v.offset);
    }

    /**
     * Start `buffer` at context time `when` from `offset` seconds, replacing
     * any current voice (which fades out). `fadeIn` (s) ramps mid-track
     * starts in; scheduled starts (mix/gapless) use 0 and begin sample-exact.
     */
    start(buffer: BufferLike, when: number, offset: number, opts: StartOptions) {
        const now = this.ctx.currentTime;
        this.release(now);

        const gain = this.ctx.createGain();
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.onended = () => this.onVoiceEnded?.();
        source.connect(gain);
        const level = this.ctx.createGain();
        set(level.gain, buffer.level ?? 1, now);
        gain.connect(level);
        level.connect(this.highpass);

        applyEvents(gain.gain, voiceEnvelope(when, opts.fadeIn, null, now), now, opts.fadeIn > 0 ? 0 : 1);
        const tempo = opts.tempo ?? null;
        if (source.playbackRate) applyEvents(source.playbackRate, planRate(tempo, now), now, 1);
        source.start(when, Math.max(0, offset));
        this.voice = {
            source, gain, level, buffer, videoId: opts.videoId, uid: opts.uid,
            when, offset, fadeIn: opts.fadeIn, stopAt: null, tempo, tempoKey: opts.tempoKey ?? ''
        };
    }

    /**
     * Give the playing voice a new tempo ramp without restarting it. Only valid
     * for a ramp that hasn't started yet (the room only ever adds future ramps),
     * so the voice's position so far is unchanged.
     */
    setTempo(tempo: Ramp | null, key: string) {
        const v = this.voice;
        if (!v) return;
        const now = this.ctx.currentTime;
        if (v.source.playbackRate) applyEvents(v.source.playbackRate, planRate(tempo, now), now);
        v.tempo = tempo;
        v.tempoKey = key;
    }

    /** Stop the voice at context time `at`, fading out so it reaches silence exactly then. */
    scheduleStop(at: number) {
        const v = this.voice;
        if (!v) return;
        if (v.stopAt !== null && Math.abs(v.stopAt - at) < 0.001) return;
        const now = this.ctx.currentTime;
        // A stop time that has already passed: fade out from wherever we are
        // (re-planning the envelope from `now` would first set it back to 1)
        const events = at <= now ? planHold(0, now) : voiceEnvelope(v.when, v.fadeIn, at, now);
        applyEvents(v.gain.gain, events, now);
        try {
            v.source.stop(Math.max(at, now) + 0.002);
        } catch {
            // already stopped
        }
        v.stopAt = at;
    }

    /**
     * Stop whatever is playing now, fading out over `fade` s (a click-free
     * few ms by default). `killEcho` also silences a ringing echo tail
     * (pause / seek / engine off), otherwise it rings out.
     */
    release(now: number, opts: { killEcho?: boolean; fade?: number } = {}) {
        const fade = opts.fade ?? CLICK_RAMP_S;
        const v = this.voice;
        this.voice = null;
        if (v) {
            applyEvents(v.gain.gain, planHold(0, now, fade), now);
            try {
                v.source.stop(now + fade + 0.002);
            } catch {
                // never started or already stopped
            }
            // Disconnect once the fade is done
            setTimeout(() => {
                try { v.gain.disconnect(); v.level.disconnect(); } catch { }
            }, fade * 1000 + 200);
        }
        if (opts.killEcho) {
            applyEvents(this.echoSend.gain, planHold(0, now, fade), now);
            applyEvents(this.echoReturn.gain, planHold(0, now, fade), now);
        }
    }

    /** Flat EQ, open filters, full volume, no echo send. */
    applyNeutral(now: number) {
        const hold = (p: ParamLike, v: number) => applyEvents(p, planHold(v, now), now);
        hold(this.volume.gain, 1);
        hold(this.low.gain, 0);
        hold(this.mid.gain, 0);
        hold(this.high.gain, 0);
        hold(this.highpass.frequency, FILTER_MIN_HZ);
        hold(this.lowpass.frequency, FILTER_MAX_HZ);
        hold(this.echoSend.gain, 0);
    }

    /** Schedule this deck's side of a transition's automation. */
    applyBlend(blend: DeckBlend, base: TimeBase) {
        const now = base.ctxNow;
        const start = base.toCtx(blend.startAt);
        const { length, automation: a, side } = blend;
        const lane = (points: [number, number][], map: (y: number) => number): ParamEvent[] =>
            planLane(points, map, start, length, now);

        applyEvents(this.volume.gain, lane(a.volume.lane[side], volumeGain), now);
        applyEvents(this.low.gain, lane(a.eq.low[side], eqDb), now);
        applyEvents(this.mid.gain, lane(a.eq.mid[side], eqDb), now);
        applyEvents(this.high.gain, lane(a.eq.high[side], eqDb), now);

        const type: FilterType | null = side === 'out' ? a.filter.outType : a.filter.inType;
        const filterPoints = a.filter.lane[side];
        applyEvents(this.highpass.frequency, lane(filterPoints, y => filterCutoffs(type, y).highpass), now);
        applyEvents(this.lowpass.frequency, lane(filterPoints, y => filterCutoffs(type, y).lowpass), now);

        if (side === 'out' && a.effect.shape === 'echo_out' && length > 0) {
            const end = start + length;
            set(this.echoDelay.delayTime, echoDelay(blend.bpm), now);
            set(this.echoFeedback.gain, ECHO_FEEDBACK, now);
            applyEvents(this.echoReturn.gain, planHold(1, now), now);
            // Rise over the last quarter; close the send once the source has stopped
            // (the tail keeps circulating in the delay loop)
            const send = lane(ECHO_SEND_LANE, echoSendGain);
            if (end > now) send.push({ type: 'set', value: 0, time: end + 0.02 });
            applyEvents(this.echoSend.gain, send, now);
        } else {
            applyEvents(this.echoSend.gain, planHold(0, now), now);
        }
    }

    dispose() {
        this.release(this.ctx.currentTime, { killEcho: true });
        setTimeout(() => {
            for (const n of [this.highpass, this.lowpass, this.low, this.mid, this.high, this.volume,
                this.echoSend, this.echoDelay, this.echoFeedback, this.echoReturn]) {
                try { n.disconnect(); } catch { }
            }
        }, 200);
    }
}
