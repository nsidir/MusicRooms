import { useEffect, useState } from "react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  ActivityIndicator, Alert, Image, Platform, ScrollView, Switch, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DraggableList } from "../../components/mix/DraggableList";
import { thumbnailUrl } from "../../components/mix/ui";
import { moveItem } from "../../systems/mix/reorder";
import { API_URL } from "../../services/api";
import { serverFetch } from "../../services/serverFetch";
import {
  ListSong, deleteSavedList, fetchSavedLists, saveList, updateSavedList,
} from "../../services/lists";

/** Same cap as the server (services/listService MAX_LIST_ITEMS). */
const MAX_SONGS = 200;

interface SearchResult {
  videoId: string;
  title: string;
  artists: string;
}

const showError = (message: string) => {
  if (Platform.OS === "web") window.alert(message);
  else Alert.alert("Playlist", message);
};

const confirmDelete = (name: string): Promise<boolean> => {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(`Delete "${name}"?`));
  return new Promise((resolve) =>
    Alert.alert("Delete playlist", `Delete "${name}"?`, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Delete", style: "destructive", onPress: () => resolve(true) },
    ]),
  );
};

/**
 * Create (/playlist/new) or edit one of your saved lists outside a room: the
 * same lists a room's "My list" saves and loads.
 */
export default function PlaylistEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isNew = id === "new";
  const isWeb = Platform.OS === "web";

  const [name, setName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [items, setItems] = useState<ListSong[]>([]);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [token, guest] = await Promise.all([AsyncStorage.getItem("authToken"), AsyncStorage.getItem("isGuest")]);
      if (!token || guest === "1") {
        if (!cancelled) setBlocked("Sign up to create playlists.");
      } else if (!isNew) {
        try {
          const list = (await fetchSavedLists()).find((l) => l.id === id);
          if (cancelled) return;
          if (!list) {
            setBlocked("Playlist not found.");
          } else {
            setName(list.name);
            setIsPublic(list.isPublic);
            setItems(list.items);
          }
        } catch (e: any) {
          if (!cancelled) setBlocked(e?.message || "Could not load the playlist.");
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, isNew]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await serverFetch(`${API_URL}/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");
      setResults(data.results || []);
      if (!data.results?.length) showError(`Nothing found for "${q}".`);
    } catch (e: any) {
      showError(e?.message || "Search failed");
    } finally {
      setSearching(false);
    }
  };

  const add = (result: SearchResult) => {
    if (items.length >= MAX_SONGS) return showError(`A playlist holds up to ${MAX_SONGS} songs.`);
    const title = result.artists ? `${result.title} - ${result.artists}` : result.title;
    setItems((prev) => [...prev, { videoId: result.videoId, title }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      if (isNew) await saveList(name.trim(), items, isPublic);
      else await updateSavedList(id, { name: name.trim(), items, isPublic });
      goBack();
    } catch (e: any) {
      showError(e?.message || "Could not save the playlist.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!(await confirmDelete(name))) return;
    try {
      await deleteSavedList(id);
      goBack();
    } catch (e: any) {
      showError(e?.message || "Could not delete the playlist.");
    }
  };

  const canSave = !!name.trim() && items.length > 0 && !saving;
  const added = new Set(items.map((i) => i.videoId));
  const title = isNew ? "New playlist" : "Edit playlist";

  return (
    <>
      <Stack.Screen options={{ title }} />
      <ScrollView
        className="bg-dark"
        scrollEnabled={!dragging}
        contentContainerClassName="flex-grow p-6 w-full max-w-xl self-center"
        // Room for the status and navigation bars (p-6 = 24)
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center justify-between mb-4">
          <TouchableOpacity accessibilityRole="button" onPress={goBack} className="flex-row items-center">
            <Ionicons name="chevron-back" size={20} color="white" />
            <Text className="text-white font-bold ml-1">Back</Text>
          </TouchableOpacity>
          {!loading && !blocked && (
            <TouchableOpacity
              onPress={save}
              disabled={!canSave}
              className={`bg-primary px-4 py-2 rounded-full ${canSave ? "" : "opacity-50"}`}
            >
              <Text className="text-white font-bold">{saving ? "Saving…" : "Save"}</Text>
            </TouchableOpacity>
          )}
        </View>

        <Text className="text-white text-2xl font-bold mb-4">{title}</Text>

        {loading ? (
          <ActivityIndicator size="large" color="#FF3366" className="mt-10" />
        ) : blocked ? (
          <Text className="text-secondary">{blocked}</Text>
        ) : (
          <>
            <TextInput
              className={`bg-surface text-white px-4 py-3 rounded-xl border border-gray-700 mb-3 ${isWeb ? "outline-none" : ""}`}
              placeholder="Playlist name"
              placeholderTextColor="#666"
              value={name}
              onChangeText={setName}
              maxLength={100}
            />

            <View className="flex-row items-center bg-surface px-4 py-3 rounded-xl border border-gray-700 mb-6">
              <Ionicons name={isPublic ? "globe-outline" : "lock-closed-outline"} size={18} color="#ccc" />
              <View className="flex-1 ml-3">
                <Text className="text-white font-bold">{isPublic ? "Public" : "Private"}</Text>
                <Text className="text-secondary text-xs">
                  {isPublic ? "Anyone visiting your profile can see it" : "Only you can see it"}
                </Text>
              </View>
              <Switch value={isPublic} onValueChange={setIsPublic} />
            </View>

            <Text className="text-white font-bold mb-2">
              Songs ({items.length}/{MAX_SONGS})
            </Text>
            {items.length === 0 ? (
              <Text className="text-secondary text-sm mb-6">No songs yet: search below to add some.</Text>
            ) : (
              <View className="mb-6">
                <DraggableList
                  items={items}
                  keyOf={(item, i) => `${item.videoId}-${i}`}
                  enabled
                  onMove={(_item, from, to) => setItems((prev) => moveItem(prev, from, to))}
                  onDragActive={setDragging}
                  renderItem={(item, index, handle) => (
                    <View className="flex-row items-center py-1.5">
                      <Image
                        source={{ uri: thumbnailUrl(item.videoId) }}
                        style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: "#222" }}
                      />
                      <Text className="flex-1 text-white text-sm ml-3 mr-2" numberOfLines={1}>{item.title}</Text>
                      <TouchableOpacity
                        onPress={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                        accessibilityLabel="Remove from playlist"
                        className="p-2"
                      >
                        <Ionicons name="close" size={16} color="#888" />
                      </TouchableOpacity>
                      {handle}
                    </View>
                  )}
                />
              </View>
            )}

            <Text className="text-white font-bold mb-2">Add songs</Text>
            <View className="flex-row items-center mb-3">
              <TextInput
                className={`flex-1 bg-surface text-white px-4 py-3 rounded-xl border border-gray-700 ${isWeb ? "outline-none" : ""}`}
                placeholder="Search songs"
                placeholderTextColor="#666"
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={search}
                returnKeyType="search"
              />
              <TouchableOpacity onPress={search} disabled={searching} className="bg-primary p-3 rounded-xl ml-2">
                {searching
                  ? <ActivityIndicator size="small" color="white" />
                  : <Ionicons name="search" size={18} color="white" />}
              </TouchableOpacity>
            </View>
            {results.map((r) => (
              <View key={r.videoId} className="flex-row items-center py-1.5 border-b border-gray-800">
                <Image
                  source={{ uri: thumbnailUrl(r.videoId) }}
                  style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: "#222" }}
                />
                <View className="flex-1 ml-3 mr-2">
                  <Text className="text-white text-sm" numberOfLines={1}>{r.title}</Text>
                  <Text className="text-secondary text-xs" numberOfLines={1}>{r.artists}</Text>
                </View>
                <TouchableOpacity onPress={() => add(r)} accessibilityLabel="Add to playlist" className="p-2">
                  <Ionicons name={added.has(r.videoId) ? "checkmark-circle" : "add-circle-outline"} size={22} color="#FF3366" />
                </TouchableOpacity>
              </View>
            ))}

            {!isNew && (
              <TouchableOpacity onPress={remove} className="flex-row items-center justify-center mt-8 py-3">
                <Ionicons name="trash-outline" size={16} color="#f87171" />
                <Text className="text-red-400 font-bold ml-2">Delete playlist</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}
