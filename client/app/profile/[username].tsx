import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import FollowButton from "../../components/FollowButton";
import { avatarFor, getStoredUserId, social } from "../../services/social";
import type { OwnedRoom, Profile, UserSummary } from "../interfaces/user";

type Tab = "rooms" | "followers" | "following";

export default function ProfilePage() {
  const { username } = useLocalSearchParams<{ username?: string }>();
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<OwnedRoom[]>([]);
  const [followers, setFollowers] = useState<UserSummary[]>([]);
  const [following, setFollowing] = useState<UserSummary[]>([]);
  const [tab, setTab] = useState<Tab>("rooms");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!username) {
      setError("No username provided");
      setLoading(false);
      return;
    }

    let cancelled = false;

    const fetchProfile = async () => {
      setLoading(true);
      setError(null);
      setTab("rooms");
      try {
        const [p, me] = await Promise.all([social.getProfileByUsername(username), getStoredUserId()]);
        const [r, frs, fng] = await Promise.all([
          social.getOwnedRooms(p.userId),
          social.getFollowers(p.userId),
          social.getFollowing(p.userId),
        ]);
        if (cancelled) return;
        setProfile(p);
        setViewerId(me);
        setRooms(r);
        setFollowers(frs);
        setFollowing(fng);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Something went wrong");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchProfile();

    return () => {
      cancelled = true;
    };
  }, [username]);

  // Following/unfollowing changes who's in this profile's follower list
  const handleFollowChange = useCallback((updated: Profile) => {
    setProfile(updated);
    social.getFollowers(updated.userId).then(setFollowers).catch(() => {});
  }, []);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const openProfile = (name: string) =>
    router.push({ pathname: "/profile/[username]", params: { username: name } });

  const openRoom = (roomId: string) =>
    router.push({ pathname: "/room/[id]", params: { id: roomId } });

  const header = (
    <TouchableOpacity accessibilityRole="button" onPress={goBack} className="self-start flex-row items-center mb-4">
      <Ionicons name="chevron-back" size={20} color="white" />
      <Text className="text-white font-bold ml-1">Back</Text>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: "Profile" }} />
        <View className="flex-1 items-center justify-center bg-dark">
          <ActivityIndicator size="large" color="#FF3366" />
        </View>
      </>
    );
  }

  if (error || !profile) {
    return (
      <>
        <Stack.Screen options={{ title: "Profile" }} />
        <View className="flex-1 bg-dark p-6">
          {header}
          <View className="flex-1 items-center justify-center">
            <Text className="text-red-400 text-center">{error || "Profile not found"}</Text>
          </View>
        </View>
      </>
    );
  }

  const isSelf = viewerId === profile.userId;
  const memberSince = new Date(profile.createdAt).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <Stack.Screen options={{ title: profile.username }} />
      <ScrollView className="bg-dark" contentContainerClassName="flex-grow p-6 w-full max-w-xl self-center">
        {header}

        <View className="items-center">
          <Image source={{ uri: avatarFor(profile) }} className="w-28 h-28 rounded-full mb-4" />
          <Text className="text-white text-2xl font-bold">{profile.username}</Text>
          <Text className="text-secondary mt-1">
            @{profile.username} · Joined {memberSince}
          </Text>
          {profile.isGuest && (
            <Text className="text-primary text-xs font-bold mt-2 uppercase">Guest</Text>
          )}
          <Text className="text-gray-300 text-center mt-3.5">
            {profile.bio || "This user hasn't written a bio yet."}
          </Text>
        </View>

        <View className="flex-row justify-around my-6 py-4 border-t border-b border-gray-700">
          <Stat value={rooms.length} label="Rooms" active={tab === "rooms"} onPress={() => setTab("rooms")} />
          <Stat value={profile.followerCount} label="Followers" active={tab === "followers"} onPress={() => setTab("followers")} />
          <Stat value={profile.followingCount} label="Following" active={tab === "following"} onPress={() => setTab("following")} />
        </View>

        {!isSelf && <FollowButton profile={profile} onChange={handleFollowChange} className="mb-6" />}

        {tab === "rooms" && (
          <Section
            title="Rooms"
            empty={`${isSelf ? "You don't" : `${profile.username} doesn't`} own any open rooms.`}
            count={rooms.length}
          >
            {rooms.map((room) => (
              <RoomRow key={room.roomId} room={room} onPress={() => openRoom(room.roomId)} />
            ))}
          </Section>
        )}

        {tab === "followers" && (
          <Section title="Followers" empty="No followers yet." count={followers.length}>
            {followers.map((u) => (
              <UserRow key={u.userId} user={u} onPress={() => openProfile(u.username)} />
            ))}
          </Section>
        )}

        {tab === "following" && (
          <Section title="Following" empty="Not following anyone yet." count={following.length}>
            {following.map((u) => (
              <UserRow key={u.userId} user={u} onPress={() => openProfile(u.username)} />
            ))}
          </Section>
        )}
      </ScrollView>
    </>
  );
}

function Stat({ value, label, active, onPress }: { value: number; label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} className="items-center px-3">
      <Text className={`text-lg font-bold mb-1 ${active ? "text-primary" : "text-white"}`}>{value}</Text>
      <Text className={`text-xs ${active ? "text-primary" : "text-secondary"}`}>{label}</Text>
    </TouchableOpacity>
  );
}

function Section({ title, empty, count, children }: { title: string; empty: string; count: number; children: ReactNode }) {
  return (
    <View className="w-full">
      <Text className="text-white text-xl font-bold mb-3">{title}</Text>
      {count === 0 ? <Text className="text-secondary text-sm">{empty}</Text> : children}
    </View>
  );
}

function RoomRow({ room, onPress }: { room: OwnedRoom; onPress: () => void }) {
  const live = room.listeners > 0;
  return (
    <TouchableOpacity
      onPress={onPress}
      className="bg-surface p-4 mb-3 rounded-xl border border-gray-700 flex-row justify-between items-center active:bg-gray-800"
    >
      <View className="flex-1 mr-3">
        <Text className="text-white font-bold text-base" numberOfLines={1}>{room.name}</Text>
        <Text className="text-secondary text-xs mt-0.5" numberOfLines={1}>
          {room.nowPlaying ? `♪ ${room.nowPlaying}` : "Nothing playing"}
        </Text>
      </View>
      <View className="flex-row items-center">
        <View className={`w-2 h-2 rounded-full mr-1.5 ${live ? "bg-green-500" : "bg-gray-600"}`} />
        <Text className="text-gray-400 text-xs">{live ? `${room.listeners} listening` : "Idle"}</Text>
      </View>
    </TouchableOpacity>
  );
}

function UserRow({ user, onPress }: { user: UserSummary; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      className="flex-row items-center py-2.5 border-b border-gray-800 active:bg-gray-800"
    >
      <Image source={{ uri: avatarFor(user) }} className="w-10 h-10 rounded-full mr-3" />
      <View className="flex-1">
        <Text className="text-white font-bold">{user.username}</Text>
        <Text className="text-secondary text-xs">@{user.username}{user.isGuest ? " · Guest" : ""}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color="#666" />
    </TouchableOpacity>
  );
}
