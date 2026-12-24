import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
    CONTENT_OPTIONS, GENRES, MAX_DJS, PALETTES, RoomSettings, SEAT_MODES, STYLES, normalizeSettings,
} from '../../systems/room/settings';
import { isDecorated, roomDecor } from '../../systems/room/decor';
import DecorPicker, { DecorShortcuts } from './DecorPicker';
import { imageSource, pickImage, uploadImage } from '../../services/uploads';

interface Props {
    value: RoomSettings;
    onChange: (next: RoomSettings) => void;
}

const showError = (message: string) => {
    if (Platform.OS === 'web') window.alert(message);
    else Alert.alert('Upload failed', message);
};

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
    return (
        <View className="mb-5">
            <Text className="text-gray-200 font-bold mb-1">{title}</Text>
            {!!hint && <Text className="text-gray-500 text-xs mb-2">{hint}</Text>}
            {children}
        </View>
    );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
    return (
        <TouchableOpacity
            onPress={onPress}
            className={`px-3 py-1.5 rounded-full mr-2 mb-2 border ${active ? 'bg-primary border-primary' : 'bg-dark border-gray-700'}`}
        >
            <Text className={`text-xs font-bold ${active ? 'text-white' : 'text-gray-300'}`}>{label}</Text>
        </TouchableOpacity>
    );
}

/**
 * The room options: who can join, the look, what plays, and how the DJ seat
 * works. Every default matches the original room.
 */
export default function RoomOptionsForm({ value, onChange }: Props) {
    const [uploading, setUploading] = useState(false);
    const set = (patch: Partial<RoomSettings>) => onChange(normalizeSettings({ ...value, ...patch }));
    const setTheme = (patch: Partial<RoomSettings['theme']>) => set({ theme: { ...value.theme, ...patch } });
    const decorStyle = value.theme.style;
    const setDecor = (ids: string[]) => setTheme({ decor: { ...value.theme.decor, [decorStyle]: ids } });
    const content = CONTENT_OPTIONS.find(c => c.id === value.content)!;
    const style = STYLES.find(s => s.id === value.theme.style)!;
    const seatMode = SEAT_MODES.find(m => m.id === value.seatMode)!;
    const background = imageSource(value.theme.backgroundUrl);

    const uploadBackground = async () => {
        try {
            const picked = await pickImage();
            if (!picked) return;
            setUploading(true);
            setTheme({ backgroundUrl: await uploadImage(picked) });
        } catch (e: any) {
            showError(e?.message || 'Please try again.');
        } finally {
            setUploading(false);
        }
    };

    return (
        <View>
            <Section
                title="Who can join"
                hint={value.visibility === 'private'
                    ? 'Hidden from the room list. People join with the invite code or link.'
                    : 'Listed for everyone.'}
            >
                <View className="flex-row flex-wrap">
                    <Chip label="Public" active={value.visibility === 'public'} onPress={() => set({ visibility: 'public' })} />
                    <Chip label="Private" active={value.visibility === 'private'} onPress={() => set({ visibility: 'private' })} />
                </View>
            </Section>

            <Section title="What plays here" hint={content.hint}>
                <View className="flex-row flex-wrap">
                    {CONTENT_OPTIONS.map(c => (
                        <Chip key={c.id} label={c.label} active={value.content === c.id} onPress={() => set({ content: c.id })} />
                    ))}
                </View>
            </Section>

            {value.content === 'music' && (
                <Section
                    title="Hide video"
                    hint={value.hideVideo ? 'Audio only: the cover art is shown instead of the video.' : 'Off: the video is shown.'}
                >
                    <View className="flex-row items-center">
                        <Switch value={value.hideVideo} onValueChange={(v) => set({ hideVideo: v })} />
                        <Text className="text-gray-300 text-sm ml-2">{value.hideVideo ? 'On' : 'Off'}</Text>
                    </View>
                </Section>
            )}

            {value.content !== 'movies' && (
                <Section title="Genre" hint="A label shown on the room, used to filter the room list.">
                    <View className="flex-row flex-wrap">
                        {GENRES.map(g => (
                            <Chip key={g.id} label={g.label} active={value.genre === g.id} onPress={() => set({ genre: g.id })} />
                        ))}
                    </View>
                </Section>
            )}

            <Section title="Style" hint={style.hint}>
                <View className="flex-row flex-wrap">
                    {STYLES.map(s => (
                        <Chip key={s.id} label={s.name} active={value.theme.style === s.id} onPress={() => setTheme({ style: s.id })} />
                    ))}
                </View>
            </Section>

            {isDecorated(decorStyle) && (
                <Section title="Decorations" hint="Tap to add or take away. You can also do this in the room, with the brush button.">
                    <View className="mb-3"><DecorShortcuts style={decorStyle} onChange={setDecor} /></View>
                    <DecorPicker style={decorStyle} value={roomDecor(decorStyle, value.theme.decor[decorStyle]).map(d => d.id)} onChange={setDecor} />
                </Section>
            )}

            <Section title="Look">
                <View className="flex-row flex-wrap mb-2">
                    {PALETTES.map(p => {
                        const active = value.theme.palette === p.id;
                        return (
                            <TouchableOpacity
                                key={p.id}
                                onPress={() => setTheme({ palette: p.id })}
                                accessibilityLabel={`${p.name} colours`}
                                className="items-center mr-3 mb-2"
                            >
                                <View
                                    style={{
                                        width: 40, height: 40, borderRadius: 20, backgroundColor: p.dark,
                                        borderWidth: 3, borderColor: active ? p.primary : p.surface,
                                        alignItems: 'center', justifyContent: 'center',
                                    }}
                                >
                                    <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: p.primary }} />
                                </View>
                                <Text className={`text-[10px] mt-1 ${active ? 'text-white font-bold' : 'text-gray-500'}`}>{p.name}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
                <View className="flex-row items-center">
                    {background ? (
                        <Image source={{ uri: background }} style={{ width: 64, height: 40, borderRadius: 6, backgroundColor: '#222' }} />
                    ) : (
                        <View style={{ width: 64, height: 40, borderRadius: 6 }} className="bg-dark border border-gray-700 items-center justify-center">
                            <Ionicons name="image-outline" size={18} color="#666" />
                        </View>
                    )}
                    <TouchableOpacity onPress={uploadBackground} disabled={uploading} className="bg-gray-800 px-3 py-2 rounded-lg ml-3 flex-row items-center">
                        {uploading ? <ActivityIndicator size="small" color="#ccc" /> : <Ionicons name="cloud-upload-outline" size={14} color="#ccc" />}
                        <Text className="text-gray-200 text-xs font-bold ml-1">{background ? 'Change background' : 'Background image'}</Text>
                    </TouchableOpacity>
                    {background && (
                        <TouchableOpacity onPress={() => setTheme({ backgroundUrl: null })} className="px-3 py-2">
                            <Text className="text-gray-400 text-xs">Remove</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </Section>

            {value.content !== 'movies' && (
                <Section
                    title="Personal lists"
                    hint={value.personalLists
                        ? 'Everyone builds their own list (only they see it). When it is their turn as DJ, their next song plays.'
                        : 'Off: one shared queue that everyone adds to.'}
                >
                    <View className="flex-row items-center">
                        <Switch value={value.personalLists} onValueChange={(v) => set({ personalLists: v })} />
                        <Text className="text-gray-300 text-sm ml-2">{value.personalLists ? 'On' : 'Off'}</Text>
                    </View>
                </Section>
            )}

            {value.personalLists && (
                <Section
                    title="DJs at a time"
                    hint={value.djCount === 1
                        ? "One DJ: only their list plays. Everyone else's list waits until they get the seat."
                        : 'The DJs take turns: one song each, in rotation. A DJ with an empty list is skipped.'}
                >
                    <View className="flex-row items-center">
                        <TouchableOpacity
                            onPress={() => set({ djCount: value.djCount - 1 })}
                            disabled={value.djCount <= 1}
                            className={`w-9 h-9 rounded-full bg-gray-800 items-center justify-center ${value.djCount <= 1 ? 'opacity-40' : ''}`}
                        >
                            <Ionicons name="remove" size={18} color="white" />
                        </TouchableOpacity>
                        <Text className="text-white text-lg font-bold mx-4">{value.djCount}</Text>
                        <TouchableOpacity
                            onPress={() => set({ djCount: value.djCount + 1 })}
                            disabled={value.djCount >= MAX_DJS}
                            className={`w-9 h-9 rounded-full bg-gray-800 items-center justify-center ${value.djCount >= MAX_DJS ? 'opacity-40' : ''}`}
                        >
                            <Ionicons name="add" size={18} color="white" />
                        </TouchableOpacity>
                    </View>
                </Section>
            )}

            <Section title="Getting the DJ seat" hint={seatMode.hint}>
                <View className="flex-row flex-wrap">
                    {SEAT_MODES.map(m => (
                        <Chip key={m.id} label={m.label} active={value.seatMode === m.id} onPress={() => set({ seatMode: m.id })} />
                    ))}
                </View>
            </Section>
        </View>
    );
}
