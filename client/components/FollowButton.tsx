import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useFollow } from '../hooks/use-follow';
import type { Profile } from '../app/interfaces/user';

interface Props {
    profile: Profile;
    onChange: (updated: Profile) => void;
    className?: string;
}

export default function FollowButton({ profile, onChange, className = '' }: Props) {
    const { toggle, pending, error } = useFollow(profile, onChange);
    const following = profile.isFollowing;

    return (
        <View className={className}>
            <TouchableOpacity
                accessibilityRole="button"
                disabled={pending}
                onPress={toggle}
                className={`items-center rounded-xl py-3 ${following
                    ? 'bg-transparent border border-gray-600 active:bg-gray-800'
                    : 'bg-primary active:bg-rose-700'}`}
            >
                {pending ? (
                    <ActivityIndicator size="small" color="white" />
                ) : (
                    <Text className="text-white text-base font-bold">{following ? 'Following' : 'Follow'}</Text>
                )}
            </TouchableOpacity>
            {error && <Text className="text-red-400 text-xs text-center mt-2">{error}</Text>}
        </View>
    );
}
