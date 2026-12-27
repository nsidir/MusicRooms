import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
    Automation, DEFAULT_EFFECT_START, EFFECT_LABELS, EffectShape, EQ_LABELS, EqShape, eqShape,
    FILTER_LABELS, FilterShape, filterShape, FilterType, VOLUME_LABELS, VolumeShape, volumeShape
} from '../../systems/mix/automation';
import { AutomationPage, EqBand } from './MixStage';
import { Chip, PAGE_COLORS } from './ui';

const PAGES: AutomationPage[] = ['volume', 'eq', 'filter', 'effect'];
const PAGE_TITLES: Record<AutomationPage, string> = { volume: 'Volume', eq: 'EQ', filter: 'Filter', effect: 'Effect' };
const PAGE_LABELS: Record<AutomationPage, Record<string, string>> = {
    volume: VOLUME_LABELS, eq: EQ_LABELS, filter: FILTER_LABELS, effect: EFFECT_LABELS
};
const BANDS: { band: EqBand; label: string }[] = [
    { band: 'low', label: 'Low' }, { band: 'mid', label: 'Mid' }, { band: 'high', label: 'High' }
];
const FILTER_TYPES: { type: FilterType | null; label: string }[] = [
    { type: null, label: 'Off' }, { type: 'lowpass', label: 'Low-pass' }, { type: 'highpass', label: 'High-pass' }
];
const EFFECT_STARTS = [0, 0.25, 0.5, 0.75, 0.9];
const ECHO_BEATS = [{ beats: 0.25, label: '¼' }, { beats: 0.5, label: '½' }, { beats: 0.75, label: '¾' }, { beats: 1, label: '1' }, { beats: 2, label: '2' }];

/** Apply a named option of a page. */
const applyOption = (a: Automation, page: AutomationPage, option: string): Automation => {
    switch (page) {
        case 'volume': return { ...a, volume: { shape: option as VolumeShape, lane: volumeShape(option as Exclude<VolumeShape, 'custom'>) } };
        case 'eq': return { ...a, eq: eqShape(option as Exclude<EqShape, 'custom'>) };
        case 'filter': return { ...a, filter: filterShape(option as Exclude<FilterShape, 'custom'>) };
        case 'effect': return { ...a, effect: { ...a.effect, shape: option as EffectShape } };
    }
};

interface Props {
    automation: Automation;
    page: AutomationPage;
    band: EqBand;
    /** Curves are being drawn on the stage: offers what they apply to. */
    drawing: boolean;
    /** The audio engine plays here; without it only the volume is heard. */
    engineAvailable: boolean;
    onPageChange: (page: AutomationPage) => void;
    onBandChange: (band: EqBand) => void;
    onChange: (automation: Automation) => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <View className="flex-row items-start mt-1">
            <Text className="text-gray-400 text-xs" style={{ width: 72, paddingTop: 7 }}>{label}</Text>
            <View className="flex-row flex-wrap flex-1">{children}</View>
        </View>
    );
}

/** What volume, EQ, filter and effect do across the blend: a tab each, with ready-made shapes. */
export default function AutomationPanel({
    automation, page, band, drawing, engineAvailable, onPageChange, onBandChange, onChange
}: Props) {
    const { filter, effect } = automation;
    const labels = PAGE_LABELS[page];

    const filterRow = (label: string, key: 'outType' | 'inType') => (
        <Row label={label}>
            {FILTER_TYPES.map(({ type, label: name }) => (
                <Chip key={name} label={name} active={filter[key] === type}
                    onPress={() => onChange({ ...automation, filter: { ...filter, shape: 'custom', [key]: type } })} />
            ))}
        </Row>
    );

    return (
        <View className="bg-[#1C1C1C] rounded-2xl p-3">
            <View className="flex-row mb-3">
                {PAGES.map(p => {
                    const shape = automation[p].shape;
                    return (
                        <TouchableOpacity
                            key={p}
                            onPress={() => onPageChange(p)}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: p === page }}
                            className={`flex-1 rounded-lg px-1 py-2 ${p === page ? 'bg-[#2E2E2E]' : ''}`}
                            style={{ borderBottomWidth: 3, borderBottomColor: p === page ? PAGE_COLORS[p] : 'transparent' }}
                        >
                            <Text className={`text-center text-sm font-bold ${p === page ? 'text-white' : 'text-gray-400'}`}>{PAGE_TITLES[p]}</Text>
                            <Text className="text-center text-[10px] text-gray-500 mt-0.5" numberOfLines={1}>{PAGE_LABELS[p][shape]}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {page !== 'volume' && !engineAvailable && (
                <Text className="text-yellow-500/80 text-xs mb-3">
                    Not heard here: this device plays the YouTube audio, which can only change volume.
                </Text>
            )}

            <View className="flex-row flex-wrap">
                {Object.keys(labels).filter(option => option !== 'custom').map(option => (
                    <Chip key={option} label={labels[option]} active={automation[page].shape === option}
                        onPress={() => onChange(applyOption(automation, page, option))} />
                ))}
                {automation[page].shape === 'custom' && <Chip label="Custom" active />}
            </View>

            {page === 'eq' && drawing && (
                <Row label="Draw">
                    {BANDS.map(b => <Chip key={b.band} label={b.label} active={band === b.band} onPress={() => onBandChange(b.band)} />)}
                </Row>
            )}
            {page === 'filter' && (drawing || filter.shape === 'custom') && (
                <>
                    {filterRow('Going out', 'outType')}
                    {filterRow('Coming in', 'inType')}
                </>
            )}
            {page === 'effect' && effect.shape !== 'none' && (
                <Row label="Sets in">
                    {EFFECT_STARTS.map(start => (
                        <Chip key={start} label={start === 0 ? 'At the start' : `${start * 100}%`}
                            active={(effect.start ?? DEFAULT_EFFECT_START) === start}
                            onPress={() => onChange({ ...automation, effect: { ...effect, start } })} />
                    ))}
                </Row>
            )}
            {page === 'effect' && effect.shape === 'echo_out' && (
                <Row label="Every">
                    {ECHO_BEATS.map(({ beats, label }) => (
                        <Chip key={beats} label={`${label} beat${beats > 1 ? 's' : ''}`} active={(effect.beats ?? 1) === beats}
                            onPress={() => onChange({ ...automation, effect: { ...effect, beats } })} />
                    ))}
                </Row>
            )}
        </View>
    );
}
