import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HoldBars, QueueItem, RampBars, TrackMeta, TransitionSpec } from '../../systems/mix/types';
import {
    adjust, alignCues, barsToSeconds, beatGap, beatPeriod, describeLength, keyAtRate, matchRate, materialize, MAX_CUE_SECONDS,
    MAX_TRANSITION_SECONDS, planMixOut, rampDuration, reshape, suggestedRampBars, suggestTransition, tempoDelta
} from '../../systems/mix/resolve';
import { rateSemitones } from '../../systems/sync/tempo';
import { previewPreroll } from '../../systems/audio/previewTimeline';
import { keysCompatible, toCamelot } from '../../systems/mix/camelot';
import { entryPoint, MixPreset, PRESET_AUTOMATION, PRESET_BARS } from '../../systems/mix/automation';
import { isAudioEngineSupported, PreviewHandle, previewTransition } from '../../systems/audio/preview';
import { useTrackAnalysis } from '../../services/analysis';
import MixStage, { AutomationPage, EqBand, StageMode } from './MixStage';
import AutomationPanel from './AutomationPanel';
import PresetGrid from './PresetGrid';
import { TrackRow } from './TrackRow';
import { Chip, SPARKLE_GREEN } from './ui';

interface Props {
    visible: boolean;
    from: TrackMeta & { title: string };
    to: QueueItem;
    /** What plays when no custom transition is set, e.g. "Crossfade 6s". */
    defaultLabel: string;
    /** The room's server can stream audio to the engine (EQ / filters / preview). */
    audioAvailable: boolean;
    onSave: (spec: TransitionSpec) => void;
    /** Use the transition between every two tracks of the queue. */
    onSaveAll: (spec: TransitionSpec) => void;
    onRemove: () => void;
    onClose: () => void;
}

const BAR_OPTIONS = [1, 2, 4, 8, 16];
const SECOND_OPTIONS = [0, 2, 4, 8, 16, 32];
const MAX_BARS = 16;
const RAMP_OPTIONS: RampBars[] = [1, 2, 4, 8, 16];
const HOLD_OPTIONS: HoldBars[] = [0, 1, 2, 4];
const PREROLL = 4;
const POSTROLL = 4;
/** A running preview starts over this long after the last change (ms). */
const PREVIEW_RESTART_MS = 300;
/** Beats this close are heard as one (s). */
const TIGHT_BEATS_S = 0.012;
/** Above this tempo change the pitch shift is clearly audible. */
const LARGE_TEMPO_SHIFT = 0.08;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** 187.4306 → "3:07.431" */
const formatCue = (seconds: number): string => {
    const ms = Math.round(seconds * 1000);
    return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
};

function Divider({ children }: { children: string }) {
    return (
        <View className="flex-row items-center mt-6 mb-3">
            <View className="flex-1 h-px bg-gray-700" />
            <Text className="text-gray-400 mx-3">{children}</Text>
            <View className="flex-1 h-px bg-gray-700" />
        </View>
    );
}

function StepButton({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
    return (
        <TouchableOpacity
            onPress={onPress}
            accessibilityLabel={hint}
            className="bg-[#2A2A2A] rounded-lg items-center justify-center"
            style={{ minWidth: 46, height: 32, paddingHorizontal: 6, marginLeft: 4 }}
        >
            <Text className="text-gray-200 text-[11px] font-bold">{label}</Text>
        </TouchableOpacity>
    );
}

/** A cue point with buttons that move it by a beat (or a second) or by 10 ms. */
function CueRow({ label, value, beat, onMove }: {
    label: string;
    value: string;
    /** Seconds per beat of the track, null without a beat grid. */
    beat: number | null;
    onMove: (seconds: number) => void;
}) {
    const big = beat ?? 1;
    const unit = beat ? 'beat' : 's';
    return (
        <View className="flex-row items-center py-1.5">
            <View className="flex-1 mr-1">
                <Text className="text-gray-400 text-[11px]">{label}</Text>
                <Text className="text-white text-sm font-bold" style={{ fontVariant: ['tabular-nums'] }}>{value}</Text>
            </View>
            <StepButton label={`−1 ${unit}`} hint={`${label}: earlier by 1 ${unit}`} onPress={() => onMove(-big)} />
            <StepButton label="−10 ms" hint={`${label}: earlier by 10 ms`} onPress={() => onMove(-0.01)} />
            <StepButton label="+10 ms" hint={`${label}: later by 10 ms`} onPress={() => onMove(0.01)} />
            <StepButton label={`+1 ${unit}`} hint={`${label}: later by 1 ${unit}`} onPress={() => onMove(big)} />
        </View>
    );
}

/**
 * Full-screen editor for the handoff into one queued track: two waveforms on
 * the blend, its length and cue points, ready-made transitions, and what
 * volume, EQ, filter and effect do across it, as named shapes or drawn curves.
 * What the preview plays is what the room will hear.
 * Mount it per track (keyed by uid) — its draft is initialised on mount.
 */
export default function TransitionEditor({
    visible, from: fromTrack, to: toTrack, defaultLabel, audioAvailable, onSave, onSaveAll, onRemove, onClose
}: Props) {
    const fromAnalysis = useTrackAnalysis(fromTrack.videoId);
    const toAnalysis = useTrackAnalysis(toTrack.videoId);
    const fromFull = fromAnalysis.status === 'ready' ? fromAnalysis.analysis : null;
    const toFull = toAnalysis.status === 'ready' ? toAnalysis.analysis : null;
    const from = { ...fromTrack, analysis: fromTrack.analysis ?? fromFull };
    const to = { ...toTrack, analysis: toTrack.analysis ?? toFull };

    // Nothing set yet: the automatic transition, following the analysis as it comes in
    const suggested: TransitionSpec = { ...suggestTransition(from, to), fromVideoId: from.videoId };
    const [draft, setDraft] = useState<TransitionSpec | null>(() => (toTrack.transition?.auto ? null : toTrack.transition ?? null));
    const [past, setPast] = useState<(TransitionSpec | null)[]>([]);
    // Set for another outgoing track, it plays back on the beat (see resolveTransition): show it like that
    const spec = !draft ? suggested
        : draft.fromVideoId && draft.fromVideoId !== from.videoId ? { ...draft, ...alignCues(draft, from, to), fromVideoId: from.videoId }
            : draft;

    const [page, setPage] = useState<AutomationPage>('volume');
    const [band, setBand] = useState<EqBand>('low');
    const [mode, setMode] = useState<StageMode>('move');
    const [snap, setSnap] = useState(true);
    const hasGrid = beatPeriod(from) !== null || beatPeriod(to) !== null;

    const resolved = materialize(spec, from, to);
    const engineAvailable = audioAvailable && isAudioEngineSupported();
    /** Outgoing rate once beat-matched (1 without a tempo match). */
    const outRate = resolved.tempo?.rate ?? 1;
    // Laid out on the outgoing track the way it plays
    const layout = from.analysis ? planMixOut(from, from.analysis.duration, resolved, outRate) : null;

    const replace = (next: TransitionSpec | null) => {
        setPast(p => [...p, draft]);
        setDraft(next);
    };
    const setCues = (cues: Pick<TransitionSpec, 'outroTrim' | 'introSkip'>) => replace({ ...spec, ...cues, fromVideoId: from.videoId });
    const change = (patch: Partial<TransitionSpec>) => replace({ ...adjust(spec, patch, from, to), fromVideoId: from.videoId });
    const undo = () => {
        setDraft(past[past.length - 1]);
        setPast(p => p.slice(0, -1));
    };

    const inBars = (bars: number): Pick<TransitionSpec, 'bars' | 'seconds'> =>
        (from.bpm ? { bars, seconds: undefined } : { bars: undefined, seconds: bars * 2 });

    const choosePreset = (preset: Exclude<MixPreset, 'custom'>) => {
        if (preset === 'auto') return replace(suggested);
        // Echo, vinyl stop, … only work short; the next one gets its length back
        const short = PRESET_BARS[preset];
        const wasShort = PRESET_BARS[spec.preset] !== undefined;
        const length = short ? inBars(short) : wasShort ? { bars: suggested.bars, seconds: suggested.seconds } : {};
        change({ preset, automation: PRESET_AUTOMATION[preset](), ...length });
    };

    // --- preview (local playback of the blend via the audio engine) ---
    const [previewTime, setPreviewTime] = useState<number | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const handle = useRef<PreviewHandle | null>(null);
    // Counts requests: one that was stopped or replaced while its audio loaded stays silent
    const request = useRef(0);
    const previewAvailable = engineAvailable && !!fromFull && !!toFull && !!from.videoId;
    const analysing = fromAnalysis.status === 'pending' || toAnalysis.status === 'pending';
    const withoutAudio = [
        from.videoId && fromAnalysis.status === 'unavailable' && from.title,
        toAnalysis.status === 'unavailable' && to.title
    ].filter(Boolean);

    const stopPreview = () => {
        request.current++;
        handle.current?.stop();
        handle.current = null;
        setPreviewTime(null);
        setPreviewLoading(false);
    };
    useEffect(() => () => {
        request.current++;
        handle.current?.stop();
    }, []);

    const startPreview = async () => {
        if (!layout || !from.videoId) return;
        const id = ++request.current;
        const outBpm = from.bpm || from.analysis?.bpm;
        setPreviewError(null);
        setPreviewLoading(!handle.current);
        try {
            const h = await previewTransition({
                fromVideoId: from.videoId, toVideoId: to.videoId,
                spec: { ...resolved, length: layout.length },
                mixStart: layout.blendStart, inStart: reshape(resolved, { length: layout.length }).introSkip,
                preroll: previewPreroll(PREROLL, resolved.tempo), postroll: POSTROLL,
                bpm: outBpm ? outBpm * outRate : null
            });
            if (request.current !== id) return h.stop();
            handle.current = h;
            const timer = setInterval(() => setPreviewTime(h.blendTime()), 50);
            h.done.finally(() => {
                clearInterval(timer);
                if (handle.current === h) {
                    handle.current = null;
                    setPreviewTime(null);
                }
            });
        } catch (e: any) {
            if (request.current === id) setPreviewError(e?.message || 'Preview failed');
        }
        if (request.current === id) setPreviewLoading(false);
    };

    // A change while the preview runs is heard right away
    const heard = JSON.stringify([resolved, layout]);
    const heardRef = useRef(heard);
    useEffect(() => {
        if (heardRef.current === heard) return;
        heardRef.current = heard;
        if (!handle.current && !previewLoading) return;
        const timer = setTimeout(startPreview, PREVIEW_RESTART_MS);
        return () => clearTimeout(timer);
        // Only a change of what is heard counts
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [heard]);

    // --- length, cue points, compatibility ---
    const stepLength = (step: 1 | -1) => (spec.bars
        ? change({ bars: clamp(spec.bars + step * 0.25, 0.25, MAX_BARS) })
        : change({ seconds: clamp(Math.round(((spec.seconds ?? 0) + step * 0.5) * 2) / 2, 0, MAX_TRANSITION_SECONDS) }));
    const switchUnit = () => change(spec.bars
        ? { bars: undefined, seconds: Math.round(resolved.length * 2) / 2 }
        : { bars: clamp(Math.round((resolved.length * (from.bpm ?? 0) * outRate) / 60) / 4, 0.25, MAX_BARS), seconds: undefined });

    const moveOut = (seconds: number) => {
        const trim = clamp(spec.outroTrim - seconds, -MAX_CUE_SECONDS, MAX_CUE_SECONDS);
        // Not past the end of the track, where the blend couldn't follow
        const last = from.analysis ? from.analysis.audioEnd - from.analysis.duration : 0;
        setCues({ outroTrim: Math.max(last, trim), introSkip: spec.introSkip });
    };
    const moveIn = (seconds: number) =>
        setCues({ outroTrim: spec.outroTrim, introSkip: clamp(spec.introSkip + seconds, -resolved.length, MAX_CUE_SECONDS) });
    /** Where the next track is as it's first heard, which may be some way into the mix. */
    const entry = Math.max(0, resolved.introSkip + entryPoint(resolved.automation.volume.lane.in) * resolved.length);
    const before = (seconds: number) => (seconds > 0 ? `${seconds.toFixed(2)}s before the end` : 'at the end');

    const gap = layout ? beatGap(resolved, from, to, layout.blendStart) : null;
    const delta = tempoDelta(from.bpm, to.bpm);
    const rate = matchRate(from.bpm, to.bpm);
    // Pitch follows tempo: with a tempo match the outgoing key is heard shifted
    const heardKey = resolved.tempo ? keyAtRate(from.key, resolved.tempo.rate) : from.key;
    const harmonic = keysCompatible(heardKey, to.key);
    const fromCam = toCamelot(heardKey);
    const toCam = toCamelot(to.key);

    const leave = (action: () => void) => { stopPreview(); action(); };

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={() => leave(onClose)}>
            <View className="flex-1 bg-[#121212]">
                <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', flex: 1 }}>
                    {/* Header */}
                    <View className="flex-row items-center px-4 pt-4 pb-2">
                        <TouchableOpacity onPress={() => leave(onClose)} className="p-1" accessibilityLabel="Close">
                            <Ionicons name="close" size={28} color="white" />
                        </TouchableOpacity>
                        <View className="flex-1" />
                        <TouchableOpacity
                            onPress={undo}
                            disabled={past.length === 0}
                            className={`mr-2 px-3 py-2 rounded-full bg-[#2A2A2A] ${past.length === 0 ? 'opacity-40' : ''}`}
                            accessibilityLabel="Undo"
                        >
                            <Ionicons name="arrow-undo" size={16} color="white" />
                        </TouchableOpacity>
                        {hasGrid && (
                            <TouchableOpacity
                                onPress={() => setSnap(s => !s)}
                                className="mr-2 px-3 py-2 rounded-full bg-[#2A2A2A]"
                                accessibilityLabel="Snap to beat"
                                accessibilityState={{ selected: snap }}
                            >
                                <Ionicons name="magnet" size={16} color={snap ? SPARKLE_GREEN : '#6B7280'} />
                            </TouchableOpacity>
                        )}
                        {!!toTrack.transition && (
                            <TouchableOpacity onPress={() => leave(onRemove)} className="mr-2 px-3 py-2 rounded-full bg-[#2A2A2A]">
                                <Text className="text-gray-300 text-xs font-bold">Use default</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            onPress={() => leave(() => onSave(spec))}
                            style={{ backgroundColor: SPARKLE_GREEN }}
                            className="px-5 py-2 rounded-full"
                        >
                            <Text className="text-black font-bold">Save</Text>
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}>
                        {from.videoId ? (
                            <TrackRow videoId={from.videoId} title={from.title} subtitle="Mixing out" meta={from} />
                        ) : (
                            <Text className="text-white text-base">{from.title}</Text>
                        )}

                        {/* Waveforms + blend window */}
                        <View className="mt-2 mb-1">
                            <MixStage
                                from={fromFull}
                                to={toFull}
                                length={resolved.length}
                                outroTrim={spec.outroTrim}
                                introSkip={spec.introSkip}
                                automation={resolved.automation}
                                page={page}
                                band={band}
                                mode={mode}
                                onModeChange={setMode}
                                outRate={outRate}
                                snap={snap}
                                onCuesChange={setCues}
                                onAutomationChange={(automation) => change({ automation, preset: 'custom' })}
                                preview={previewTime !== null ? 'playing' : previewLoading ? 'loading' : 'off'}
                                previewTime={previewTime}
                                onPreviewToggle={() => (handle.current || previewLoading ? stopPreview() : startPreview())}
                                previewAvailable={previewAvailable}
                            />
                        </View>

                        <TrackRow videoId={to.videoId} title={to.title} subtitle="Mixing in" meta={to} />

                        {/* How the two go together */}
                        <View className="flex-row flex-wrap">
                            {gap !== null ? (
                                <Text className={`text-xs mr-3 ${Math.abs(gap) <= TIGHT_BEATS_S ? 'text-green-400' : 'text-yellow-400'}`}>
                                    {Math.abs(gap) <= TIGHT_BEATS_S ? 'Beats line up' : `Beats ${Math.round(Math.abs(gap) * 1000)} ms apart`}
                                </Text>
                            ) : delta !== null && !resolved.tempo && (
                                <Text className={`text-xs mr-3 ${delta <= 0.06 ? 'text-green-400' : 'text-yellow-400'}`}>
                                    Tempo {delta <= 0.06 ? 'match' : 'gap'} ({(delta * 100).toFixed(1)}%)
                                </Text>
                            )}
                            {harmonic !== null && fromCam && toCam && (
                                <Text className={`text-xs ${harmonic ? 'text-green-400' : 'text-yellow-400'}`}>
                                    {harmonic ? 'Harmonic' : 'Key clash'} ({fromCam.code} → {toCam.code})
                                </Text>
                            )}
                            {(previewError || (analysing && engineAvailable)) && (
                                <Text className="text-gray-500 text-xs">{previewError ?? 'Preview after analysis'}</Text>
                            )}
                        </View>

                        {/* Length and cue points */}
                        <View className="bg-[#1C1C1C] rounded-2xl px-3 py-2 mt-4">
                            <View className="flex-row items-center py-1.5">
                                <View className="flex-1 mr-1">
                                    <Text className="text-gray-400 text-[11px]">Length</Text>
                                    <Text className="text-white text-sm font-bold">
                                        {describeLength(spec)}
                                        {spec.bars ? <Text className="text-gray-500 font-normal">{`  ${resolved.length.toFixed(1)}s`}</Text> : null}
                                    </Text>
                                </View>
                                {!!from.bpm && (
                                    <StepButton label={spec.bars ? 'in seconds' : 'in bars'} hint="Switch between bars and seconds" onPress={switchUnit} />
                                )}
                                <StepButton label={spec.bars ? '−1 beat' : '−0.5 s'} hint="Shorter" onPress={() => stepLength(-1)} />
                                <StepButton label={spec.bars ? '+1 beat' : '+0.5 s'} hint="Longer" onPress={() => stepLength(1)} />
                            </View>
                            <View className="flex-row flex-wrap mt-1">
                                {spec.bars
                                    ? BAR_OPTIONS.map(b => (
                                        <Chip key={b} label={String(b)} active={spec.bars === b} onPress={() => change({ bars: b })} />
                                    ))
                                    : SECOND_OPTIONS.map(s => (
                                        <Chip key={s} label={s === 0 ? 'No overlap' : `${s}s`} active={spec.seconds === s} onPress={() => change({ seconds: s })} />
                                    ))}
                            </View>
                            <View className="h-px bg-[#2E2E2E]" />
                            <CueRow
                                label="Mix starts at"
                                value={layout ? formatCue(layout.blendStart) : before(spec.outroTrim + resolved.length)}
                                beat={beatPeriod(from)}
                                onMove={moveOut}
                            />
                            <CueRow
                                label="Next track at"
                                value={formatCue(entry)}
                                beat={beatPeriod(to)}
                                onMove={moveIn}
                            />
                            {analysing && (
                                <Text className="text-gray-500 text-xs pb-1">Analysing audio for waveforms, BPM and key…</Text>
                            )}
                            {withoutAudio.length > 0 && (
                                <Text className="text-yellow-600 text-xs pb-1">
                                    Couldn&apos;t get the audio of {withoutAudio.join(' and ')}: no waveform or preview, and
                                    the mix only fades the volume. BPM and key can still be set by hand.
                                </Text>
                            )}
                        </View>

                        <Divider>Transitions</Divider>
                        <PresetGrid selected={spec.preset} auto={suggested.automation} onSelect={choosePreset} />

                        <Divider>Shape</Divider>
                        <AutomationPanel
                            automation={spec.automation}
                            page={page}
                            band={band}
                            drawing={mode === 'draw'}
                            engineAvailable={engineAvailable}
                            onPageChange={setPage}
                            onBandChange={setBand}
                            onChange={(automation) => change({ automation, preset: 'custom' })}
                        />

                        <TempoSection
                            spec={spec}
                            fromBpm={from.bpm ?? null}
                            toBpm={to.bpm ?? null}
                            rate={rate}
                            fromKey={from.key ?? null}
                            toKey={to.key ?? null}
                            engineAvailable={engineAvailable}
                            onChange={(tempo) => change({ tempo })}
                        />

                        <View className="flex-row items-center justify-between mt-6">
                            <Text className="text-gray-600 text-xs flex-1 mr-3">Without a custom transition: {defaultLabel}</Text>
                            <TouchableOpacity onPress={() => leave(() => onSaveAll(spec))} className="bg-[#2A2A2A] px-3 py-2 rounded-full">
                                <Text className="text-gray-200 text-xs font-bold">Use for the whole queue</Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

/**
 * Beat-matching: ramp the outgoing track to the incoming tempo before the blend.
 * Ramp length and where the target tempo is reached are in the outgoing track's bars.
 */
function TempoSection({ spec, fromBpm, toBpm, rate, fromKey, toKey, engineAvailable, onChange }: {
    spec: TransitionSpec;
    fromBpm: number | null;
    toBpm: number | null;
    /** Matching playback rate (null = BPM unknown or too far apart). */
    rate: number | null;
    fromKey: string | null;
    toKey: string | null;
    engineAvailable: boolean;
    onChange: (tempo: TransitionSpec['tempo']) => void;
}) {
    const header = (
        <Divider>Tempo</Divider>
    );
    const note = (text: string) => <>{header}<Text className="text-gray-500 text-xs">{text}</Text></>;

    if (!fromBpm || !toBpm) return note('Set the BPM of both tracks to beat-match them.');
    if (rate === null) return note(`Too far apart to beat-match (${Math.round(fromBpm)} → ${Math.round(toBpm)} BPM, over ±16%).`);
    if (rate === 1) return note(`Same tempo (${Math.round(fromBpm)} BPM): already beat-matched.`);

    const tempo = spec.tempo;
    const target = fromBpm * rate;
    const pct = (rate - 1) * 100;
    const semis = rateSemitones(rate);
    const shifted = keyAtRate(fromKey, rate);
    const fromCam = toCamelot(fromKey);
    const shiftedCam = toCamelot(shifted);
    const harmonic = keysCompatible(shifted, toKey);
    const large = Math.abs(rate - 1) > LARGE_TEMPO_SHIFT;
    const rampSeconds = tempo ? rampDuration(barsToSeconds(tempo.rampBars, fromBpm), rate) : 0;
    const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '±');

    return (
        <>
            {header}
            <View className="flex-row items-center justify-between">
                <View className="flex-shrink mr-3">
                    <Text className="text-white text-base">Match tempo</Text>
                    <Text className="text-gray-400 text-xs mt-0.5">
                        {Math.round(fromBpm)} → {Math.round(target * 10) / 10} BPM ({sign(pct)}{Math.abs(pct).toFixed(1)}%)
                        {Math.abs(target - toBpm) > 0.5 ? ` · ${target < toBpm ? 'half' : 'double'} time of ${Math.round(toBpm)}` : ''}
                    </Text>
                </View>
                <Chip
                    label={tempo ? 'On' : 'Off'}
                    active={!!tempo}
                    onPress={() => onChange(tempo ? undefined : { rampBars: suggestedRampBars(rate) })}
                />
            </View>

            {tempo && (
                <View className="mt-3">
                    <Text className="text-gray-500 text-xs mb-2">
                        Speed {rate > 1 ? 'up' : 'down'} over{rampSeconds ? ` (≈ ${rampSeconds.toFixed(0)}s)` : ''}
                    </Text>
                    <View className="flex-row flex-wrap">
                        {RAMP_OPTIONS.map(b => (
                            <Chip key={b} small label={plural(b, 'bar')} active={tempo.rampBars === b}
                                onPress={() => onChange({ ...tempo, rampBars: b })} />
                        ))}
                    </View>
                    <Text className="text-gray-500 text-xs mb-2">Reach {Math.round(target)} BPM</Text>
                    <View className="flex-row flex-wrap">
                        {HOLD_OPTIONS.map(h => (
                            <Chip key={h} small label={h === 0 ? 'As the mix starts' : `${plural(h, 'bar')} before`}
                                active={(tempo.holdBars ?? 0) === h}
                                onPress={() => onChange(h ? { ...tempo, holdBars: h } : { rampBars: tempo.rampBars })} />
                        ))}
                    </View>
                    <Text className={`text-xs ${large ? 'text-yellow-400' : 'text-gray-500'}`}>
                        Pitch {sign(semis)}{Math.abs(semis).toFixed(1)} semitones
                        {fromCam && shiftedCam && fromCam.code !== shiftedCam.code ? ` · key ${fromCam.code} → ${shiftedCam.code}` : ''}
                        {harmonic === false ? ' (clashes)' : harmonic ? ' (harmonic)' : ''}
                        {large ? ' · large change, the pitch shift will be noticeable' : ''}
                    </Text>
                    {!engineAvailable && (
                        <Text className="text-yellow-600 text-xs mt-1">
                            Needs the audio engine: on YouTube playback the tempo stays as it is.
                        </Text>
                    )}
                </View>
            )}
        </>
    );
}
