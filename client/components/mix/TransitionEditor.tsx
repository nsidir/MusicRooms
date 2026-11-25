import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Bars, QueueItem, TrackMeta, TransitionSpec } from '../../systems/mix/types';
import { autoTransition, barsToSeconds, materialize, tempoDelta } from '../../systems/mix/resolve';
import { keysCompatible, toCamelot } from '../../systems/mix/camelot';
import { Automation, MixPreset, PRESET_AUTOMATION, PRESET_LABELS } from '../../systems/mix/automation';
import { isAudioEngineSupported, PreviewHandle, previewTransition } from '../../systems/audio/preview';
import { useTrackAnalysis } from '../../services/analysis';
import MixStage, { AutomationPage } from './MixStage';
import AutomationSheet, { PAGE_TITLES, PAGES, pageValue } from './AutomationSheet';
import { TrackRow } from './TrackRow';
import { Chip, PAGE_COLORS, SPARKLE_GREEN } from './ui';

interface Props {
    visible: boolean;
    from: TrackMeta & { title: string; videoId?: string };
    to: QueueItem;
    /** What plays when no custom transition is set, e.g. "Crossfade 6s". */
    defaultLabel: string;
    /** The room's server can stream audio to the engine (EQ / filters / preview). */
    audioAvailable: boolean;
    onSave: (spec: TransitionSpec) => void;
    onRemove: () => void;
    onClose: () => void;
}

const PRESETS: MixPreset[] = ['auto', 'fade', 'rise', 'blend', 'cut'];
const BAR_OPTIONS: Bars[] = [1, 2, 4, 8, 16];
const SECOND_OPTIONS = [0, 2, 4, 6, 8, 12, 16];
const TRIM_OPTIONS = [0, 5, 10, 15, 30];
const ZOOMS = [8, 16, 32];
const PREROLL = 4;
const POSTROLL = 4;

/**
 * Full-screen editor for the handoff into one queued track: two waveforms on
 * the blend, length in bars, presets (Auto / Fade / Rise / Blend / Cut), and
 * Volume / EQ / Filter / Effects pages with named options or custom curves.
 * Mount it per track (keyed by uid) — its draft is initialised on mount.
 */
export default function TransitionEditor({ visible, from, to, defaultLabel, audioAvailable, onSave, onRemove, onClose }: Props) {
    const [spec, setSpec] = useState<TransitionSpec>(() => to.transition || autoTransition(from, to));
    const [page, setPage] = useState<AutomationPage>('volume');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [customizing, setCustomizing] = useState(false);
    const [lengthOpen, setLengthOpen] = useState(false);
    const [zoom, setZoom] = useState(16);
    const [snap, setSnap] = useState(true);

    const fromAnalysis = useTrackAnalysis(from.videoId);
    const toAnalysis = useTrackAnalysis(to.videoId);
    const fromFull = fromAnalysis.status === 'ready' ? fromAnalysis.analysis : null;
    const toFull = toAnalysis.status === 'ready' ? toAnalysis.analysis : null;
    const hasGrid = !!(fromFull?.bpm || toFull?.bpm);

    const resolved = materialize(spec, from, to);
    const engineAvailable = audioAvailable && isAudioEngineSupported();

    const update = (patch: Partial<TransitionSpec>) => setSpec(s => ({ ...s, ...patch, auto: false }));
    const setAutomation = (automation: Automation) => update({ automation, preset: 'custom' });

    const choosePreset = (preset: MixPreset) => {
        if (preset === 'auto') {
            const auto = autoTransition(from, to);
            setSpec(s => ({ ...s, preset: 'auto', automation: auto.automation, bars: auto.bars, seconds: auto.seconds, auto: false }));
        } else if (preset !== 'custom') {
            update({ preset, automation: PRESET_AUTOMATION[preset]() });
        }
        setCustomizing(false);
    };

    // --- preview (local playback of the blend via the audio engine) ---
    const [previewTime, setPreviewTime] = useState<number | null>(null);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const handle = useRef<PreviewHandle | null>(null);
    const previewAvailable = engineAvailable && !!fromFull && !!toFull && !!from.videoId;

    const stopPreview = () => {
        handle.current?.stop();
        handle.current = null;
        setPreviewTime(null);
    };
    useEffect(() => () => handle.current?.stop(), []);

    const togglePreview = async () => {
        if (handle.current) return stopPreview();
        if (!fromFull || !toFull || !from.videoId) return;
        setPreviewError(null);
        const mixStart = fromFull.audioEnd - spec.outroTrim - resolved.length;
        try {
            const h = await previewTransition({
                fromVideoId: from.videoId, toVideoId: to.videoId, spec: resolved,
                mixStart, inStart: resolved.introSkip, preroll: PREROLL, postroll: POSTROLL
            });
            handle.current = h;
            const total = PREROLL + resolved.length + POSTROLL;
            const timer = setInterval(() => setPreviewTime(-PREROLL + h.progress() * total), 50);
            h.done.finally(() => {
                clearInterval(timer);
                if (handle.current === h) {
                    handle.current = null;
                    setPreviewTime(null);
                }
            });
        } catch (e: any) {
            setPreviewError(e?.message || 'Preview failed');
        }
    };

    // --- length / compatibility ---
    const lengthLabel = spec.bars ? `${spec.bars} bar${spec.bars === 1 ? '' : 's'}` : `${spec.seconds ?? 0}s`;
    const delta = tempoDelta(from.bpm, to.bpm);
    const harmonic = keysCompatible(from.key, to.key);
    const fromCam = toCamelot(from.key);
    const toCam = toCamelot(to.key);

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
            <View className="flex-1 bg-[#121212]">
                <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', flex: 1 }}>
                    {/* Header */}
                    <View className="flex-row items-center px-4 pt-4 pb-2">
                        <TouchableOpacity onPress={() => { stopPreview(); onClose(); }} className="p-1" accessibilityLabel="Close">
                            <Ionicons name="close" size={28} color="white" />
                        </TouchableOpacity>
                        <View className="flex-1" />
                        {hasGrid && (
                            <TouchableOpacity onPress={() => setSnap(s => !s)} className={`mr-2 px-3 py-2 rounded-full ${snap ? 'bg-[#2A2A2A]' : ''}`} accessibilityLabel="Snap to beat">
                                <Ionicons name="magnet" size={16} color={snap ? SPARKLE_GREEN : '#6B7280'} />
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            onPress={() => setZoom(z => ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length])}
                            className="mr-2 px-3 py-2 rounded-full bg-[#2A2A2A]"
                            accessibilityLabel="Zoom"
                        >
                            <Ionicons name="search" size={16} color="white" />
                        </TouchableOpacity>
                        {!!to.transition && (
                            <TouchableOpacity onPress={() => { stopPreview(); onRemove(); }} className="mr-2 px-3 py-2 rounded-full bg-[#2A2A2A]">
                                <Text className="text-gray-300 text-xs font-bold">Use default</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            onPress={() => { stopPreview(); onSave(spec); }}
                            style={{ backgroundColor: SPARKLE_GREEN }}
                            className="px-5 py-2 rounded-full"
                        >
                            <Text className="text-black font-bold">Save</Text>
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }} scrollEnabled={!customizing}>
                        {from.videoId ? (
                            <TrackRow videoId={from.videoId} title={from.title} subtitle="Mixing out" meta={{ ...from, analysis: from.analysis ?? fromFull ?? undefined }} />
                        ) : (
                            <Text className="text-white text-base">{from.title}</Text>
                        )}

                        {/* Waveforms + blend window */}
                        <View className="mt-4 mb-2">
                            <MixStage
                                from={fromFull}
                                to={toFull}
                                length={resolved.length}
                                outroTrim={spec.outroTrim}
                                introSkip={spec.introSkip}
                                automation={spec.automation}
                                page={page}
                                customizing={customizing}
                                snap={snap && hasGrid}
                                zoom={zoom}
                                onCuesChange={(cues) => update(cues)}
                                onAutomationChange={setAutomation}
                                previewing={previewTime != null}
                                previewTime={previewTime}
                                onPreviewToggle={togglePreview}
                                previewAvailable={previewAvailable}
                            />
                            <View className="items-center" style={{ marginTop: customizing ? 30 : 12 }}>
                                <TouchableOpacity onPress={() => setLengthOpen(o => !o)} className="flex-row items-center bg-[#2A2A2A] px-4 py-2 rounded-xl">
                                    <Text className="text-white font-bold">{lengthLabel}</Text>
                                    <Ionicons name={lengthOpen ? 'chevron-up' : 'chevron-down'} size={14} color="#ccc" style={{ marginLeft: 6 }} />
                                </TouchableOpacity>
                                {lengthOpen && (
                                    <View className="flex-row flex-wrap justify-center mt-2">
                                        {from.bpm
                                            ? BAR_OPTIONS.map(b => (
                                                <Chip key={b} small label={`${b} bar${b === 1 ? '' : 's'}`} active={spec.bars === b}
                                                    onPress={() => { update({ bars: b, seconds: undefined }); setLengthOpen(false); }} />
                                            ))
                                            : SECOND_OPTIONS.map(sec => (
                                                <Chip key={sec} small label={`${sec}s`} active={!spec.bars && spec.seconds === sec}
                                                    onPress={() => { update({ bars: undefined, seconds: sec }); setLengthOpen(false); }} />
                                            ))}
                                    </View>
                                )}
                                <Text className="text-gray-500 text-[11px] mt-1">
                                    {spec.bars && from.bpm
                                        ? `≈ ${barsToSeconds(spec.bars, from.bpm).toFixed(1)}s at ${Math.round(from.bpm)} BPM`
                                        : `${resolved.length.toFixed(1)}s`}
                                    {!previewAvailable && engineAvailable ? '  ·  preview after analysis' : ''}
                                    {previewError ? `  ·  ${previewError}` : ''}
                                </Text>
                            </View>
                        </View>

                        <TrackRow videoId={to.videoId} title={to.title} subtitle="Mixing in" meta={{ ...to, analysis: to.analysis ?? toFull ?? undefined }} />

                        {(delta !== null || harmonic !== null) && (
                            <View className="flex-row flex-wrap mt-1">
                                {delta !== null && (
                                    <Text className={`text-xs mr-3 ${delta <= 0.06 ? 'text-green-400' : 'text-yellow-400'}`}>
                                        Tempo {delta <= 0.06 ? 'match' : 'gap'} ({(delta * 100).toFixed(1)}%)
                                    </Text>
                                )}
                                {harmonic !== null && fromCam && toCam && (
                                    <Text className={`text-xs ${harmonic ? 'text-green-400' : 'text-yellow-400'}`}>
                                        {harmonic ? 'Harmonic' : 'Key clash'} ({fromCam.code} → {toCam.code})
                                    </Text>
                                )}
                            </View>
                        )}

                        {customizing ? (
                            <View className="flex-row items-center justify-between bg-[#282828] rounded-xl px-4 py-3 mt-4">
                                <View className="flex-row items-center">
                                    <View style={{ width: 5, height: 20, borderRadius: 3, backgroundColor: PAGE_COLORS[page] }} />
                                    <Text className="text-white font-bold ml-3">Customizing {PAGE_TITLES[page]}{page === 'eq' ? ' (bass)' : ''}</Text>
                                </View>
                                <TouchableOpacity onPress={() => setCustomizing(false)}>
                                    <Text style={{ color: SPARKLE_GREEN }} className="font-bold">Done</Text>
                                </TouchableOpacity>
                            </View>
                        ) : sheetOpen ? (
                            <View className="mt-4">
                                <AutomationSheet
                                    automation={spec.automation}
                                    page={page}
                                    engineAvailable={engineAvailable}
                                    onPageChange={setPage}
                                    onChange={setAutomation}
                                    onCustomize={(p) => { setPage(p); setSheetOpen(false); setCustomizing(true); }}
                                    onClose={() => setSheetOpen(false)}
                                />
                            </View>
                        ) : (
                            <>
                                {/* Presets */}
                                <View className="flex-row items-center mt-6 mb-3">
                                    <View className="flex-1 h-px bg-gray-700" />
                                    <Text className="text-gray-400 mx-3">Presets</Text>
                                    <View className="flex-1 h-px bg-gray-700" />
                                </View>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                    {PRESETS.map(p => {
                                        const active = spec.preset === p;
                                        return (
                                            <TouchableOpacity
                                                key={p}
                                                onPress={() => choosePreset(p)}
                                                className={`flex-row items-center justify-center rounded-lg mr-3 ${active ? 'bg-white' : 'bg-[#2A2A2A]'}`}
                                                style={{ width: 110, height: 52 }}
                                            >
                                                {p === 'auto' && <Ionicons name="sparkles" size={16} color={active ? '#111' : 'white'} style={{ marginRight: 6 }} />}
                                                <Text className={`text-base ${active ? 'text-black font-bold' : 'text-white'}`}>{PRESET_LABELS[p]}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>

                                {/* Volume / EQ / Filter / Effects */}
                                <View className="mt-5">
                                    {PAGES.map(p => (
                                        <TouchableOpacity
                                            key={p}
                                            onPress={() => { setPage(p); setSheetOpen(true); }}
                                            className="flex-row items-center justify-between py-4"
                                        >
                                            <View className="flex-row items-center">
                                                <View style={{ width: 4, height: 22, borderRadius: 2, backgroundColor: PAGE_COLORS[p] }} />
                                                <Text className="text-white text-lg ml-3">{PAGE_TITLES[p]}</Text>
                                                {p !== 'volume' && !engineAvailable && (
                                                    <Ionicons name="information-circle-outline" size={14} color="#A16207" style={{ marginLeft: 6 }} />
                                                )}
                                            </View>
                                            <View className="flex-row items-center flex-shrink ml-4">
                                                <Text className="text-gray-400 text-base mr-2" numberOfLines={1}>{pageValue(spec.automation, p)}</Text>
                                                <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                                            </View>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                {/* Cue points without waveforms */}
                                {(!fromFull || !toFull) && (
                                    <View className="mt-4">
                                        <Text className="text-gray-400 text-xs mb-2">
                                            {fromAnalysis.status === 'pending' || toAnalysis.status === 'pending'
                                                ? 'Analysing audio for waveforms, BPM and key… meanwhile:'
                                                : 'Waveforms unavailable — set cue points here:'}
                                        </Text>
                                        <Text className="text-gray-500 text-xs mb-2">Mix out — how early before the current track&apos;s music ends</Text>
                                        <View className="flex-row flex-wrap">
                                            {TRIM_OPTIONS.map(s => (
                                                <Chip key={s} small label={s === 0 ? 'At the end' : `${s}s early`} active={spec.outroTrim === s} onPress={() => update({ outroTrim: s })} />
                                            ))}
                                        </View>
                                        <Text className="text-gray-500 text-xs mb-2">Mix in — how far into the next track&apos;s music</Text>
                                        <View className="flex-row flex-wrap">
                                            {TRIM_OPTIONS.map(s => (
                                                <Chip key={s} small label={s === 0 ? 'From the start' : `${s}s in`} active={spec.introSkip === s} onPress={() => update({ introSkip: s })} />
                                            ))}
                                        </View>
                                    </View>
                                )}

                                <Text className="text-gray-600 text-xs mt-4">Without a custom transition: {defaultLabel}</Text>
                            </>
                        )}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}
