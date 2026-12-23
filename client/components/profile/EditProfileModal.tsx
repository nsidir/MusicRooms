import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PALETTES } from '../../systems/room/settings';
import { imageSource, pickImage, uploadImage } from '../../services/uploads';
import { avatarFor, social } from '../../services/social';
import type { Profile } from '../../app/interfaces/user';

/** Same cap as the server (services/profileService MAX_BIO_LENGTH). */
const MAX_BIO = 300;

interface Props {
    profile: Profile;
    onClose: () => void;
    onSaved: (profile: Profile) => void;
}

const showError = (message: string) => {
    if (Platform.OS === 'web') window.alert(message);
    else Alert.alert('Profile', message);
};

type ImageField = 'avatarUrl' | 'bannerUrl';

/** Bio, avatar, banner and colours of the signed-in user's profile. */
export default function EditProfileModal({ profile, onClose, onSaved }: Props) {
    const insets = useSafeAreaInsets();
    const [bio, setBio] = useState(profile.bio || '');
    const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
    const [bannerUrl, setBannerUrl] = useState(profile.bannerUrl);
    const [palette, setPalette] = useState(profile.palette);
    const [uploading, setUploading] = useState<ImageField | null>(null);
    const [saving, setSaving] = useState(false);
    const isWeb = Platform.OS === 'web';

    const upload = async (field: ImageField) => {
        try {
            const picked = await pickImage();
            if (!picked) return;
            setUploading(field);
            const url = await uploadImage(picked);
            (field === 'avatarUrl' ? setAvatarUrl : setBannerUrl)(url);
        } catch (e: any) {
            showError(e?.message || 'Upload failed');
        } finally {
            setUploading(null);
        }
    };

    const save = async () => {
        setSaving(true);
        try {
            onSaved(await social.updateProfile({ bio, avatarUrl, bannerUrl, palette }));
        } catch (e: any) {
            showError(e?.message || 'Could not save your profile');
            setSaving(false);
        }
    };

    const imageButtons = (field: ImageField, value: string | null) => (
        <View className="flex-row mt-2">
            <TouchableOpacity onPress={() => upload(field)} disabled={!!uploading} className="bg-gray-800 px-3 py-1.5 rounded-full mr-2 flex-row items-center">
                {uploading === field
                    ? <ActivityIndicator size="small" color="#ddd" />
                    : <Ionicons name="image-outline" size={14} color="#ddd" />}
                <Text className="text-gray-200 text-xs font-bold ml-1">Upload</Text>
            </TouchableOpacity>
            {!!value && (
                <TouchableOpacity
                    onPress={() => (field === 'avatarUrl' ? setAvatarUrl : setBannerUrl)(null)}
                    className="bg-gray-800 px-3 py-1.5 rounded-full flex-row items-center"
                >
                    <Ionicons name="trash-outline" size={14} color="#ddd" />
                    <Text className="text-gray-200 text-xs font-bold ml-1">Remove</Text>
                </TouchableOpacity>
            )}
        </View>
    );

    const banner = imageSource(bannerUrl);

    return (
        <Modal transparent animationType="fade" visible onRequestClose={onClose}>
            <View className="flex-1 bg-black/70 items-center justify-center p-4" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
                <View className="bg-surface w-full max-w-lg rounded-2xl border border-gray-700" style={{ maxHeight: '90%' }}>
                    <View className="flex-row items-center justify-between px-5 pt-5 pb-3">
                        <Text className="text-white text-xl font-bold">Edit profile</Text>
                        <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
                            <Ionicons name="close" size={22} color="#aaa" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerClassName="px-5 pb-5">
                        <Text className="text-gray-200 font-bold mb-2">Banner</Text>
                        {banner
                            ? <Image source={{ uri: banner }} className="w-full h-24 rounded-xl" resizeMode="cover" />
                            : <View className="w-full h-24 rounded-xl bg-dark border border-gray-700 items-center justify-center">
                                <Text className="text-gray-500 text-xs">No banner</Text>
                            </View>}
                        {imageButtons('bannerUrl', bannerUrl)}

                        <Text className="text-gray-200 font-bold mt-5 mb-2">Avatar</Text>
                        <Image source={{ uri: avatarFor({ username: profile.username, avatarUrl }) }} className="w-20 h-20 rounded-full" />
                        {imageButtons('avatarUrl', avatarUrl)}

                        <Text className="text-gray-200 font-bold mt-5 mb-2">Bio</Text>
                        <TextInput
                            className={`bg-dark text-white px-3 py-2 rounded-lg border border-gray-700 ${isWeb ? 'outline-none' : ''}`}
                            style={{ minHeight: 80, textAlignVertical: 'top' }}
                            multiline
                            placeholder="Tell people about your taste in music"
                            placeholderTextColor="#666"
                            value={bio}
                            onChangeText={setBio}
                            maxLength={MAX_BIO}
                        />
                        <Text className="text-gray-500 text-xs text-right mt-1">{bio.length}/{MAX_BIO}</Text>

                        <Text className="text-gray-200 font-bold mt-3 mb-2">Colours</Text>
                        <View className="flex-row flex-wrap">
                            {PALETTES.map(p => (
                                <TouchableOpacity
                                    key={p.id}
                                    onPress={() => setPalette(p.id)}
                                    accessibilityLabel={p.name}
                                    className={`flex-row items-center px-3 py-1.5 rounded-full mr-2 mb-2 border ${palette === p.id ? 'border-white' : 'border-gray-700'}`}
                                    style={{ backgroundColor: p.surface }}
                                >
                                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: p.primary }} />
                                    <Text className="text-white text-xs font-bold ml-1.5">{p.name}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </ScrollView>

                    <View className="flex-row justify-end px-5 py-4 border-t border-gray-700">
                        <TouchableOpacity onPress={onClose} className="px-4 py-2 mr-2">
                            <Text className="text-gray-300 font-bold">Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={save}
                            disabled={saving || !!uploading}
                            className={`bg-primary px-5 py-2 rounded-full ${saving || uploading ? 'opacity-50' : ''}`}
                        >
                            <Text className="text-white font-bold">{saving ? 'Saving…' : 'Save'}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
