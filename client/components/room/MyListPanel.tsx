import React, { useState } from 'react';
import { ActivityIndicator, Image, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DraggableList } from '../mix/DraggableList';
import type { EdgeScroller } from '../mix/edgeScroll';
import { thumbnailUrl } from '../mix/ui';
import { socket } from '../../services/socket';
import { deleteSavedList, fetchSavedLists, ListSong, SavedList, saveList } from '../../services/lists';

interface Props {
    roomId: string;
    items: ListSong[];
    /** You hold a DJ seat, so your songs get played. */
    isSeated: boolean;
    /** Registered accounts can save lists (guests expire). */
    canSave: boolean;
    onDragActive: (active: boolean) => void;
    /** The page's scroller, scrolled while a song is held near its edge. */
    scroller?: EdgeScroller;
    onError: (message: string) => void;
}

type Panel = 'save' | 'load' | null;

/**
 * Personal-lists rooms: your own list (nobody else sees it). When it is your
 * turn as DJ, its first song plays. Lists can be saved to your account and
 * loaded again in any room.
 */
export default function MyListPanel({ roomId, items, isSeated, canSave, onDragActive, scroller, onError }: Props) {
    const [panel, setPanel] = useState<Panel>(null);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState<SavedList[] | null>(null);
    const isWeb = Platform.OS === 'web';

    const run = async (fn: () => Promise<void>) => {
        setBusy(true);
        try {
            await fn();
        } catch (e: any) {
            onError(e?.message || 'Something went wrong');
        } finally {
            setBusy(false);
        }
    };

    const openLoad = () => {
        setPanel(panel === 'load' ? null : 'load');
        if (panel !== 'load') run(async () => setSaved(await fetchSavedLists()));
    };

    const save = () => run(async () => {
        await saveList(name.trim(), items);
        setName('');
        setPanel(null);
    });

    const remove = (list: SavedList) => run(async () => {
        await deleteSavedList(list.id);
        setSaved(prev => prev?.filter(l => l.id !== list.id) || null);
    });

    const action = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, active = false) => (
        <TouchableOpacity
            onPress={onPress}
            className={`flex-row items-center px-2 py-1 rounded-full ml-1 ${active ? 'bg-primary/30' : 'bg-gray-800'}`}
        >
            <Ionicons name={icon} size={12} color="#ddd" />
            <Text className="text-gray-200 text-[11px] font-bold ml-1">{label}</Text>
        </TouchableOpacity>
    );

    return (
        <View className="bg-surface rounded-xl border border-gray-800 p-3 mb-3">
            <View className="flex-row justify-between items-center mb-1">
                <View className="flex-1">
                    <Text className="text-gray-300 font-bold">My list ({items.length})</Text>
                    <Text className="text-gray-600 text-[11px]">
                        {isSeated
                            ? 'Only you see this. Your next song plays on your turn as DJ.'
                            : "Only you see this. You're not a DJ now: these songs wait until you get a DJ seat."}
                    </Text>
                </View>
                {canSave && action('folder-open-outline', 'Load', openLoad, panel === 'load')}
                {canSave && items.length > 0 && action('save-outline', 'Save', () => setPanel(panel === 'save' ? null : 'save'), panel === 'save')}
                {items.length > 0 && action('trash-outline', 'Clear', () => socket.emit('list_clear', { roomId }))}
            </View>

            {panel === 'save' && (
                <View className="flex-row items-center mt-2">
                    <TextInput
                        className={`flex-1 bg-dark text-white px-3 py-2 rounded-lg border border-gray-700 ${isWeb ? 'outline-none' : ''}`}
                        placeholder="Name this list"
                        placeholderTextColor="#666"
                        value={name}
                        onChangeText={setName}
                        maxLength={100}
                        onSubmitEditing={() => name.trim() && save()}
                    />
                    <TouchableOpacity
                        onPress={save}
                        disabled={!name.trim() || busy}
                        className={`bg-primary px-3 py-2 rounded-lg ml-2 ${!name.trim() || busy ? 'opacity-50' : ''}`}
                    >
                        <Text className="text-white text-xs font-bold">Save to account</Text>
                    </TouchableOpacity>
                </View>
            )}

            {panel === 'load' && (
                <View className="mt-2 bg-dark rounded-lg border border-gray-800">
                    {busy && !saved ? (
                        <ActivityIndicator color="#999" className="my-3" />
                    ) : !saved?.length ? (
                        <Text className="text-gray-500 text-xs p-3">No saved lists yet. Build a list here and press Save.</Text>
                    ) : saved.map(list => (
                        <View key={list.id} className="flex-row items-center px-3 py-2 border-b border-gray-800/60">
                            <View className="flex-1">
                                <Text className="text-white text-sm" numberOfLines={1}>{list.name}</Text>
                                <Text className="text-gray-500 text-[11px]">{list.items.length} songs</Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => {
                                    socket.emit('list_import', { roomId, listId: list.id });
                                    setPanel(null);
                                }}
                                className="bg-primary px-3 py-1 rounded-full mr-2"
                            >
                                <Text className="text-white text-xs font-bold">Add</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => remove(list)} accessibilityLabel="Delete saved list" className="p-1">
                                <Ionicons name="trash-outline" size={14} color="#888" />
                            </TouchableOpacity>
                        </View>
                    ))}
                </View>
            )}

            {items.length === 0 ? (
                <Text className="text-gray-600 text-xs italic mt-2">Empty: search for a song and tap + to add songs.</Text>
            ) : (
                <View className="mt-1">
                    <DraggableList
                        items={items}
                        keyOf={(item, i) => item.uid || `${item.videoId}-${i}`}
                        enabled={items.every(item => !!item.uid)}
                        onMove={(item, _from, to) => socket.emit('list_move', { roomId, uid: item.uid, toIndex: to })}
                        onDragActive={onDragActive}
                        scroller={scroller}
                        renderItem={(item, index, handle) => (
                            <View className="flex-row items-center py-1.5">
                                <Image source={{ uri: thumbnailUrl(item.videoId) }} style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: '#222' }} />
                                <View className="flex-1 ml-3 mr-2">
                                    <Text className="text-white text-sm" numberOfLines={1}>{item.title}</Text>
                                    <Text className="text-gray-500 text-[11px]">{index === 0 && isSeated ? 'Plays on your next turn' : `#${index + 1}`}</Text>
                                </View>
                                <TouchableOpacity
                                    onPress={() => socket.emit('list_remove', { roomId, uid: item.uid })}
                                    accessibilityLabel="Remove from my list"
                                    className="p-2"
                                >
                                    <Ionicons name="close" size={16} color="#888" />
                                </TouchableOpacity>
                                {handle}
                            </View>
                        )}
                    />
                </View>
            )}
        </View>
    );
}
