import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
    Automation, DEFAULT_EFFECT_START, exitPoint, MixPreset, Point, PRESET_AUTOMATION, PRESET_LABELS
} from '../../systems/mix/automation';
import { effectLane } from '../../systems/audio/params';
import { Polyline } from './Curve';
import { PAGE_COLORS, SPARKLE_GREEN } from './ui';

const PRESETS = Object.keys(PRESET_LABELS).filter(p => p !== 'custom') as Exclude<MixPreset, 'custom'>[];
const MIN_CARD = 100;
const GAP = 8;
const CURVE_HEIGHT = 34;

/** What a preset does, at a glance: both volumes, and what shapes the outgoing track. */
function MiniMix({ automation: a, width }: { automation: Automation; width: number }) {
    const line = (points: Point[], color: string, thickness = 2) => (
        <Polyline points={points.map(([x, y]) => ({ x: x * width, y: 2 + (1 - y) * (CURVE_HEIGHT - 4) }))} color={color} thickness={thickness} />
    );
    return (
        <View style={{ width, height: CURVE_HEIGHT }}>
            {a.eq.shape !== 'none' && line(a.eq.low.out, PAGE_COLORS.eq)}
            {a.filter.outType && line(a.filter.lane.out, PAGE_COLORS.filter)}
            {a.effect.shape !== 'none'
                && line(effectLane(a.effect.start ?? DEFAULT_EFFECT_START, exitPoint(a.volume.lane.out)), PAGE_COLORS.effect)}
            {line(a.volume.lane.out, '#D1D5DB', 3)}
            {line(a.volume.lane.in, PAGE_COLORS.volume, 3)}
        </View>
    );
}

interface Props {
    selected: MixPreset;
    /** What "Auto" picks for these two tracks. */
    auto: Automation;
    onSelect: (preset: Exclude<MixPreset, 'custom'>) => void;
}

/** Ready-made transitions, each drawn as what it does. */
export default function PresetGrid({ selected, auto, onSelect }: Props) {
    const [width, setWidth] = useState(0);
    const columns = Math.max(3, Math.floor((width + GAP) / (MIN_CARD + GAP)));
    const card = (width - GAP * (columns - 1)) / columns;
    return (
        <View className="flex-row flex-wrap" style={{ gap: GAP }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {width > 0 && PRESETS.map(p => (
                <TouchableOpacity
                    key={p}
                    onPress={() => onSelect(p)}
                    accessibilityState={{ selected: selected === p }}
                    className="bg-[#242424] rounded-xl"
                    style={{ width: Math.floor(card), padding: 9, borderWidth: 1.5, borderColor: selected === p ? 'white' : 'transparent' }}
                >
                    <MiniMix automation={p === 'auto' ? auto : PRESET_AUTOMATION[p]()} width={Math.floor(card) - 21} />
                    <View className="flex-row items-center mt-2">
                        {p === 'auto' && <Ionicons name="sparkles" size={11} color={SPARKLE_GREEN} style={{ marginRight: 4 }} />}
                        <Text className={`text-xs ${selected === p ? 'text-white font-bold' : 'text-gray-300'}`} numberOfLines={1}>{PRESET_LABELS[p]}</Text>
                    </View>
                </TouchableOpacity>
            ))}
        </View>
    );
}
