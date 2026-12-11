import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addToPlaylist, createPlaylist, usePlaylists } from '../../services/playlists';
import { PlaylistSong } from '../../systems/offline/library';

interface Props {
    song: PlaylistSong;
    onClose: () => void;
}

/** Bottom sheet: put a song in one of the phone's playlists, or in a new one. */
export default function PlaylistPicker({ song, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const playlists = usePlaylists();
    const [name, setName] = useState('');

    const pick = (id: string) => {
        addToPlaylist(id, song);
        onClose();
    };

    const create = () => {
        if (!name.trim()) return;
        pick(createPlaylist(name).id);
    };

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Pressable className="flex-1 bg-black/60 justify-end" onPress={onClose}>
                <Pressable className="bg-surface rounded-t-2xl border-t border-gray-800 px-5 pt-4" style={{ paddingBottom: insets.bottom + 16, maxHeight: '75%' }}>
                    <Text className="text-white text-lg font-bold">Add to playlist</Text>
                    <Text className="text-gray-500 text-xs mb-3" numberOfLines={1}>{song.title}</Text>
                    <ScrollView>
                        {playlists.map(p => {
                            const has = p.songs.some(s => s.videoId === song.videoId);
                            return (
                                <TouchableOpacity
                                    key={p.id}
                                    onPress={() => (has ? onClose() : pick(p.id))}
                                    className="flex-row items-center py-3 border-b border-gray-800"
                                >
                                    <Ionicons name="list" size={18} color="#9CA3AF" />
                                    <Text className="text-white flex-1 ml-3" numberOfLines={1}>{p.name}</Text>
                                    {has && <Ionicons name="checkmark" size={18} color="#22C55E" />}
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                    <View className="flex-row items-center mt-3">
                        <TextInput
                            className="flex-1 bg-dark text-white px-3 py-3 rounded-xl border border-gray-700"
                            placeholder="New playlist"
                            placeholderTextColor="#666"
                            value={name}
                            onChangeText={setName}
                            onSubmitEditing={create}
                            returnKeyType="done"
                        />
                        <TouchableOpacity
                            onPress={create}
                            disabled={!name.trim()}
                            className={`ml-2 bg-primary px-4 py-3 rounded-xl ${name.trim() ? '' : 'opacity-50'}`}
                        >
                            <Text className="text-white font-bold">Create</Text>
                        </TouchableOpacity>
                    </View>
                </Pressable>
            </Pressable>
        </Modal>
    );
}
