import React, { useState } from 'react';
import { Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface Props {
    visible: boolean;
    wrongCode: boolean;
    onSubmit: (code: string) => void;
    onLeave: () => void;
}

/** A private room asked for its invite code. */
export default function JoinCodePrompt({ visible, wrongCode, onSubmit, onLeave }: Props) {
    const insets = useSafeAreaInsets();
    const [code, setCode] = useState('');
    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onLeave}>
            <View className="flex-1 bg-black/80 items-center justify-center p-6" style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
                <View className="bg-surface rounded-2xl border border-gray-700 p-5 w-full" style={{ maxWidth: 380 }}>
                    <Text className="text-white text-lg font-bold mb-1">Private room</Text>
                    <Text className="text-gray-400 text-sm mb-4">
                        {wrongCode ? 'That code is not right. Check it with whoever invited you.' : 'Enter the invite code to join.'}
                    </Text>
                    <TextInput
                        className={`bg-dark text-white p-3 rounded-xl border border-gray-700 text-center text-xl mb-4 ${Platform.OS === 'web' ? 'outline-none' : ''}`}
                        style={{ letterSpacing: 4 }}
                        placeholder="ABC123"
                        placeholderTextColor="#555"
                        autoCapitalize="characters"
                        autoFocus
                        maxLength={12}
                        value={code}
                        onChangeText={setCode}
                        onSubmitEditing={() => code.trim() && onSubmit(code.trim())}
                    />
                    <View className="flex-row justify-end">
                        <TouchableOpacity onPress={onLeave} className="px-4 py-2 mr-2">
                            <Text className="text-gray-300 font-bold">Back</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => code.trim() && onSubmit(code.trim())}
                            className={`bg-primary px-4 py-2 rounded-lg ${code.trim() ? '' : 'opacity-50'}`}
                        >
                            <Text className="text-white font-bold">Join</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
