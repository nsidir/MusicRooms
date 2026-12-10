import { useEffect, useReducer, useState } from "react";
import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, Alert, FlatList, GestureResponderEvent, Image, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { deleteDownload, downloadsSupported, useDownloads } from "../services/downloads";
import { DownloadedTrack, formatSize } from "../systems/offline/library";
import { next, offlinePosition, playTrack, seek, stop, toggle, useOfflinePlayer } from "../systems/offline/player";

const formatTime = (s: number): string => {
  const total = Math.max(0, Math.floor(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** Songs saved on this phone, playable without the server. */
export default function DownloadsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tracks, saving } = useDownloads();
  const player = useOfflinePlayer();

  // Leaving the screen ends offline playback (rooms use the same audio output)
  useEffect(() => () => stop(), []);

  // Advance the progress bar while playing
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!player.playing) return;
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [player.playing]);

  const [barWidth, setBarWidth] = useState(0);
  const onSeek = (e: GestureResponderEvent) => {
    if (barWidth > 0 && player.duration > 0) void seek((e.nativeEvent.locationX / barWidth) * player.duration);
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const confirmDelete = (track: DownloadedTrack) =>
    Alert.alert("Remove download", `Remove "${track.title}" from this phone?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          if (player.track?.videoId === track.videoId) stop();
          deleteDownload(track.videoId);
        },
      },
    ]);

  const position = offlinePosition(player);
  const fraction = player.duration > 0 ? Math.min(1, position / player.duration) : 0;

  return (
    <View className="flex-1 bg-dark" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom }}>
      <Stack.Screen options={{ title: "Downloads" }} />
      <View className="px-6">
        <TouchableOpacity accessibilityRole="button" onPress={goBack} className="self-start flex-row items-center mb-4">
          <Ionicons name="chevron-back" size={20} color="white" />
          <Text className="text-white font-bold ml-1">Back</Text>
        </TouchableOpacity>
        <Text className="text-white text-2xl font-bold">Downloads</Text>
        <Text className="text-secondary text-xs mt-1 mb-4">
          {downloadsSupported
            ? "Songs saved on this phone. They play without the server or an internet connection."
            : "Downloads are available in the mobile app."}
        </Text>
      </View>

      <FlatList
        data={tracks}
        keyExtractor={(t) => t.videoId}
        contentContainerClassName="px-6 pb-4"
        ListHeaderComponent={saving.length > 0 ? (
          <View className="flex-row items-center py-2">
            <ActivityIndicator size="small" color="#E11D48" />
            <Text className="text-gray-400 text-xs ml-2">Saving {saving.length} song{saving.length > 1 ? "s" : ""}…</Text>
          </View>
        ) : null}
        ListEmptyComponent={downloadsSupported ? (
          <Text className="text-gray-500 text-sm italic mt-4">
            Nothing saved yet. In a room, tap the download button under the player to save the song that is playing.
          </Text>
        ) : null}
        renderItem={({ item }) => {
          const current = player.track?.videoId === item.videoId;
          return (
            <TouchableOpacity
              onPress={() => (current ? toggle() : void playTrack(item))}
              className="flex-row items-center py-2 border-b border-gray-800"
              accessibilityLabel={`Play ${item.title}`}
            >
              {item.thumbnail ? (
                <Image source={{ uri: item.thumbnail }} style={{ width: 52, height: 52, borderRadius: 4, backgroundColor: "#222" }} />
              ) : (
                <View style={{ width: 52, height: 52, borderRadius: 4 }} className="bg-gray-800 items-center justify-center">
                  <Ionicons name="musical-notes" size={20} color="#666" />
                </View>
              )}
              <View className="flex-1 ml-3 mr-2">
                <Text className={`text-base ${current ? "text-primary" : "text-white"}`} numberOfLines={1}>{item.title}</Text>
                <Text className="text-gray-500 text-xs mt-0.5">{formatSize(item.size)}</Text>
              </View>
              <TouchableOpacity onPress={() => confirmDelete(item)} className="p-2" accessibilityLabel={`Remove ${item.title}`}>
                <Ionicons name="trash-outline" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            </TouchableOpacity>
          );
        }}
      />

      {player.track && (
        <View className="bg-surface border-t border-gray-800 px-4 pt-3 pb-3">
          <View className="flex-row items-center">
            <View className="flex-1 mr-2">
              <Text className="text-white font-bold" numberOfLines={1}>{player.track.title}</Text>
              {!!player.error && <Text className="text-red-400 text-xs mt-0.5">{player.error}</Text>}
            </View>
            {player.loading ? (
              <ActivityIndicator color="#E11D48" style={{ width: 40 }} />
            ) : (
              <TouchableOpacity
                onPress={toggle}
                accessibilityLabel={player.playing ? "Pause" : "Play"}
                className="w-10 h-10 rounded-full bg-primary items-center justify-center"
              >
                <Ionicons name={player.playing ? "pause" : "play"} size={18} color="white" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => void next()} accessibilityLabel="Next" className="p-2 ml-1">
              <Ionicons name="play-skip-forward" size={18} color="#ccc" />
            </TouchableOpacity>
          </View>
          <View className="flex-row items-center mt-2">
            <Text className="text-gray-400 text-xs w-10" style={{ fontVariant: ["tabular-nums"] }}>{formatTime(position)}</Text>
            <View
              className="flex-1 mx-2 justify-center"
              style={{ height: 24 }}
              onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
              onStartShouldSetResponder={() => player.duration > 0}
              onResponderRelease={onSeek}
              accessibilityRole="adjustable"
              accessibilityLabel="Position"
            >
              <View pointerEvents="none" className="h-1 rounded-full bg-gray-700 overflow-hidden">
                <View style={{ width: `${fraction * 100}%`, height: "100%", backgroundColor: "#E11D48" }} />
              </View>
            </View>
            <Text className="text-gray-500 text-xs w-10 text-right" style={{ fontVariant: ["tabular-nums"] }}>{formatTime(player.duration)}</Text>
          </View>
        </View>
      )}
    </View>
  );
}
