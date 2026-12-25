import React from 'react';
import { Modal, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

export interface TrackMenuAction {
    label: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    destructive?: boolean;
    onPress: () => void;
}

/** Bottom sheet of actions for a track (the ⋮ button on a row). */
export default function TrackMenu({ title, actions, onClose }: { title: string; actions: TrackMenuAction[]; onClose: () => void }) {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Pressable onPress={onClose} className="flex-1 bg-black/60 justify-end items-center">
                <Pressable className="bg-[#282828] w-full rounded-t-2xl pb-6 pt-3" style={{ maxWidth: 560, paddingBottom: insets.bottom + 24 }}>
                    <View className="self-center w-10 h-1 rounded-full bg-gray-600 mb-3" />
                    <Text className="text-white font-bold px-5 mb-2" numberOfLines={1}>{title}</Text>
                    {actions.map(action => (
                        <TouchableOpacity
                            key={action.label}
                            onPress={() => { onClose(); action.onPress(); }}
                            className="flex-row items-center px-5 py-3"
                        >
                            <Ionicons name={action.icon} size={20} color={action.destructive ? '#F87171' : '#E5E7EB'} />
                            <Text className={`ml-4 text-base ${action.destructive ? 'text-red-400' : 'text-gray-100'}`}>{action.label}</Text>
                        </TouchableOpacity>
                    ))}
                </Pressable>
            </Pressable>
        </Modal>
    );
}
