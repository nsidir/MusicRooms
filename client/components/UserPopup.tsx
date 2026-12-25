import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import FollowButton from './FollowButton';
import { avatarFor, getStoredUserId, social } from '../services/social';
import type { Profile } from '../app/interfaces/user';

export interface PopupTarget {
    userId: string;
    username: string;
}

interface Props {
    target: PopupTarget | null;
    onClose: () => void;
}

// Small card shown when tapping a username in room chat: quick follow + link to the full profile
export default function UserPopup({ target, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const [viewerId, setViewerId] = useState<string | null>(null);
    // Tagged with the user it was loaded for, so a new target shows nothing stale
    const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null; error: string | null } | null>(null);
    const current = loaded && loaded.userId === target?.userId ? loaded : null;
    const profile = current?.profile ?? null;
    const error = current?.error ?? null;
    const setProfile = (p: Profile) => setLoaded(prev => prev && { ...prev, profile: p });

    useEffect(() => {
        if (!target) return;
        let cancelled = false;

        (async () => {
            try {
                const [p, me] = await Promise.all([social.getProfileById(target.userId), getStoredUserId()]);
                if (cancelled) return;
                setLoaded({ userId: target.userId, profile: p, error: null });
                setViewerId(me);
            } catch (e) {
                if (!cancelled) setLoaded({ userId: target.userId, profile: null, error: e instanceof Error ? e.message : 'Could not load profile' });
            }
        })();

        return () => { cancelled = true; };
    }, [target]);

    const openProfile = () => {
        if (!target) return;
        onClose();
        router.push({ pathname: '/profile/[username]', params: { username: target.username } });
    };

    const isSelf = !!(profile && viewerId === profile.userId);

    return (
        <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable className="flex-1 bg-black/60 items-center justify-center px-6" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }} onPress={onClose}>
                {/* Inner Pressable swallows taps so clicking the card doesn't close it */}
                <Pressable className="w-full max-w-sm bg-surface rounded-2xl border border-gray-700 p-5" onPress={() => {}}>
                    <View className="flex-row items-center mb-4">
                        <Image
                            source={{ uri: avatarFor(profile || { username: target?.username || '' }) }}
                            className="w-14 h-14 rounded-full mr-3"
                        />
                        <View className="flex-1">
                            <Text className="text-white text-lg font-bold" numberOfLines={1}>{target?.username}</Text>
                            {profile ? (
                                <Text className="text-secondary text-xs">
                                    {profile.followerCount} {profile.followerCount === 1 ? 'follower' : 'followers'} · {profile.followingCount} following
                                    {profile.isGuest ? ' · Guest' : ''}
                                </Text>
                            ) : !error && <ActivityIndicator size="small" color="#FF3366" className="self-start mt-1" />}
                        </View>
                    </View>

                    {error && <Text className="text-red-400 text-xs mb-3">{error}</Text>}

                    {profile && !isSelf && (
                        <FollowButton profile={profile} onChange={setProfile} className="mb-2" />
                    )}

                    <TouchableOpacity
                        accessibilityRole="button"
                        onPress={openProfile}
                        className="items-center rounded-xl py-3 bg-dark border border-gray-700 active:bg-gray-800"
                    >
                        <Text className="text-white font-bold">View profile</Text>
                    </TouchableOpacity>
                </Pressable>
            </Pressable>
        </Modal>
    );
}
