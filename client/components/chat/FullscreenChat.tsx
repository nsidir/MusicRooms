import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { socket } from '../../services/socket';
import { imageSource } from '../../services/uploads';
import { addFloating, FloatingMessage, holdTime } from '../../systems/chat/floating';
import type { ChatMessage } from '../../systems/chat/types';
import type { RoomStyle } from '../../systems/room/settings';
import { useRoomStyle } from '../room/roomStyle';
import { useKeyboardPadding } from '../../hooks/use-keyboard-padding';

const NATIVE = Platform.OS !== 'web';

const HIDDEN_KEY = 'musicrooms.fullscreenChatHidden';
const MEDIA_MAX_W = 150;
const MEDIA_MAX_H = 100;
/** An empty message box that was clicked goes away after this. */
const EMPTY_BOX_MS = 8000;

/** The mark beside a message, in the room's colour: its shape, and what stands in it (else the sender's initial). */
const MARKS: Record<RoomStyle, { shape: string; icon?: keyof typeof Ionicons.glyphMap }> = {
    classic: { shape: 'rounded-full' },
    chat: { shape: 'rounded-full' },
    den: { shape: 'rounded-lg', icon: 'cafe' },
    christmas: { shape: 'rounded-full', icon: 'snow' },
    reef: { shape: 'rounded-full', icon: 'fish' },
    orbit: { shape: 'rounded-full', icon: 'planet' },
    arcade: { shape: 'rounded-none', icon: 'game-controller' },
    garden: { shape: 'rounded-2xl rounded-bl-none', icon: 'flower' },
    stage: { shape: 'rounded-xl', icon: 'musical-notes' },
    lodge: { shape: 'rounded-sm', icon: 'eye' },
};

/** One message: slides in, stays long enough to read, fades out. */
function Floating({ message, leaving, onGone }: FloatingMessage & { onGone: (id: string) => void }) {
    const { style, handwriting, titleFont } = useRoomStyle();
    const [opacity] = useState(() => new Animated.Value(0));
    useEffect(() => {
        const fade = (toValue: number, duration: number) => Animated.timing(opacity, { toValue, duration, useNativeDriver: NATIVE });
        const life = leaving
            ? fade(0, 300)
            : Animated.sequence([fade(1, 300), Animated.delay(holdTime(message.text)), fade(0, 700)]);
        life.start(({ finished }) => { if (finished) onGone(message.id); });
        return () => life.stop();
    }, [leaving, message.id, message.text, opacity, onGone]);

    const { shape, icon } = MARKS[style];
    const font = handwriting ?? titleFont;
    const media = message.gif ?? message.image;
    const scale = media ? Math.min(1, MEDIA_MAX_W / media.width, MEDIA_MAX_H / media.height) : 1;
    return (
        <Animated.View style={[styles.message, { opacity, transform: [{ translateX: opacity.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
            <View className={`w-7 h-7 mr-2.5 items-center justify-center bg-primary border border-white/40 ${shape}`}>
                {icon
                    ? <Ionicons name={icon} size={14} color="white" />
                    : <Text className="text-white text-xs font-bold">{(message.sender || '?').charAt(0).toUpperCase()}</Text>}
            </View>
            <View className="flex-1">
                <Text
                    style={[styles.text, font ? { fontFamily: font, fontSize: handwriting ? 19 : 14 } : { fontSize: 13, fontWeight: '800' }]}
                    numberOfLines={1}
                >
                    {message.sender}
                </Text>
                {!!message.text && <Text style={[styles.text, { fontWeight: '600' }]} numberOfLines={5}>{message.text}</Text>}
                {media && (
                    <Image
                        source={{ uri: message.gif ? message.gif.url : imageSource(media.url)! }}
                        style={{ width: media.width * scale, height: media.height * scale, borderRadius: 6, marginTop: 4 }}
                        contentFit="cover"
                        accessibilityLabel={message.gif?.title || 'Image'}
                        autoplay
                    />
                )}
            </View>
        </Animated.View>
    );
}

/** The message box. `onTyping`: it is in use, so it must stay. */
function MessageBox({ roomId, onTyping }: { roomId: string; onTyping: (typing: boolean) => void }) {
    const input = useRef<TextInput>(null);
    const [text, setText] = useState('');
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused || text) return;
        const idle = setTimeout(() => input.current?.blur(), EMPTY_BOX_MS);
        return () => clearTimeout(idle);
    }, [focused, text]);
    const typing = focused || !!text;
    useEffect(() => { onTyping(typing); }, [typing, onTyping]);

    const send = () => {
        if (text.trim()) socket.emit('message', { roomId, text: text.trim() });
        setText('');
    };
    return (
        <View className={`flex-row items-center bg-black/50 rounded-full border pl-4 pr-1 ${focused ? 'border-primary' : 'border-white/25'}`} style={{ height: BOX_HEIGHT }}>
            <TextInput
                ref={input}
                className={`flex-1 text-white text-sm ${NATIVE ? '' : 'outline-none'}`}
                style={{ minWidth: 0, paddingVertical: 0 }}
                placeholder="Say something..."
                placeholderTextColor="rgba(255, 255, 255, 0.65)"
                value={text}
                maxLength={500}
                onChangeText={setText}
                onSubmitEditing={send}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                blurOnSubmit={false}
                // Android would cover a sideways screen with an editor of its own
                disableFullscreenUI
            />
            <TouchableOpacity onPress={send} accessibilityRole="button" accessibilityLabel="Send" className="w-8 h-8 rounded-full bg-primary items-center justify-center ml-2">
                <Ionicons name="send" size={14} color="white" />
            </TouchableOpacity>
        </View>
    );
}

interface Props {
    roomId: string;
    /** Show the buttons and the message box (see useFullscreenFrame). */
    awake: boolean;
    /** Web: leaves full screen. Phones are turned back upright instead. */
    onExit?: () => void;
}

/**
 * Over a full-screen video: new chat messages at the right, without a
 * background, a box to write one, and the button that turns the chat off.
 * With no messages and the cursor at rest, only the video shows.
 */
export default function FullscreenChat({ roomId, awake, onExit }: Props) {
    const insets = useSafeAreaInsets();
    const keyboard = useKeyboardPadding();
    const [hidden, setHidden] = useState(false);
    const [typing, setTyping] = useState(false);
    const [floating, setFloating] = useState<FloatingMessage[]>([]);
    const open = awake || typing;

    useEffect(() => {
        AsyncStorage.getItem(HIDDEN_KEY).then(v => setHidden(v === '1')).catch(() => {});
    }, []);
    const toggle = () => {
        setHidden(!hidden);
        setTyping(false);
        AsyncStorage.setItem(HIDDEN_KEY, hidden ? '0' : '1').catch(() => {});
    };

    useEffect(() => {
        if (hidden) return;
        const onMessage = (message: ChatMessage) => setFloating(list => addFloating(list, message));
        socket.on('message', onMessage);
        return () => {
            socket.off('message', onMessage);
            setFloating([]);
        };
    }, [hidden]);
    const onGone = useCallback((id: string) => setFloating(list => list.filter(f => f.message.id !== id)), []);

    return (
        <>
            {/* An embedded player keeps cursor moves to itself: while the buttons are away this catches the first one */}
            {!NATIVE && !open && <View style={[StyleSheet.absoluteFill, { zIndex: 4, cursor: 'none' } as any]} />}
            <View pointerEvents="box-none" style={[styles.chat, { right: 16 + insets.right }, NATIVE && { bottom: 16 + insets.bottom + keyboard }]}>
                <View pointerEvents="none" style={styles.messages}>
                    {floating.map(f => <Floating key={f.message.id} {...f} onGone={onGone} />)}
                </View>
                {/* Its place is kept while it is away, so the messages don't jump */}
                <View pointerEvents="box-none" style={{ height: BOX_HEIGHT, marginTop: 12 }}>
                    {open && !hidden && <MessageBox roomId={roomId} onTyping={setTyping} />}
                </View>
            </View>
            {open && (
                <View style={[styles.buttons, { top: 12 + insets.top, right: 16 + insets.right }]}>
                    <TouchableOpacity onPress={toggle} accessibilityRole="button" className="flex-row items-center bg-black/60 px-3 py-2 rounded-full">
                        <Ionicons name={hidden ? 'chatbubbles-outline' : 'chatbubbles'} size={14} color="#ccc" />
                        <Text className="text-gray-200 text-xs font-bold ml-2">{hidden ? 'Show chat' : 'Hide chat'}</Text>
                    </TouchableOpacity>
                    {onExit && (
                        <TouchableOpacity onPress={onExit} accessibilityRole="button" accessibilityLabel="Exit fullscreen" className="bg-black/60 p-2 rounded-full ml-2">
                            <Ionicons name="contract" size={14} color="#ccc" />
                        </TouchableOpacity>
                    )}
                </View>
            )}
        </>
    );
}

const BOX_HEIGHT = 40;

const styles = StyleSheet.create({
    // Clear of the buttons above and the player's own controls below
    chat: { position: 'absolute', top: 56, bottom: 64, width: '27%', minWidth: 220, maxWidth: 340, zIndex: 5 },
    messages: { flex: 1, justifyContent: 'flex-end', overflow: 'hidden' },
    message: { flexDirection: 'row', marginTop: 12 },
    buttons: { position: 'absolute', flexDirection: 'row', alignItems: 'center', zIndex: 6 },
    // The shadow keeps white readable on a bright picture
    text: { color: 'white', fontSize: 15, lineHeight: 20, textShadowColor: 'rgba(0, 0, 0, 0.95)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 5 },
});
