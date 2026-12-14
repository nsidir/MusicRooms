import React, { useState } from 'react';
import { Modal, Platform, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import EmojiPicker from './EmojiPicker';
import { quickReactions } from '../../systems/chat/reactions';
import { useRecentEmoji } from '../../systems/chat/recentEmoji';

interface Props {
    visible: boolean;
    /** Emoji the viewer already reacted with (highlighted; picking one removes it). */
    mine: string[];
    onPick: (emoji: string) => void;
    onClose: () => void;
}

/**
 * Add a reaction: a row of quick reactions (recently used first) and a "+"
 * that opens the full emoji picker. A bottom sheet on mobile, a small
 * centred card on web.
 */
export default function ReactionPicker({ visible, mine, onPick, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const [full, setFull] = useState(false);
    const { recent, remember } = useRecentEmoji();
    const isWeb = Platform.OS === 'web';

    const pick = (emoji: string) => {
        remember(emoji);
        onPick(emoji);
        setFull(false);
        onClose();
    };
    const close = () => {
        setFull(false);
        onClose();
    };

    return (
        <Modal visible={visible} transparent animationType={isWeb ? 'fade' : 'slide'} onRequestClose={close}>
            <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: isWeb ? 'center' : 'flex-end', alignItems: 'center' }}>
                {/* Inner Pressable swallows taps so they don't close the sheet */}
                <Pressable onPress={() => { }} style={{ width: '100%', maxWidth: 380, ...(isWeb ? null : { paddingBottom: insets.bottom + 32 }) }}
                    className={`bg-[#2B2D31] p-3 ${isWeb ? 'rounded-2xl' : 'rounded-t-2xl pb-8'}`}>
                    {!isWeb && <View className="self-center w-10 h-1 rounded-full bg-gray-600 mb-3" />}
                    <View className="flex-row items-center justify-between">
                        {quickReactions(recent, 7).map(e => (
                            <TouchableOpacity key={e} onPress={() => pick(e)} accessibilityLabel={`React ${e}`}
                                className={`w-11 h-11 rounded-full items-center justify-center ${mine.includes(e) ? 'bg-primary/40' : 'bg-[#1E1F22]'}`}>
                                <Text style={{ fontSize: 22 }}>{e}</Text>
                            </TouchableOpacity>
                        ))}
                        <TouchableOpacity onPress={() => setFull(f => !f)} accessibilityLabel="More emoji"
                            className={`w-11 h-11 rounded-full items-center justify-center ${full ? 'bg-primary/40' : 'bg-[#1E1F22]'}`}>
                            <Ionicons name={full ? 'chevron-down' : 'add'} size={22} color="#DBDEE1" />
                        </TouchableOpacity>
                    </View>
                    {full && (
                        <View className="mt-3">
                            <EmojiPicker onSelect={pick} height={320} autoFocus={isWeb} />
                        </View>
                    )}
                </Pressable>
            </Pressable>
        </Modal>
    );
}
