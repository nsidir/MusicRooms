import React, { ReactNode, useState } from 'react';
import { Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MixMode, MixSettings } from '../../systems/mix/types';
import { describeMode } from '../../systems/mix/resolve';
import { ACCENT, Chip, SectionLabel } from './ui';

interface Props {
    settings: MixSettings;
    isDJ: boolean;
    queueLength: number;
    customCount: number;
    /** The DJ's line on the next mix (see NextMix), shown even when the panel is folded. */
    nextMix?: ReactNode;
    onChange: (settings: Partial<MixSettings>) => void;
    onAutoMixQueue: () => void;
    onClearCustom: () => void;
}

const MODES: { mode: MixMode; label: string; hint: string }[] = [
    { mode: 'off', label: 'Standard', hint: 'Next track starts when the current one ends.' },
    { mode: 'gapless', label: 'Gapless', hint: 'No pause between tracks — the next one is preloaded and starts instantly.' },
    { mode: 'crossfade', label: 'Crossfade', hint: 'The current track fades out while the next fades in.' },
    { mode: 'automix', label: 'Automix', hint: 'Picks a transition per pair of tracks from their tagged BPM and key (longer blends for matching tempo and harmonic keys).' }
];

const MAX_CROSSFADE = 12;

/** Room-wide "Track transitions" settings plus the custom-mix toggle. */
export default function MixPanel({ settings, isDJ, queueLength, customCount, nextMix, onChange, onAutoMixQueue, onClearCustom }: Props) {
    const [open, setOpen] = useState(false);
    const active = settings.mode !== 'off' || (settings.mixEnabled && customCount > 0);
    const current = MODES.find(m => m.mode === settings.mode) || MODES[0];

    return (
        <View className="bg-surface rounded-xl border border-gray-800 p-3 mb-3">
            <TouchableOpacity onPress={() => setOpen(o => !o)} className="flex-row items-center justify-between">
                <View className="flex-row items-center flex-1">
                    <Ionicons name="options" size={16} color={active ? ACCENT : '#9CA3AF'} />
                    <Text className="text-gray-300 font-bold ml-2">DJ Mix</Text>
                    <View className={`ml-2 px-2 py-0.5 rounded-full ${active ? 'bg-primary/20' : 'bg-gray-800'}`}>
                        <Text className={`text-[10px] font-bold ${active ? 'text-primary' : 'text-gray-400'}`}>
                            {describeMode(settings)}
                            {settings.mixEnabled && customCount > 0 ? ` · ${customCount} custom` : ''}
                        </Text>
                    </View>
                </View>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color="#666" />
            </TouchableOpacity>
            {nextMix}

            {open && (
                <View>
                    <SectionLabel>Track transitions</SectionLabel>
                    <View className="flex-row flex-wrap">
                        {MODES.map(m => (
                            <Chip
                                key={m.mode}
                                label={m.label}
                                active={settings.mode === m.mode}
                                disabled={!isDJ}
                                onPress={() => onChange({ mode: m.mode })}
                            />
                        ))}
                    </View>
                    <Text className="text-gray-500 text-xs">{current.hint}</Text>

                    {settings.mode === 'crossfade' && (
                        <View className="flex-row items-center mt-3">
                            <Text className="text-gray-300 text-sm mr-3">Crossfade length</Text>
                            <TouchableOpacity
                                disabled={!isDJ || settings.crossfadeSeconds <= 1}
                                onPress={() => onChange({ crossfadeSeconds: settings.crossfadeSeconds - 1 })}
                                className="bg-gray-800 w-7 h-7 rounded-full items-center justify-center"
                            >
                                <Ionicons name="remove" size={14} color="white" />
                            </TouchableOpacity>
                            <Text className="text-white font-bold w-10 text-center">{settings.crossfadeSeconds}s</Text>
                            <TouchableOpacity
                                disabled={!isDJ || settings.crossfadeSeconds >= MAX_CROSSFADE}
                                onPress={() => onChange({ crossfadeSeconds: settings.crossfadeSeconds + 1 })}
                                className="bg-gray-800 w-7 h-7 rounded-full items-center justify-center"
                            >
                                <Ionicons name="add" size={14} color="white" />
                            </TouchableOpacity>
                        </View>
                    )}

                    <SectionLabel>Mix</SectionLabel>
                    <View className="flex-row items-center justify-between">
                        <View className="flex-1 mr-3">
                            <Text className="text-gray-300 text-sm">Custom transitions</Text>
                            <Text className="text-gray-500 text-xs">
                                Per-track transitions set in the queue override the mode above.
                            </Text>
                        </View>
                        <Switch
                            value={settings.mixEnabled}
                            disabled={!isDJ}
                            onValueChange={(v) => onChange({ mixEnabled: v })}
                            trackColor={{ true: ACCENT, false: '#374151' }}
                        />
                    </View>

                    {isDJ && (
                        <View className="flex-row flex-wrap mt-3">
                            <TouchableOpacity
                                disabled={queueLength === 0}
                                onPress={onAutoMixQueue}
                                className={`flex-row items-center bg-primary px-3 py-2 rounded-lg mr-2 mb-2 ${queueLength === 0 ? 'opacity-40' : ''}`}
                            >
                                <Ionicons name="sparkles" size={14} color="white" />
                                <Text className="text-white text-xs font-bold ml-1">Auto-mix queue</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                disabled={customCount === 0}
                                onPress={onClearCustom}
                                className={`flex-row items-center bg-gray-800 px-3 py-2 rounded-lg mb-2 ${customCount === 0 ? 'opacity-40' : ''}`}
                            >
                                <Ionicons name="trash-outline" size={14} color="#ccc" />
                                <Text className="text-gray-300 text-xs font-bold ml-1">Clear custom</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    <Text className="text-gray-600 text-[11px] mt-1">
                        Tag tracks with BPM and key (tap the badges in the queue) for bar-length transitions and harmonic
                        matching. EQ, filters, effects and tempo are heard on the web; the phone app mixes with volume only.
                    </Text>
                </View>
            )}
        </View>
    );
}
