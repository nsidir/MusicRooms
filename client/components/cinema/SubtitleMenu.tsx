import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { groupSubtitles, SubtitleOption } from '../../systems/cinema/subtitles';

interface Props {
    options: SubtitleOption[] | null; // null = still loading
    error: string | null;
    selectedId: string | null;
    loadingId: string | null;
    offset: number; // seconds
    preferredLang: string | null;
    onSelect: (option: SubtitleOption | null) => void;
    onOffset: (offset: number) => void;
    onClose: () => void;
}

const formatOffset = (s: number) => `${s > 0 ? '+' : ''}${s.toFixed(1)} s`;

/** Bottom sheet: subtitle language / file, and a timing offset. Per viewer. */
export default function SubtitleMenu({ options, error, selectedId, loadingId, offset, preferredLang, onSelect, onOffset, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const groups = options ? groupSubtitles(options, preferredLang) : [];
    const selectedLang = options?.find(o => o.id === selectedId)?.lang ?? null;
    const [openLang, setOpenLang] = useState<string | null>(selectedLang ?? preferredLang);

    const row = (key: string, label: string, detail: string | null, selected: boolean, onPress: () => void, busy = false) => (
        <TouchableOpacity key={key} onPress={onPress} className="flex-row items-center px-5 py-2.5">
            <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={18} color={selected ? '#E11D48' : '#6B7280'} />
            <View className="flex-1 ml-3">
                <Text className="text-gray-100 text-sm" numberOfLines={1}>{label}</Text>
                {!!detail && <Text className="text-gray-500 text-[11px]" numberOfLines={1}>{detail}</Text>}
            </View>
            {busy && <ActivityIndicator size="small" color="#E11D48" />}
        </TouchableOpacity>
    );

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Pressable onPress={onClose} className="flex-1 bg-black/60 justify-end items-center">
                <Pressable className="bg-[#282828] w-full rounded-t-2xl pb-6 pt-3" style={{ maxWidth: 560, maxHeight: '80%', paddingBottom: insets.bottom + 24 }}>
                    <View className="self-center w-10 h-1 rounded-full bg-gray-600 mb-3" />
                    <Text className="text-white font-bold px-5 mb-1">Subtitles</Text>
                    <Text className="text-gray-500 text-xs px-5 mb-2">Only you see your choice.</Text>

                    {selectedId && (
                        <View className="flex-row items-center px-5 py-2">
                            <Text className="text-gray-300 text-xs flex-1">Timing {formatOffset(offset)}</Text>
                            {([-1, -0.25, 0.25, 1] as const).map(step => (
                                <TouchableOpacity
                                    key={step}
                                    onPress={() => onOffset(Math.round((offset + step) * 100) / 100)}
                                    className="bg-gray-800 px-2.5 py-1 rounded-full ml-1.5"
                                >
                                    <Text className="text-gray-200 text-xs">{step > 0 ? '+' : '−'}{Math.abs(step)}s</Text>
                                </TouchableOpacity>
                            ))}
                            {offset !== 0 && (
                                <TouchableOpacity onPress={() => onOffset(0)} className="ml-2">
                                    <Text className="text-primary text-xs">Reset</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    <ScrollView>
                        {row('off', 'Off', null, selectedId === null, () => onSelect(null))}
                        {options === null && !error && (
                            <View className="flex-row items-center px-5 py-3">
                                <ActivityIndicator size="small" color="#E11D48" />
                                <Text className="text-gray-400 text-sm ml-3">Looking for subtitles…</Text>
                            </View>
                        )}
                        {!!error && <Text className="text-red-400 text-sm px-5 py-3">{error}</Text>}
                        {options?.length === 0 && (
                            <Text className="text-gray-500 text-sm px-5 py-3">No subtitles found for this file.</Text>
                        )}
                        {groups.map(g => {
                            const expanded = openLang === g.lang || groups.length === 1;
                            return (
                                <View key={g.lang}>
                                    <TouchableOpacity
                                        onPress={() => setOpenLang(expanded ? null : g.lang)}
                                        className="flex-row items-center px-5 py-2.5 border-t border-gray-800"
                                    >
                                        <Text className={`flex-1 text-sm font-bold ${g.lang === selectedLang ? 'text-primary' : 'text-gray-200'}`}>
                                            {g.language}
                                        </Text>
                                        <Text className="text-gray-500 text-xs mr-2">{g.options.length}</Text>
                                        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color="#9CA3AF" />
                                    </TouchableOpacity>
                                    {expanded && g.options.map(o => row(
                                        o.id,
                                        o.source === 'torrent'
                                            ? 'From the torrent'
                                            : `OpenSubtitles #${g.options.filter(x => x.source === 'opensubtitles').indexOf(o) + 1}`,
                                        o.name,
                                        o.id === selectedId,
                                        () => onSelect(o),
                                        o.id === loadingId
                                    ))}
                                </View>
                            );
                        })}
                    </ScrollView>
                </Pressable>
            </Pressable>
        </Modal>
    );
}
