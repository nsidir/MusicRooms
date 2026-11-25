import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Bars, FadeCurve, QueueItem, TrackMeta, TransitionPreset, TransitionSpec } from '../../systems/mix/types';
import { autoTransition, barsToSeconds, CURVE_LABELS, materialize, PRESET_LABELS, tempoDelta } from '../../systems/mix/resolve';
import { keysCompatible, toCamelot } from '../../systems/mix/camelot';
import { sampleGains } from '../../systems/mix/curves';
import { ACCENT, Chip, MetaBadges, SectionLabel } from './ui';
import WaveformMixer from './WaveformMixer';
import { AnalysisState, useTrackAnalysis } from '../../services/analysis';

interface Props {
    visible: boolean;
    from: TrackMeta & { title: string; videoId?: string };
    to: QueueItem;
    /** What plays when no custom transition is set, e.g. "Crossfade 6s". */
    defaultLabel: string;
    onSave: (spec: TransitionSpec) => void;
    onRemove: () => void;
    onClose: () => void;
}

const PRESETS: TransitionPreset[] = ['fade', 'rise', 'overlap', 'center_cut', 'cut'];
const CURVES: FadeCurve[] = ['equal_power', 'linear', 's_curve', 'exponential'];
const BAR_OPTIONS: Bars[] = [1, 2, 4, 8, 16];
const SECOND_OPTIONS = [0, 2, 4, 6, 8, 12, 16];
const TRIM_OPTIONS = [0, 5, 10, 15, 30];

const PRESET_HINTS: Record<TransitionPreset, string> = {
    fade: 'Smooth crossfade across the whole length.',
    rise: 'The next track swells in under the current one, which drops out late.',
    overlap: 'Both tracks play at full volume through the middle of the blend.',
    center_cut: 'Both tracks hold, then swap quickly at the halfway point.',
    cut: 'Hard switch — instant when the length is 0.'
};

/** Why the waveform editor isn't showing yet. */
function AnalysisStatus({ states }: { states: AnalysisState[] }) {
    const unavailable = states.find((s): s is Extract<AnalysisState, { status: 'unavailable' }> => s.status === 'unavailable');
    return (
        <View className="flex-row items-center bg-dark rounded-lg px-3 py-2 mb-2 border border-gray-800">
            <Ionicons name={unavailable ? 'information-circle-outline' : 'pulse'} size={14} color="#9CA3AF" />
            <Text className="text-gray-400 text-xs ml-2 flex-1">
                {unavailable
                    ? `Waveforms unavailable: ${unavailable.reason}`
                    : 'Analysing audio for waveforms, BPM and key…'}
            </Text>
        </View>
    );
}

const DEFAULT_SPEC: TransitionSpec = { preset: 'fade', curve: 'equal_power', bars: 8, outroTrim: 0, introSkip: 0 };

/** Fade-out / fade-in curves drawn as two rows of bars. */
function CurvePreview({ preset, curve }: { preset: TransitionPreset; curve: FadeCurve }) {
    const samples = useMemo(() => sampleGains(preset, curve, 28), [preset, curve]);
    const row = (pick: 'out' | 'in', color: string) => (
        <View className="flex-row items-end" style={{ height: 28 }}>
            {samples.map((g, i) => (
                <View key={i} style={{ flex: 1, marginHorizontal: 1, height: Math.max(1, g[pick] * 28), backgroundColor: color, borderRadius: 1 }} />
            ))}
        </View>
    );
    return (
        <View className="bg-dark rounded-lg p-2 border border-gray-800">
            <Text className="text-gray-500 text-[10px] mb-1">Current track</Text>
            {row('out', '#6B7280')}
            <Text className="text-gray-500 text-[10px] mt-2 mb-1">Next track</Text>
            {row('in', ACCENT)}
        </View>
    );
}

/**
 * Edit the handoff into one queued track: preset, volume curve, length, cue points.
 * Mount it per track (keyed by uid) — its draft is initialised on mount.
 */
export default function TransitionEditor({ visible, from, to, defaultLabel, onSave, onRemove, onClose }: Props) {
    const [spec, setSpec] = useState<TransitionSpec>(
        () => to.transition || (from.bpm ? DEFAULT_SPEC : { ...DEFAULT_SPEC, bars: undefined, seconds: 8 })
    );

    const update = (patch: Partial<TransitionSpec>) => setSpec(s => ({ ...s, ...patch, auto: false }));
    const useBars = spec.bars !== undefined;
    const resolved = materialize(spec, from, to);

    // Waveforms for the cue editor (needs the analysis service)
    const fromAnalysis = useTrackAnalysis(from.videoId);
    const toAnalysis = useTrackAnalysis(to.videoId);

    const delta = tempoDelta(from.bpm, to.bpm);
    const harmonic = keysCompatible(from.key, to.key);
    const fromCam = toCamelot(from.key);
    const toCam = toCamelot(to.key);

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View className="flex-1 bg-black/70 justify-center items-center p-4">
                <View className="bg-surface rounded-2xl border border-gray-700 w-full" style={{ maxWidth: 520, maxHeight: '92%' }}>
                    <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
                        <Text className="text-white font-bold text-lg">Transition</Text>
                        <TouchableOpacity onPress={onClose} className="p-1">
                            <Ionicons name="close" size={20} color="#9CA3AF" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
                        {/* From → To */}
                        <View className="bg-dark rounded-lg p-3 border border-gray-800">
                            <View className="flex-row items-center">
                                <Text className="text-gray-300 text-sm flex-1" numberOfLines={1}>{from.title}</Text>
                                <MetaBadges meta={from} />
                            </View>
                            <Ionicons name="arrow-down" size={14} color={ACCENT} style={{ marginVertical: 4 }} />
                            <View className="flex-row items-center">
                                <Text className="text-white text-sm font-bold flex-1" numberOfLines={1}>{to.title}</Text>
                                <MetaBadges meta={to} />
                            </View>
                            {(delta !== null || harmonic !== null) && (
                                <View className="flex-row flex-wrap mt-2">
                                    {delta !== null && (
                                        <Text className={`text-[11px] mr-3 ${delta <= 0.06 ? 'text-green-400' : 'text-yellow-400'}`}>
                                            Tempo {delta <= 0.06 ? 'match' : 'gap'} ({(delta * 100).toFixed(1)}%)
                                        </Text>
                                    )}
                                    {harmonic !== null && fromCam && toCam && (
                                        <Text className={`text-[11px] ${harmonic ? 'text-green-400' : 'text-yellow-400'}`}>
                                            {harmonic ? 'Harmonic' : 'Key clash'} ({fromCam.code} → {toCam.code})
                                        </Text>
                                    )}
                                </View>
                            )}
                        </View>

                        <View className="flex-row items-center justify-between mt-3">
                            <Text className="text-gray-500 text-xs flex-1">Without a custom transition: {defaultLabel}</Text>
                            <TouchableOpacity
                                onPress={() => setSpec(autoTransition(from, to))}
                                className="flex-row items-center bg-gray-800 px-2 py-1 rounded-lg"
                            >
                                <Ionicons name="sparkles" size={12} color={ACCENT} />
                                <Text className="text-gray-300 text-xs font-bold ml-1">Suggest</Text>
                            </TouchableOpacity>
                        </View>

                        <SectionLabel>Preset</SectionLabel>
                        <View className="flex-row flex-wrap">
                            {PRESETS.map(p => (
                                <Chip key={p} label={PRESET_LABELS[p]} active={spec.preset === p} onPress={() => update({ preset: p })} />
                            ))}
                        </View>
                        <Text className="text-gray-500 text-xs mb-2">{PRESET_HINTS[spec.preset]}</Text>

                        <SectionLabel>Volume curve</SectionLabel>
                        <View className="flex-row flex-wrap">
                            {CURVES.map(c => (
                                <Chip key={c} label={CURVE_LABELS[c]} active={spec.curve === c} onPress={() => update({ curve: c })} />
                            ))}
                        </View>
                        <CurvePreview preset={spec.preset} curve={spec.curve} />

                        <SectionLabel>Length</SectionLabel>
                        <View className="flex-row mb-2">
                            <Chip
                                small
                                label="Bars"
                                active={useBars}
                                onPress={() => update({ bars: spec.bars ?? 8, seconds: undefined })}
                            />
                            <Chip
                                small
                                label="Seconds"
                                active={!useBars}
                                onPress={() => update({ bars: undefined, seconds: Math.round(resolved.length) })}
                            />
                        </View>
                        <View className="flex-row flex-wrap">
                            {useBars
                                ? BAR_OPTIONS.map(b => (
                                    <Chip key={b} label={`${b} bar${b === 1 ? '' : 's'}`} active={spec.bars === b} onPress={() => update({ bars: b })} />
                                ))
                                : SECOND_OPTIONS.map(s => (
                                    <Chip key={s} label={`${s}s`} active={spec.seconds === s} onPress={() => update({ seconds: s })} />
                                ))}
                        </View>
                        <Text className="text-gray-500 text-xs">
                            {useBars && spec.bars
                                ? from.bpm
                                    ? `${spec.bars} bars at ${Math.round(from.bpm)} BPM ≈ ${barsToSeconds(spec.bars, from.bpm).toFixed(1)}s`
                                    : `No BPM on the current track — assuming 120 BPM (≈ ${resolved.length.toFixed(1)}s). Tag its BPM for exact bars.`
                                : `${resolved.length.toFixed(0)}s blend`}
                        </Text>

                        <SectionLabel>Cue points</SectionLabel>
                        {fromAnalysis.status === 'ready' && toAnalysis.status === 'ready' ? (
                            <WaveformMixer
                                from={fromAnalysis.analysis}
                                to={toAnalysis.analysis}
                                length={resolved.length}
                                outroTrim={spec.outroTrim}
                                introSkip={spec.introSkip}
                                onChange={(cues) => update(cues)}
                            />
                        ) : (
                            <View>
                                <AnalysisStatus states={[fromAnalysis, toAnalysis]} />
                                <Text className="text-gray-400 text-xs mb-2">Mix out — how early before the current track&apos;s music ends</Text>
                                <View className="flex-row flex-wrap">
                                    {TRIM_OPTIONS.map(s => (
                                        <Chip key={s} label={s === 0 ? 'At the end' : `${s}s early`} active={spec.outroTrim === s} onPress={() => update({ outroTrim: s })} />
                                    ))}
                                </View>
                                <Text className="text-gray-400 text-xs mb-2">Mix in — how far into the next track&apos;s music</Text>
                                <View className="flex-row flex-wrap">
                                    {TRIM_OPTIONS.map(s => (
                                        <Chip key={s} label={s === 0 ? 'From the start' : `${s}s in`} active={spec.introSkip === s} onPress={() => update({ introSkip: s })} />
                                    ))}
                                </View>
                            </View>
                        )}
                    </ScrollView>

                    <View className="flex-row justify-between px-4 py-3 border-t border-gray-800">
                        <TouchableOpacity onPress={onRemove} disabled={!to.transition} className={`px-3 py-2 ${to.transition ? '' : 'opacity-30'}`}>
                            <Text className="text-gray-400 font-bold text-sm">Use default</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => onSave(spec)} className="bg-primary px-5 py-2 rounded-lg">
                            <Text className="text-white font-bold text-sm">Save transition</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
