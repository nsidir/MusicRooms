import React, { memo, useState } from 'react';
import { Platform, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessage } from '../../systems/chat/types';
import { reactionPills } from '../../systems/chat/reactions';
import { useRoomStyle } from '../room/roomStyle';
import { INK_SOFT } from '../../systems/room/den';
import { WorldId, isWorld } from '../../systems/room/worlds';
import { noteAuthorStyle } from '../room/DenDecor';
import { thumbnailUrl } from '../mix/ui';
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

/** The shape of a message in the world styles. */
const WORLD_BUBBLE: Record<WorldId, string> = {
    reef: 'rounded-3xl px-4 py-2 border border-gray-700',
    orbit: 'rounded-md p-2 border-l-4 border-primary/60',
    arcade: 'rounded-none p-2 border-2 border-primary/50',
    garden: 'rounded-2xl rounded-bl-none px-3 py-2 border border-gray-700',
    stage: 'rounded-xl p-2 border-b-2 border-primary/60',
    lodge: 'rounded-sm p-2 border border-gray-700 border-t-2 border-t-primary/60',
};

/**
 * One chat message with its reactions. Mobile: long-press to react. Web: a
 * small react button appears at the bottom-right of the bubble on hover.
 * Reaction pills toggle your own reaction; the trailing "+" opens the picker.
 */
function ChatMessageItem({ message, userId, onReact, onOpenPicker, onSenderPress }: Props) {
    const [hovered, setHovered] = useState(false);
    const isWeb = Platform.OS === 'web';
    const { style, handwriting } = useRoomStyle();
    const den = style === 'den';
    const chatFirst = style === 'chat';

    if (message.system && message.track && chatFirst) {
        return (
            <View className="flex-row items-center self-start bg-primary/20 border border-primary/60 rounded-2xl p-2 pr-4 my-2 max-w-[85%]">
                <Image source={{ uri: thumbnailUrl(message.track.videoId) }} style={{ width: 52, height: 52, borderRadius: 10 }} contentFit="cover" />
                <View className="ml-3 flex-shrink">
                    <Text className="text-gray-300 text-xs">Now playing</Text>
                    <Text className="text-white font-bold" numberOfLines={2}>{message.track.title}</Text>
                </View>
            </View>
        );
    }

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

    const padding = media && !message.text ? 'p-1' : chatFirst ? 'px-3.5 py-2.5' : 'p-2';
    const bubble = den
        ? 'px-1'
        : isWorld(style) ? `${WORLD_BUBBLE[style]} ${isMine ? 'bg-primary/25' : 'bg-dark'}`
        : `${chatFirst ? 'rounded-2xl' : 'rounded-lg'} ${padding} ${isMine ? 'bg-primary/20' : 'bg-dark'}`;

    const content = (
        <View className={`mb-2 max-w-[85%] ${isMine && !den ? 'self-end items-end' : 'self-start items-start'}`}>
            <Pressable
                onLongPress={() => onOpenPicker(message)}
                delayLongPress={350}
                onHoverIn={() => setHovered(true)}
                onHoverOut={() => setHovered(false)}
                accessibilityHint="Long-press to react"
                className={bubble}
                style={({ pressed }) => (pressed && !isWeb ? { opacity: 0.8 } : null)}
            >
                {(!isMine || den) && (
                    <TouchableOpacity
                        accessibilityRole="button"
                        disabled={!message.senderId || isMine}
                        onPress={() => message.senderId && onSenderPress(message.senderId, message.sender || 'User')}
                        className={`self-start ${media && !message.text ? 'px-1 pt-1' : ''}`}
                    >
                        {den
                            ? <Text style={noteAuthorStyle(handwriting)}>{isMine ? 'You' : message.sender}</Text>
                            : <Text className="text-primary text-xs font-bold mb-1">{message.sender}</Text>}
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
                        className="w-7 h-7 rounded-full bg-pill border border-gray-700 items-center justify-center"
                    >
                        <Ionicons name="happy-outline" size={15} color={den ? INK_SOFT : '#DBDEE1'} />
                    </TouchableOpacity>
                )}
            </Pressable>

            {pills.length > 0 && (
                <View className={`flex-row flex-wrap mt-1 ${isMine && !den ? 'justify-end' : ''}`}>
                    {pills.map(p => (
                        <TouchableOpacity
                            key={p.emoji}
                            onPress={() => onReact(message.id, p.emoji)}
                            accessibilityLabel={`${p.emoji} ${p.count}${p.mine ? ', you reacted' : ''}`}
                            className={`flex-row items-center rounded-full px-2 py-0.5 mr-1 mb-1 border ${p.mine ? 'bg-primary/25 border-primary' : 'bg-pill border-transparent'}`}
                        >
                            <Text style={{ fontSize: 14 }}>{p.emoji}</Text>
                            <Text className={`text-xs font-bold ml-1 ${p.mine ? 'text-white' : 'text-gray-300'}`}>{p.count}</Text>
                        </TouchableOpacity>
                    ))}
                    <TouchableOpacity onPress={() => onOpenPicker(message)} accessibilityLabel="Add reaction"
                        className="rounded-full px-2 py-0.5 mb-1 bg-pill items-center justify-center">
                        <Ionicons name="happy-outline" size={15} color={den ? INK_SOFT : '#B5BAC1'} />
                    </TouchableOpacity>
                </View>
            )}
        </View>
    );
    if (!chatFirst || isMine) return content;

    // Group chat: the sender's initial beside the bubble
    return (
        <View className="flex-row items-start">
            <View className="w-8 h-8 mr-2 rounded-full bg-primary/30 items-center justify-center">
                <Text className="text-white text-xs font-bold">{(message.sender || '?').charAt(0).toUpperCase()}</Text>
            </View>
            <View className="flex-1">{content}</View>
        </View>
    );
}

export default memo(ChatMessageItem);
