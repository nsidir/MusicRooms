/**
 * One deck's Web Audio graph:
 *
 *   source → voice gain → track level → highpass → lowpass → lowshelf → peaking → highshelf → volume → out
 *                                                                  └→ echo send → delay ⇄ feedback
 *                                                                  │               └→ echo return → out
 *                                                                  └→ reverb send → reverb → out
 *
 * Every source gets its own small "voice" gain, so an old source can fade out
 * while a resynced one fades in, and a fixed level matching the track to
 * YouTube's loudness (see loudness.ts). Echo and reverb bypass the volume so
 * their tail rings on after the outgoing source has stopped.
 *
 * Written against tiny structural interfaces (CtxLike & co.) rather than the
 * DOM types, so it runs against a fake context in unit tests.
 */
import { DEFAULT_EFFECT_START, exitPoint, FilterType } from '../mix/automation';
import type { DeckBlend } from './plan';
import {
    ECHO_FEEDBACK, ECHO_MAX_DELAY_S, EQ_HIGH_HZ, EQ_LOW_HZ, EQ_MID_HZ, EQ_MID_Q,
    FILTER_MAX_HZ, FILTER_MIN_HZ, FILTER_Q, LIMITER, LIMITER_MAKEUP, REVERB_SECONDS,
    echoDelay, echoSendGain, effectLane, eqDb, filterCutoffs, reverbSendGain, volumeGain
} from './params';
import {
    applyEvents, CLICK_RAMP_S, ParamEvent, ParamLike, planHold, planLane, planRate, sourcePosition, TimeBase, voiceEnvelope
} from './schedule';
import { Ramp, rampRate, rampTimeToAdvance } from '../sync/tempo';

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
export interface ConvolverLike extends NodeLike { buffer: any }
export interface CompressorLike extends NodeLike {
    threshold: ParamLike;
    knee: ParamLike;
    ratio: ParamLike;
    attack: ParamLike;
    release: ParamLike;
}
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
    // Not in every implementation: without them there is no limiter / no reverb
    readonly sampleRate?: number;
    createDynamicsCompressor?(): CompressorLike;
    createConvolver?(): ConvolverLike;
    createBuffer?(channels: number, length: number, sampleRate: number): any;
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

/** Connect `input` to `output` through a limiter (straight, where there is none). */
export const connectLimited = (ctx: CtxLike, input: NodeLike, output: NodeLike) => {
    if (!ctx.createDynamicsCompressor) {
        input.connect(output);
        return;
    }
    const limiter = ctx.createDynamicsCompressor();
    const t = ctx.currentTime;
    for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const) limiter[name].setValueAtTime(LIMITER[name], t);
    const trim = ctx.createGain();
    trim.gain.setValueAtTime(1 / LIMITER_MAKEUP, t);
    input.connect(limiter);
    limiter.connect(trim);
    trim.connect(output);
};

/** Impulse response of a dark hall: decaying noise, the same on every client, made once per context. */
const impulses = new WeakMap<CtxLike, any>();
const hallImpulse = (ctx: CtxLike): any => {
    let impulse = impulses.get(ctx);
    if (!impulse && ctx.createBuffer && ctx.sampleRate) {
        const length = Math.round(REVERB_SECONDS * ctx.sampleRate);
        impulse = ctx.createBuffer(2, length, ctx.sampleRate);
        let seed = 1;
        for (let c = 0; c < 2; c++) {
            const data: Float32Array = impulse.getChannelData(c);
            let dark = 0;
            for (let i = 0; i < length; i++) {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                dark += 0.35 * (seed / 2147483648 - 1 - dark); // one-pole low-pass
                data[i] = dark * Math.pow(1 - i / length, 3);
            }
        }
        impulses.set(ctx, impulse);
    }
    return impulse;
};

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
    /** Identity of the automation currently applied (see plan.automationKey). */
    autoKey = '';
    /** Built on the first reverb wash. */
    private reverbSend: GainLike | null = null;
    private reverbReturn: GainLike | null = null;
    /** Vinyl stop: when it is due, and the source's speed from then on given its rate so far; null without one. */
    private brake: { start: number; slow: (rate: number, now: number) => ParamEvent[] } | null = null;

    constructor(private ctx: CtxLike, private output: NodeLike) {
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
     * any current voice (which fades out), and ramp it in over `fadeIn` s.
     */
    start(buffer: BufferLike, when: number, offset: number, opts: StartOptions) {
        const now = this.ctx.currentTime;
        this.release(now);

        const gain = this.ctx.createGain();
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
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
        this.applyBrake(now);
    }

    /** Slow the voice down to a stop. Its timeline stays the room's: only the sound lags behind it. */
    private applyBrake(now: number) {
        const v = this.voice;
        if (!this.brake || !v?.source.playbackRate) return;
        const { start, slow } = this.brake;
        // A tempo ramp usually runs right up to the start (give or take a ms of rounding)
        const before = planRate(v.tempo, now).filter(e => e.time < start + 0.005)
            .map(e => ({ ...e, time: Math.max(now, Math.min(e.time, start)) }));
        const rate = rampRate(v.tempo, Math.max(now, start));
        applyEvents(v.source.playbackRate, [...before, ...slow(rate, Math.max(now, start))], now);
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
            if (this.reverbSend && this.reverbReturn) {
                // The convolver keeps ringing: fade it out and leave it, the next wash gets its own
                const [send, output] = [this.reverbSend, this.reverbReturn];
                applyEvents(output.gain, planHold(0, now, fade), now);
                setTimeout(() => {
                    try { send.disconnect(); output.disconnect(); } catch { }
                }, fade * 1000 + 200);
                this.reverbSend = this.reverbReturn = null;
            }
        }
    }

    private reverbInput(): GainLike | null {
        const impulse = this.reverbSend ? null : hallImpulse(this.ctx);
        if (impulse && this.ctx.createConvolver) {
            this.reverbSend = this.ctx.createGain();
            this.reverbReturn = this.ctx.createGain();
            set(this.reverbSend.gain, 0, this.ctx.currentTime);
            set(this.reverbReturn.gain, 1, this.ctx.currentTime);
            const reverb = this.ctx.createConvolver();
            reverb.buffer = impulse;
            this.high.connect(this.reverbSend);
            this.reverbSend.connect(reverb);
            reverb.connect(this.reverbReturn);
            this.reverbReturn.connect(this.output);
        }
        return this.reverbSend;
    }

    /** Flat EQ, open filters, full volume, no effect, reached over `ramp` s. */
    applyNeutral(now: number, ramp = CLICK_RAMP_S) {
        this.brake = null;
        const hold = (p: ParamLike, v: number) => applyEvents(p, planHold(v, now, ramp), now);
        hold(this.volume.gain, 1);
        hold(this.low.gain, 0);
        hold(this.mid.gain, 0);
        hold(this.high.gain, 0);
        hold(this.highpass.frequency, FILTER_MIN_HZ);
        hold(this.lowpass.frequency, FILTER_MAX_HZ);
        hold(this.echoSend.gain, 0);
        if (this.reverbSend) hold(this.reverbSend.gain, 0);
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

        // The effect builds up until the outgoing track is gone
        const effect = side === 'out' && length > 0 ? a.effect.shape : 'none';
        const exit = exitPoint(a.volume.lane.out);
        const build = effectLane(a.effect.start ?? DEFAULT_EFFECT_START, exit);
        const send = (param: ParamLike, level: (y: number) => number, on: boolean) => {
            if (!on) return applyEvents(param, planHold(0, now), now);
            // … and is fed nothing after that; what it holds rings out
            const gone = start + exit * length;
            const events = lane(build, level).filter(e => e.time <= gone + 1e-6);
            if (gone > now) events.push({ type: 'ramp', value: 0, time: gone + 0.02 });
            applyEvents(param, gone > now ? events : [{ type: 'set', value: 0, time: now }], now);
        };
        if (effect === 'echo_out') {
            set(this.echoDelay.delayTime, echoDelay(blend.bpm, a.effect.beats), now);
            set(this.echoFeedback.gain, ECHO_FEEDBACK, now);
            applyEvents(this.echoReturn.gain, planHold(1, now), now);
        }
        send(this.echoSend.gain, echoSendGain, effect === 'echo_out');
        const reverbSend = effect === 'reverb_out' ? this.reverbInput() : this.reverbSend;
        if (reverbSend) send(reverbSend.gain, reverbSendGain, effect === 'reverb_out');

        const stop = build.map(([x, y]) => [x, 1 - y] as [number, number]);
        this.brake = effect === 'brake'
            ? { start, slow: (rate, from) => planLane(stop, y => rate * y, start, length, from) } : null;
        this.applyBrake(now);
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
