import React, { useState } from 'react';
import { Modal, Platform, ScrollView, Share, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import RoomOptionsForm from './RoomOptionsForm';
import { RoomSettings, normalizeSettings } from '../../systems/room/settings';

interface Props {
    visible: boolean;
    title: string;
    submitLabel: string;
    initialName: string;
    initialSettings?: Partial<RoomSettings>;
    /** Private rooms (editing only): the current code and a link that opens the room with it. */
    invite?: { code: string; link: string; onRegenerate: () => void } | null;
    onSubmit: (name: string, settings: RoomSettings) => void;
    onClose: () => void;
}

/** Room name + options, for creating a room or (owner) changing one. */
export default function RoomOptionsModal({ visible, title, submitLabel, initialName, initialSettings, invite, onSubmit, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const [name, setName] = useState(initialName);
    const [settings, setSettings] = useState<RoomSettings>(() => normalizeSettings(initialSettings));
    const isWeb = Platform.OS === 'web';

    const shareInvite = async () => {
        if (!invite) return;
        const text = `Join my room: ${invite.link} (code ${invite.code})`;
        if (isWeb && navigator.clipboard) {
            await navigator.clipboard.writeText(text).catch(() => {});
            window.alert('Invite link copied');
        } else {
            await Share.share({ message: text }).catch(() => {});
        }
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View className="flex-1 bg-black/70 items-center justify-center p-4" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
                <View className="bg-surface rounded-2xl border border-gray-700 w-full overflow-hidden" style={{ maxWidth: 560, maxHeight: '92%' }}>
                    <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-800">
                        <Text className="text-white text-lg font-bold">{title}</Text>
                        <TouchableOpacity onPress={onClose} accessibilityLabel="Close" className="p-1">
                            <Ionicons name="close" size={22} color="#9CA3AF" />
                        </TouchableOpacity>
                    </View>
                    <ScrollView className="px-4 pt-4" contentContainerStyle={{ paddingBottom: 8 }}>
                        <Text className="text-gray-200 font-bold mb-1">Name</Text>
                        <TextInput
                            className={`bg-dark text-white p-3 rounded-xl border border-gray-700 mb-5 ${isWeb ? 'outline-none' : ''}`}
                            placeholder="Room name (e.g. Chill Vibes)"
                            placeholderTextColor="#666"
                            value={name}
                            onChangeText={setName}
                            maxLength={60}
                        />
                        {invite && settings.visibility === 'private' && (
                            <View className="bg-dark rounded-xl border border-gray-700 p-3 mb-5">
                                <Text className="text-gray-400 text-xs mb-1">Invite code</Text>
                                <View className="flex-row items-center">
                                    <Text className="text-white text-2xl font-bold flex-1" style={{ letterSpacing: 4 }} selectable>{invite.code}</Text>
                                    <TouchableOpacity onPress={shareInvite} className="bg-primary px-3 py-2 rounded-lg mr-2">
                                        <Text className="text-white text-xs font-bold">{isWeb ? 'Copy link' : 'Share'}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity onPress={invite.onRegenerate} className="bg-gray-800 px-3 py-2 rounded-lg">
                                        <Text className="text-gray-200 text-xs font-bold">New code</Text>
                                    </TouchableOpacity>
                                </View>
                                <Text className="text-gray-500 text-[11px] mt-2">
                                    A new code stops the old one working for anyone not in the room.
                                </Text>
                            </View>
                        )}
                        <RoomOptionsForm value={settings} onChange={setSettings} />
                    </ScrollView>
                    <View className="flex-row justify-end px-4 py-3 border-t border-gray-800">
                        <TouchableOpacity onPress={onClose} className="px-4 py-2 rounded-lg mr-2">
                            <Text className="text-gray-300 font-bold">Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => name.trim() && onSubmit(name.trim(), settings)}
                            disabled={!name.trim()}
                            className={`bg-primary px-4 py-2 rounded-lg ${name.trim() ? '' : 'opacity-50'}`}
                        >
                            <Text className="text-white font-bold">{submitLabel}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
