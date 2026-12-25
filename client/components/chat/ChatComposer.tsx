import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { vars } from 'nativewind';
import { PaperContext, useIconColors } from '../room/roomStyle';
import { CLASSIC_COLORS, colorVars } from '../../systems/room/settings';
import EmojiPicker from './EmojiPicker';
import GifPicker from './GifPicker';
import type { GifResult } from '../../services/gifs';
import type { ChatImage } from '../../systems/chat/types';
import { imageFromBlob, pickImage, PickedImage, uploadImage } from '../../services/uploads';
import { clipboardImage } from '../../systems/chat/paste';

interface Props {
    onSendText: (text: string) => void;
    onSendGif: (gif: GifResult, query: string) => void;
    onSendImage: (image: ChatImage) => void;
    onError: (message: string) => void;
    /** Height of the emoji and GIF pickers, where there is little room. */
    pickerHeight?: number;
    /** A picker opened or closed. */
    onPicker?: (open: boolean) => void;
}

type Panel = 'emoji' | 'gif' | null;

// On the den's paper the pickers keep their dark look
const PICKER_VARS = vars(colorVars(CLASSIC_COLORS));

/**
 * Chat input with Discord-style buttons on the right: GIF and emoji pickers
 * open as panels above the input. Emoji are inserted at the cursor; picking a
 * GIF sends it straight away.
 */
export default function ChatComposer({ onSendText, onSendGif, onSendImage, onError, pickerHeight, onPicker }: Props) {
    const [text, setText] = useState('');
    const [panel, setPanel] = useState<Panel>(null);
    const [uploading, setUploading] = useState(false);
    const selection = useRef({ start: 0, end: 0 });
    const input = useRef<TextInput>(null);
    const isWeb = Platform.OS === 'web';
    const icons = useIconColors();
    const paper = useContext(PaperContext);

    const picking = panel !== null;
    useEffect(() => { onPicker?.(picking); }, [picking, onPicker]);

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

    // Upload an image and send it straight away (like a GIF); null = nothing picked
    const sendImage = async (get: () => Promise<PickedImage | null>) => {
        setPanel(null);
        try {
            const picked = await get();
            if (!picked) return;
            setUploading(true);
            const url = await uploadImage(picked);
            onSendImage({ url, width: picked.width, height: picked.height });
        } catch (e: any) {
            onError(e?.message || 'Could not send that image');
        } finally {
            setUploading(false);
        }
    };

    // Web: an image pasted into the input is sent like a picked one
    // (re-attached each render, so it always sends with the latest props)
    useEffect(() => {
        const node = input.current as unknown as HTMLElement | null;
        if (!isWeb || !node?.addEventListener) return;
        const onPaste = (e: ClipboardEvent) => {
            const blob = clipboardImage(e.clipboardData);
            if (!blob) return;
            e.preventDefault();
            sendImage(() => imageFromBlob(blob));
        };
        node.addEventListener('paste', onPaste);
        return () => node.removeEventListener('paste', onPaste);
    });

    const toggle = (p: Exclude<Panel, null>) => {
        // On mobile the keyboard would cover the panel
        if (!isWeb) Keyboard.dismiss();
        setPanel(cur => (cur === p ? null : p));
    };

    const iconButton = (name: any, label: string, active: boolean, onPress: () => void) => (
        <TouchableOpacity onPress={onPress} accessibilityLabel={label}
            className={`w-9 h-9 shrink-0 rounded-full items-center justify-center ml-1 ${active ? 'bg-primary/30' : ''}`}>
            <Ionicons name={name} size={22} color={active ? icons.strong : icons.chat} />
        </TouchableOpacity>
    );

    return (
        <View className="bg-dark/30 border-t border-gray-700">
            {panel && (
                <View className="px-2 pt-2" style={paper ? PICKER_VARS : undefined}>
                    {panel === 'emoji'
                        ? <EmojiPicker onSelect={insertEmoji} height={pickerHeight ?? 320} autoFocus={isWeb} />
                        : <GifPicker onSelect={(gif, q) => { onSendGif(gif, q); setPanel(null); }} height={pickerHeight ?? 360} autoFocus={isWeb} />}
                </View>
            )}
            <View className="flex-row items-center p-2">
                <View className="flex-1 flex-row items-center bg-dark rounded-xl border border-gray-700 pr-1">
                    <TextInput
                        ref={input}
                        className={`flex-1 text-white p-2 ${isWeb ? 'outline-none' : ''}`}
                        // A web <input> has an intrinsic width it won't shrink below without this
                        style={{ minWidth: 0 }}
                        placeholder="Say something..."
                        placeholderTextColor={icons.placeholder}
                        value={text}
                        maxLength={500}
                        onChangeText={setText}
                        onSelectionChange={e => { selection.current = e.nativeEvent.selection; }}
                        onSubmitEditing={send}
                        onFocus={() => { if (!isWeb) setPanel(null); }}
                        blurOnSubmit={false}
                    />
                    {uploading
                        ? <ActivityIndicator size="small" color={icons.chat} style={{ width: 36, marginLeft: 4, flexShrink: 0 }} />
                        : iconButton('image-outline', 'Send an image', false, () => sendImage(pickImage))}
                    {iconButton('images-outline', 'GIFs', panel === 'gif', () => toggle('gif'))}
                    {iconButton('happy-outline', 'Emoji', panel === 'emoji', () => toggle('emoji'))}
                </View>
                <TouchableOpacity
                    className="bg-gray-700 w-10 h-10 shrink-0 rounded-full items-center justify-center ml-2"
                    onPress={send}
                    accessibilityLabel="Send"
                >
                    <Ionicons name="send" size={18} color={icons.strong} />
                </TouchableOpacity>
            </View>
        </View>
    );
}
