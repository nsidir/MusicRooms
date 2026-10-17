import { useEffect, useState } from "react";
import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { API_URL } from "../../services/api";
import type { GetUserResponse, User } from "../interfaces/user";
import type { ApiErrorResponse } from "../interfaces/auth";

export default function ProfilePage() {
  const { username } = useLocalSearchParams<{ username?: string }>();

  const [user, setUser] = useState<User | null>(null);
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
      try {
        const res = await fetch(`${API_URL}/api/users/username/${encodeURIComponent(username)}`);
        const data: GetUserResponse | ApiErrorResponse = await res.json();

        if (!res.ok) {
          throw new Error("error" in data ? data.error : "Failed to load profile");
        }

        if (!cancelled) {
          setUser((data as GetUserResponse).user);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Something went wrong");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchProfile();

    return () => {
      cancelled = true;
    };
  }, [username]);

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

  if (error || !user) {
    return (
      <>
        <Stack.Screen options={{ title: "Profile" }} />
        <View className="flex-1 items-center justify-center bg-dark px-6">
          <Text className="text-red-400 text-center">{error || "Profile not found"}</Text>
        </View>
      </>
    );
  }

  const memberSince = new Date(user.createdAt).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <Stack.Screen options={{ title: user.username }} />
      <ScrollView contentContainerClassName="flex-grow items-center p-6 bg-dark">
        <Image
          source={{ uri: user.avatarUrl || `https://i.pravatar.cc/160?u=${user.username}` }}
          className="w-28 h-28 rounded-full mb-4"
        />
        <Text className="text-white text-2xl font-bold">{user.username}</Text>
        <Text className="text-secondary mt-1">@{user.username}</Text>
        {user.isGuest && (
          <Text className="text-primary text-xs font-bold mt-2 uppercase">Guest</Text>
        )}
        <Text className="text-gray-300 text-center mt-3.5">
          {user.bio || "This user hasn't written a bio yet."}
        </Text>

        <View className="w-full flex-row justify-around my-7 py-4 border-t border-b border-gray-700">
          <Stat value={memberSince} label="Member since" />
        </View>

        <TouchableOpacity
          className="w-full items-center bg-primary rounded-xl py-3.5 active:bg-rose-700"
          accessibilityRole="button"
          onPress={() => console.log("Follow pressed — friendship endpoint not built yet")}
        >
          <Text className="text-white text-base font-bold">Follow</Text>
        </TouchableOpacity>

        <View className="w-full mt-8">
          <Text className="text-white text-xl font-bold mb-3">About</Text>
          <Text className="text-secondary text-xs">No public rooms yet.</Text>
        </View>
      </ScrollView>
    </>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className="items-center">
      <Text className="text-white text-lg font-bold mb-1">{value}</Text>
      <Text className="text-secondary text-xs">{label}</Text>
    </View>
  );
}