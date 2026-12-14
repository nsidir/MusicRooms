import React, { useState } from 'react';
import { Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ALL_KEYS, toCamelot } from '../../systems/mix/camelot';
import { useTapTempo } from '../../systems/mix/useTapTempo';
import { TrackMeta } from '../../systems/mix/types';
import { Chip, SectionLabel } from './ui';

interface Props {
    visible: boolean;
    title: string;
    meta: TrackMeta;
    onSave: (meta: { bpm: number | null; key: string | null }) => void;
    onClose: () => void;
}

const parseBpm = (text: string): number | null => {
    const n = parseFloat(text.replace(',', '.'));
    return Number.isFinite(n) && n >= 40 && n <= 250 ? Math.round(n * 10) / 10 : null;
};

/**
 * Tag a track with tempo (typed or tapped) and musical key (Camelot wheel).
 * Mount it per track (keyed by uid) — its draft is initialised on mount.
 */
export default function TrackMetaEditor({ visible, title, meta, onSave, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const [bpmText, setBpmText] = useState(() => (meta.bpm ? String(meta.bpm) : ''));
    const [key, setKey] = useState<string | null>(() => toCamelot(meta.key)?.code ?? null);
    const tapper = useTapTempo();

    // Mirror the tapped estimate into the field
    const handleTap = () => {
        const estimate = tapper.tap();
        if (estimate) setBpmText(String(Math.round(estimate)));
    };

    const bpm = parseBpm(bpmText);
    const scale = (f: number) => {
        if (!bpm) return;
        const next = Math.round(bpm * f * 10) / 10;
        if (next >= 40 && next <= 250) setBpmText(String(next));
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View className="flex-1 bg-black/70 justify-center items-center p-4" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
                <View className="bg-surface rounded-2xl border border-gray-700 w-full" style={{ maxWidth: 480, maxHeight: '92%' }}>
                    <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
                        <View className="flex-1 mr-2">
                            <Text className="text-white font-bold text-lg">BPM &amp; key</Text>
                            <Text className="text-gray-500 text-xs" numberOfLines={1}>{title}</Text>
                        </View>
                        <TouchableOpacity onPress={onClose} className="p-1">
                            <Ionicons name="close" size={20} color="#9CA3AF" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
                        <SectionLabel>Tempo</SectionLabel>
                        <View className="flex-row items-center">
                            <TextInput
                                className={`bg-dark text-white px-3 py-2 rounded-lg border border-gray-700 w-24 ${Platform.OS === 'web' ? 'outline-none' : ''}`}
                                value={bpmText}
                                onChangeText={setBpmText}
                                placeholder="BPM"
                                placeholderTextColor="#666"
                                keyboardType="decimal-pad"
                            />
                            <TouchableOpacity onPress={() => scale(0.5)} className="bg-gray-800 px-3 py-2 rounded-lg ml-2">
                                <Text className="text-gray-300 text-xs font-bold">½×</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => scale(2)} className="bg-gray-800 px-3 py-2 rounded-lg ml-2">
                                <Text className="text-gray-300 text-xs font-bold">2×</Text>
                            </TouchableOpacity>
                        </View>
                        {!!bpmText && !bpm && <Text className="text-yellow-400 text-xs mt-1">Enter a tempo between 40 and 250.</Text>}

                        <TouchableOpacity
                            onPress={handleTap}
                            className="bg-dark border border-primary/60 rounded-xl py-5 mt-3 items-center"
                        >
                            <Text className="text-white font-bold text-base">Tap to the beat</Text>
                            <Text className="text-gray-500 text-xs mt-1">
                                {tapper.taps < 2 ? 'Tap at least 4 times while the track plays' : `${tapper.taps} taps · ${tapper.bpm} BPM`}
                            </Text>
                        </TouchableOpacity>

                        <SectionLabel>Key (Camelot)</SectionLabel>
                        <View className="flex-row flex-wrap">
                            {ALL_KEYS.map(k => (
                                <Chip
                                    key={k.code}
                                    small
                                    label={`${k.code} ${k.name}`}
                                    active={key === k.code}
                                    onPress={() => setKey(key === k.code ? null : k.code)}
                                />
                            ))}
                        </View>
                        <Text className="text-gray-600 text-[11px]">
                            A = minor, B = major. Neighbouring numbers and the same number in the other letter mix harmonically.
                        </Text>
                    </ScrollView>

                    <View className="flex-row justify-end px-4 py-3 border-t border-gray-800">
                        <TouchableOpacity onPress={onClose} className="px-4 py-2 mr-2">
                            <Text className="text-gray-400 font-bold text-sm">Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => onSave({ bpm, key })}
                            disabled={!!bpmText && !bpm}
                            className={`bg-primary px-5 py-2 rounded-lg ${!!bpmText && !bpm ? 'opacity-40' : ''}`}
                        >
                            <Text className="text-white font-bold text-sm">Save</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
