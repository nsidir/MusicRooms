import React, { memo, useState } from 'react';
import { Platform, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessage } from '../../systems/chat/types';
import { reactionPills } from '../../systems/chat/reactions';
import { imageSource } from '../../services/uploads';

interface Props {
    message: ChatMessage;
    userId: string | null;
    /** Toggle the viewer's reaction. */
    onReact: (messageId: string, emoji: string) => void;
    /** Open the reaction picker for this message. */
    onOpenPicker: (message: ChatMessage) => void;
    onSenderPress: (userId: string, username: string) => void;
}

const GIF_MAX_W = 240;
const GIF_MAX_H = 220;

/** Fit a GIF into the bubble, keeping its aspect ratio. */
const gifSize = (w: number, h: number) => {
    const scale = Math.min(1, GIF_MAX_W / w, GIF_MAX_H / h);
    return { width: Math.round(w * scale), height: Math.round(h * scale) };
};

/**
 * One chat message with its reactions. Mobile: long-press to react. Web: a
 * small react button appears at the bottom-right of the bubble on hover.
 * Reaction pills toggle your own reaction; the trailing "+" opens the picker.
 */
function ChatMessageItem({ message, userId, onReact, onOpenPicker, onSenderPress }: Props) {
    const [hovered, setHovered] = useState(false);
    const isWeb = Platform.OS === 'web';

    if (message.system) {
        return (
            <View className="my-1 items-center">
                <Text className="text-gray-500 text-xs italic">{message.text}</Text>
            </View>
        );
    }

    const isMine = !!(userId && message.senderId === userId);
    const pills = reactionPills(message.reactions, userId);
    const gif = message.gif;
    // Uploaded images render like GIFs: fitted into the bubble
    const media = gif
        ? { uri: gif.url, placeholder: gif.preview, width: gif.width, height: gif.height, label: gif.title || 'GIF' }
        : message.image
            ? { uri: imageSource(message.image.url)!, placeholder: undefined, width: message.image.width, height: message.image.height, label: 'Image' }
            : null;

    return (
        <View className={`mb-2 max-w-[85%] ${isMine ? 'self-end items-end' : 'self-start items-start'}`}>
            <Pressable
                onLongPress={() => onOpenPicker(message)}
                delayLongPress={350}
                onHoverIn={() => setHovered(true)}
                onHoverOut={() => setHovered(false)}
                accessibilityHint="Long-press to react"
                className={`rounded-lg ${media && !message.text ? 'p-1' : 'p-2'} ${isMine ? 'bg-primary/20' : 'bg-dark'}`}
                style={({ pressed }) => (pressed && !isWeb ? { opacity: 0.8 } : null)}
            >
                {!isMine && (
                    <TouchableOpacity
                        accessibilityRole="button"
                        disabled={!message.senderId}
                        onPress={() => message.senderId && onSenderPress(message.senderId, message.sender || 'User')}
                        className={`self-start ${media && !message.text ? 'px-1 pt-1' : ''}`}
                    >
                        <Text className="text-primary text-xs font-bold mb-1">{message.sender}</Text>
                    </TouchableOpacity>
                )}
                {!!message.text && <Text className="text-white">{message.text}</Text>}
                {media && (
                    <Image
                        source={{ uri: media.uri }}
                        placeholder={media.placeholder ? { uri: media.placeholder } : undefined}
                        style={[gifSize(media.width, media.height), { borderRadius: 6, marginTop: message.text ? 6 : 0 }]}
                        contentFit="cover"
                        accessibilityLabel={media.label}
                        autoplay
                    />
                )}

                {/* Web: hover button at the bottom-right corner */}
                {isWeb && hovered && (
                    <TouchableOpacity
                        onPress={() => onOpenPicker(message)}
                        accessibilityLabel="Add reaction"
                        style={{ position: 'absolute', right: -10, bottom: -10 }}
                        className="w-7 h-7 rounded-full bg-[#2B2D31] border border-gray-700 items-center justify-center"
                    >
                        <Ionicons name="happy-outline" size={15} color="#DBDEE1" />
                    </TouchableOpacity>
                )}
            </Pressable>

            {pills.length > 0 && (
                <View className={`flex-row flex-wrap mt-1 ${isMine ? 'justify-end' : ''}`}>
                    {pills.map(p => (
                        <TouchableOpacity
                            key={p.emoji}
                            onPress={() => onReact(message.id, p.emoji)}
                            accessibilityLabel={`${p.emoji} ${p.count}${p.mine ? ', you reacted' : ''}`}
                            className={`flex-row items-center rounded-full px-2 py-0.5 mr-1 mb-1 border ${p.mine ? 'bg-primary/25 border-primary' : 'bg-[#2B2D31] border-transparent'}`}
                        >
                            <Text style={{ fontSize: 14 }}>{p.emoji}</Text>
                            <Text className={`text-xs font-bold ml-1 ${p.mine ? 'text-white' : 'text-gray-300'}`}>{p.count}</Text>
                        </TouchableOpacity>
                    ))}
                    <TouchableOpacity onPress={() => onOpenPicker(message)} accessibilityLabel="Add reaction"
                        className="rounded-full px-2 py-0.5 mb-1 bg-[#2B2D31] items-center justify-center">
                        <Ionicons name="happy-outline" size={15} color="#B5BAC1" />
                    </TouchableOpacity>
                </View>
            )}
        </View>
    );
}

export default memo(ChatMessageItem);
