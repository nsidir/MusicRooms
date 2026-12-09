import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EMOJI_CATEGORIES } from '../../systems/chat/emojiData';
import { searchEmoji } from '../../systems/chat/reactions';
import { useRecentEmoji } from '../../systems/chat/recentEmoji';

interface Props {
    onSelect: (emoji: string) => void;
    /** Height of the whole panel (px). */
    height?: number;
    autoFocus?: boolean;
}

const CELL = 40;
const HEADER = 28;
const ALL = EMOJI_CATEGORIES.flatMap(c => c.emojis);
const CATEGORY_ICONS: Record<string, string> = {
    recent: '🕘', smileys: '😀', people: '👋', nature: '🌿', food: '🍔', activities: '⚽',
    music: '🎧', travel: '✈️', objects: '💡', symbols: '❤️', flags: '🏁'
};

type Section = { id: string; label: string; emojis: string[] };
type Row = { key: string; header?: string; emojis?: string[]; section: string };

/**
 * Discord-style emoji picker: search, category tabs that jump to a section,
 * and a "Recently used" row. Plain React Native views, so it works the same
 * on web, iOS and Android.
 */
export default function EmojiPicker({ onSelect, height = 340, autoFocus }: Props) {
    const [query, setQuery] = useState('');
    const [width, setWidth] = useState(0);
    const [active, setActive] = useState('smileys');
    const { recent, remember } = useRecentEmoji();
    const list = useRef<FlatList<Row>>(null);

    const perRow = Math.max(5, Math.floor((width - 8) / CELL) || 8);

    const sections: Section[] = useMemo(() => {
        const base = EMOJI_CATEGORIES.map(c => ({ id: c.id, label: c.label, emojis: c.emojis.map(e => e[0]) }));
        return recent.length ? [{ id: 'recent', label: 'Recently used', emojis: recent }, ...base] : base;
    }, [recent]);

    const rows: Row[] = useMemo(() => {
        const out: Row[] = [];
        const chunk = (section: string, emojis: string[]) => {
            for (let i = 0; i < emojis.length; i += perRow) {
                out.push({ key: `${section}-${i}`, section, emojis: emojis.slice(i, i + perRow) });
            }
        };
        if (query.trim()) {
            chunk('search', searchEmoji(ALL, query).map(e => e[0]));
            return out;
        }
        for (const s of sections) {
            out.push({ key: `${s.id}-h`, header: s.label, section: s.id });
            chunk(s.id, s.emojis);
        }
        return out;
    }, [sections, perRow, query]);

    // Row offsets (headers 28 px, emoji rows CELL px) for getItemLayout / scrollToIndex
    const offsets = useMemo(() => {
        const out: number[] = [];
        let y = 0;
        for (const r of rows) { out.push(y); y += r.header ? HEADER : CELL; }
        return out;
    }, [rows]);

    // FlatList requires a stable callback here; highlights the tab of the section in view
    const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: Row }[] }) => {
        const first = viewableItems[0]?.item;
        if (first && first.section !== 'search') setActive(first.section);
    }, []);

    const pick = (emoji: string) => {
        remember(emoji);
        onSelect(emoji);
    };

    const jumpTo = (id: string) => {
        setQuery('');
        setActive(id);
        const index = rows.findIndex(r => r.header && r.section === id);
        if (index >= 0) list.current?.scrollToIndex({ index, animated: false });
    };

    return (
        <View style={{ height }} className="bg-[#1E1F22] rounded-xl border border-gray-800 overflow-hidden"
            onLayout={e => setWidth(e.nativeEvent.layout.width)}>
            <View className="flex-row items-center bg-[#111214] rounded-lg mx-2 mt-2 px-2">
                <Ionicons name="search" size={14} color="#8A8F98" />
                <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Find the perfect emoji"
                    placeholderTextColor="#6B7280"
                    autoFocus={autoFocus}
                    className={`flex-1 text-white text-sm py-2 px-2 ${Platform.OS === 'web' ? 'outline-none' : ''}`}
                />
                {!!query && (
                    <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
                        <Ionicons name="close-circle" size={16} color="#8A8F98" />
                    </TouchableOpacity>
                )}
            </View>

            {/* Category tabs */}
            <View className="flex-row justify-between px-2 py-1 border-b border-gray-800">
                {sections.map(s => (
                    <TouchableOpacity key={s.id} onPress={() => jumpTo(s.id)} accessibilityLabel={s.label}
                        className={`px-1 py-1 rounded ${active === s.id && !query ? 'bg-[#2B2D31]' : ''}`}>
                        <Text style={{ fontSize: 16, opacity: active === s.id && !query ? 1 : 0.6 }}>{CATEGORY_ICONS[s.id]}</Text>
                    </TouchableOpacity>
                ))}
            </View>

            {width > 0 && (
                <FlatList
                    ref={list}
                    data={rows}
                    keyExtractor={r => r.key}
                    keyboardShouldPersistTaps="handled"
                    initialNumToRender={12}
                    windowSize={7}
                    getItemLayout={(_, index) => ({ length: rows[index]?.header ? HEADER : CELL, offset: offsets[index] ?? 0, index })}
                    onViewableItemsChanged={onViewable}
                    ListEmptyComponent={
                        <Text className="text-gray-500 text-center text-sm mt-8">No emoji found</Text>
                    }
                    renderItem={({ item }) => item.header ? (
                        <Text style={{ height: HEADER, lineHeight: HEADER }} className="text-gray-400 text-[11px] font-bold uppercase px-3">
                            {item.header}
                        </Text>
                    ) : (
                        <View className="flex-row px-1" style={{ height: CELL }}>
                            {item.emojis!.map(e => (
                                <TouchableOpacity key={e} onPress={() => pick(e)} accessibilityLabel={e}
                                    style={{ width: CELL, height: CELL }} className="items-center justify-center rounded-md">
                                    <Text style={{ fontSize: 24 }}>{e}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                />
            )}
        </View>
    );
}
