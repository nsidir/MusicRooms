import React, { useRef, useState } from 'react';
import { Keyboard, Platform, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import EmojiPicker from './EmojiPicker';
import GifPicker from './GifPicker';
import type { GifResult } from '../../services/gifs';

interface Props {
    onSendText: (text: string) => void;
    onSendGif: (gif: GifResult, query: string) => void;
}

type Panel = 'emoji' | 'gif' | null;

/**
 * Chat input with Discord-style buttons on the right: GIF and emoji pickers
 * open as panels above the input. Emoji are inserted at the cursor; picking a
 * GIF sends it straight away.
 */
export default function ChatComposer({ onSendText, onSendGif }: Props) {
    const [text, setText] = useState('');
    const [panel, setPanel] = useState<Panel>(null);
    const selection = useRef({ start: 0, end: 0 });
    const input = useRef<TextInput>(null);
    const isWeb = Platform.OS === 'web';

    const send = () => {
        if (!text.trim()) return;
        onSendText(text);
        setText('');
        selection.current = { start: 0, end: 0 };
        setPanel(null);
    };

    const insertEmoji = (emoji: string) => {
        const { start, end } = selection.current;
        const s = Math.min(start, text.length);
        const e = Math.min(Math.max(end, s), text.length);
        const next = text.slice(0, s) + emoji + text.slice(e);
        if (next.length > 500) return;
        setText(next);
        const caret = s + emoji.length;
        selection.current = { start: caret, end: caret };
    };

    const toggle = (p: Exclude<Panel, null>) => {
        // On mobile the keyboard would cover the panel
        if (!isWeb) Keyboard.dismiss();
        setPanel(cur => (cur === p ? null : p));
    };

    const iconButton = (name: any, label: string, active: boolean, onPress: () => void) => (
        <TouchableOpacity onPress={onPress} accessibilityLabel={label}
            className={`w-9 h-9 rounded-full items-center justify-center ml-1 ${active ? 'bg-primary/30' : ''}`}>
            <Ionicons name={name} size={22} color={active ? '#FFFFFF' : '#B5BAC1'} />
        </TouchableOpacity>
    );

    return (
        <View className="bg-dark/30 border-t border-gray-700">
            {panel && (
                <View className="px-2 pt-2">
                    {panel === 'emoji'
                        ? <EmojiPicker onSelect={insertEmoji} height={320} autoFocus={isWeb} />
                        : <GifPicker onSelect={(gif, q) => { onSendGif(gif, q); setPanel(null); }} height={360} autoFocus={isWeb} />}
                </View>
            )}
            <View className="flex-row items-center p-2">
                <View className="flex-1 flex-row items-center bg-dark rounded-xl border border-gray-700 pr-1">
                    <TextInput
                        ref={input}
                        className={`flex-1 text-white p-2 ${isWeb ? 'outline-none' : ''}`}
                        placeholder="Say something..."
                        placeholderTextColor="#666"
                        value={text}
                        maxLength={500}
                        onChangeText={setText}
                        onSelectionChange={e => { selection.current = e.nativeEvent.selection; }}
                        onSubmitEditing={send}
                        onFocus={() => { if (!isWeb) setPanel(null); }}
                        blurOnSubmit={false}
                    />
                    {iconButton('images-outline', 'GIFs', panel === 'gif', () => toggle('gif'))}
                    {iconButton('happy-outline', 'Emoji', panel === 'emoji', () => toggle('emoji'))}
                </View>
                <TouchableOpacity
                    className="bg-gray-700 w-10 h-10 rounded-full items-center justify-center ml-2"
                    onPress={send}
                    accessibilityLabel="Send"
                >
                    <Ionicons name="send" size={18} color="white" />
                </TouchableOpacity>
            </View>
        </View>
    );
}
