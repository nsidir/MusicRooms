import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { deleteDownload, downloadsSupported, downloadTrack, useDownloads } from "../../services/downloads";
import {
  createPlaylist, deletePlaylist, linkPlaylist, removeFromPlaylist, renameOfflinePlaylist, syncPlaylists, usePlaylists,
} from "../../services/playlists";
import { isOffline, useConnection } from "../../services/connection";
import { DownloadedTrack, formatSize, isLocalSong, needsSync, OfflinePlaylist, PlaylistSong } from "../../systems/offline/library";
import { deviceSongsSupported, scanDeviceSongs, useDeviceSongs } from "../../services/deviceSongs";
import { currentSong, playQueue, stop, toggle, useOfflinePlayer } from "../../systems/offline/player";
import PlayerBar from "./PlayerBar";
import AddSongsSheet from "./AddSongsSheet";
import PlaylistPicker from "./PlaylistPicker";

type Tab = "songs" | "phone" | "playlists";

const TABS: Tab[] = deviceSongsSupported ? ["songs", "phone", "playlists"] : ["songs", "playlists"];

const ACCENT = "#E11D48";

interface Props {
  /** Leave the library (the screen's back button); none when it is the home page's offline view. */
  onExit?: () => void;
}

/**
 * The phone's own music: saved songs and playlists, playable without the
 * server. Its own screen, and the home page while offline. Playback keeps
 * going when it unmounts; entering a room stops it.
 */
export default function MyMusic({ onExit }: Props) {
  const { tracks, saving } = useDownloads();
  const device = useDeviceSongs();
  const playlists = usePlaylists();
  const player = useOfflinePlayer();
  const connection = useConnection();

  const [tab, setTab] = useState<Tab>("songs");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ playlist: OfflinePlaylist | null } | null>(null);
  const [picking, setPicking] = useState<PlaylistSong | null>(null);
  const [newName, setNewName] = useState("");
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    Promise.all([AsyncStorage.getItem("authToken"), AsyncStorage.getItem("isGuest")])
      .then(([token, isGuest]) => setSignedIn(!!token && isGuest !== "1"))
      .catch(() => { });
    void syncPlaylists();
  }, []);

  const open = playlists.find((p) => p.id === openId) ?? null;
  const playing = currentSong(player);
  // Everything playable from the phone: songs saved from YouTube, then the phone's own music
  const library: DownloadedTrack[] = [...tracks, ...device.songs];
  const savedIds = new Set(library.map((t) => t.videoId));

  const goBack = () => (open ? setOpenId(null) : onExit?.());

  const playSongs = (songs: PlaylistSong[], index: number, playlistId: string | null) => {
    const song = songs[index];
    if (playing?.videoId === song.videoId && player.playlistId === playlistId) return toggle();
    void playQueue(songs, index, playlistId);
  };

  const songMenu = (song: PlaylistSong, playlist: OfflinePlaylist | null) => {
    const saved = savedIds.has(song.videoId);
    Alert.alert(song.title, undefined, [
      { text: "Add to playlist", onPress: () => setPicking(song) },
      playlist
        ? { text: "Remove from playlist", style: "destructive", onPress: () => removeFromPlaylist(playlist.id, song.videoId) }
        : saved && !isLocalSong(song.videoId)
          ? { text: "Remove from phone", style: "destructive", onPress: () => confirmDelete(song) }
          : { text: "Cancel", style: "cancel" },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const confirmDelete = (song: PlaylistSong) =>
    Alert.alert("Remove from phone", `"${song.title}" will need a connection to play again.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          if (playing?.videoId === song.videoId) stop();
          deleteDownload(song.videoId);
        },
      },
    ]);

  const confirmDeletePlaylist = (p: OfflinePlaylist) =>
    Alert.alert("Delete playlist", `Delete "${p.name}" from this phone?${p.linked && p.serverId ? " The copy on your profile stays." : ""} Songs stay saved.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          if (player.playlistId === p.id) stop();
          setOpenId(null);
          deletePlaylist(p.id);
        },
      },
    ]);

  const createNew = () => {
    if (!newName.trim()) return;
    const p = createPlaylist(newName);
    setNewName("");
    setOpenId(p.id);
  };

  const songRow = (song: PlaylistSong, index: number, list: PlaylistSong[], playlist: OfflinePlaylist | null, size?: number) => {
    const isCurrent = playing?.videoId === song.videoId && player.playlistId === (playlist?.id ?? null);
    const saved = savedIds.has(song.videoId);
    const busy = saving.includes(song.videoId);
    const local = isLocalSong(song.videoId);
    const thumb = library.find((t) => t.videoId === song.videoId)?.thumbnail ?? (local ? null : `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`);
    const canPlay = saved || (!local && connection.internet);
    return (
      <TouchableOpacity
        onPress={() => (canPlay ? playSongs(list, index, playlist?.id ?? null) : undefined)}
        className={`flex-row items-center py-2 border-b border-gray-800 ${canPlay ? "" : "opacity-40"}`}
        accessibilityLabel={`Play ${song.title}`}
      >
        <View>
          {thumb ? (
            <Image source={{ uri: thumb }} style={{ width: 52, height: 52, borderRadius: 6, backgroundColor: "#222" }} />
          ) : (
            <View style={{ width: 52, height: 52, borderRadius: 6 }} className="bg-gray-800 items-center justify-center">
              <Ionicons name="musical-note" size={20} color="#888" />
            </View>
          )}
          {isCurrent && (
            <View className="absolute inset-0 rounded-md bg-black/50 items-center justify-center">
              <Ionicons name={player.playing ? "volume-high" : "pause"} size={18} color="white" />
            </View>
          )}
        </View>
        <View className="flex-1 ml-3 mr-2">
          <Text className={`text-base ${isCurrent ? "text-primary font-bold" : "text-white"}`} numberOfLines={1}>{song.title}</Text>
          <View className="flex-row items-center mt-0.5">
            {busy ? (
              <><ActivityIndicator size="small" color={ACCENT} style={{ transform: [{ scale: 0.6 }] }} /><Text className="text-gray-500 text-xs">Saving…</Text></>
            ) : local ? (
              <><Ionicons name="phone-portrait-outline" size={12} color="#9CA3AF" /><Text className="text-gray-500 text-xs ml-1">{saved ? "Phone music" : "No longer on this phone"}</Text></>
            ) : saved ? (
              <><Ionicons name="checkmark-circle" size={12} color="#22C55E" /><Text className="text-gray-500 text-xs ml-1">{size ? `Saved · ${formatSize(size)}` : "Saved"}</Text></>
            ) : (
              <><Ionicons name="cloud-outline" size={12} color="#9CA3AF" /><Text className="text-gray-500 text-xs ml-1">{connection.internet ? "Streams over the internet" : "Not on this phone"}</Text></>
            )}
          </View>
        </View>
        {!saved && !local && !busy && connection.internet && (
          <TouchableOpacity
            onPress={() => downloadTrack(song.videoId, song.title).catch((e: unknown) =>
              Alert.alert("Couldn’t save", e instanceof Error ? e.message : "Try again later"))}
            className="p-2"
            accessibilityLabel={`Save ${song.title}`}
          >
            <Ionicons name="download-outline" size={18} color="#9CA3AF" />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => songMenu(song, playlist)} className="p-2" accessibilityLabel={`More for ${song.title}`}>
          <Ionicons name="ellipsis-vertical" size={18} color="#9CA3AF" />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  if (!downloadsSupported) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        <Text className="text-gray-400 text-center">Your music on the phone is available in the mobile app.</Text>
      </View>
    );
  }

  const asSongs = (list: DownloadedTrack[]): PlaylistSong[] => list.map((t) => ({ videoId: t.videoId, title: t.title }));
  const savedSongs = asSongs(tracks);
  const phoneSongs = asSongs(device.songs);

  return (
    <View className="flex-1">
      <View className="px-5">
        {(open || onExit) && (
          <TouchableOpacity accessibilityRole="button" onPress={goBack} className="flex-row items-center self-start py-1 pr-3 mb-3">
            <Ionicons name="chevron-back" size={20} color="white" />
            <Text className="text-white font-bold ml-1">{open ? "Playlists" : "Back"}</Text>
          </TouchableOpacity>
        )}

        {open ? (
          <PlaylistHeader
            playlist={open}
            signedIn={signedIn}
            serverUp={connection.server === true}
            missing={open.songs.filter((s) => !savedIds.has(s.videoId) && !isLocalSong(s.videoId)).length}
            online={connection.internet}
            onPlay={() => {
              const first = open.songs.findIndex((s) => savedIds.has(s.videoId) || connection.internet);
              if (first >= 0) void playQueue(open.songs, first, open.id);
            }}
            onAdd={() => setAdding({ playlist: open })}
            onDelete={() => confirmDeletePlaylist(open)}
            onDownloadMissing={() => open.songs
              .filter((s) => !savedIds.has(s.videoId) && !isLocalSong(s.videoId))
              .forEach((s) => { downloadTrack(s.videoId, s.title).catch(() => { }); })}
          />
        ) : (
          <>
            <View className="flex-row items-end justify-between">
              <Text className="text-white text-3xl font-bold">My music</Text>
              {connection.internet && <TouchableOpacity
                onPress={() => setAdding({ playlist: null })}
                className="flex-row items-center bg-primary rounded-full px-3 py-2"
                accessibilityLabel="Add songs"
              >
                <Ionicons name="add" size={16} color="white" />
                <Text className="text-white text-xs font-bold ml-1">Add songs</Text>
              </TouchableOpacity>}
            </View>
            <View className="flex-row items-center mt-1 mb-4">
              {isOffline(connection) && <Ionicons name="cloud-offline-outline" size={12} color="#EAB308" style={{ marginRight: 4 }} />}
              <Text className="text-secondary text-xs flex-1">
                {!connection.internet
                  ? "You\u2019re offline. Your saved music still plays."
                  : connection.server === false
                    ? "Rooms are unavailable right now. You can still find, save and play music."
                    : "Saved on this phone. Plays without a connection."}
              </Text>
            </View>
            <View className="flex-row bg-surface rounded-xl p-1 mb-2 border border-gray-800">
              {TABS.map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setTab(t)}
                  className={`flex-1 py-2 rounded-lg items-center ${tab === t ? "bg-primary" : ""}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t }}
                >
                  <Text className={`text-sm font-bold ${tab === t ? "text-white" : "text-gray-400"}`}>
                    {t === "songs" ? `Saved (${tracks.length})` : t === "phone" ? `On phone (${device.songs.length})` : `Playlists (${playlists.length})`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </View>

      {open ? (
        <FlatList
          data={open.songs}
          keyExtractor={(s) => s.videoId}
          contentContainerClassName="px-5 pb-4"
          renderItem={({ item, index }) => songRow(item, index, open.songs, open)}
          ListEmptyComponent={
            <View className="items-center mt-10">
              <Ionicons name="musical-notes-outline" size={40} color="#444" />
              <Text className="text-gray-500 text-sm mt-3 text-center">No songs yet. Tap “Add songs” to find some on YouTube.</Text>
            </View>
          }
        />
      ) : tab === "songs" ? (
        <FlatList
          data={tracks}
          keyExtractor={(t) => t.videoId}
          contentContainerClassName="px-5 pb-4"
          ListHeaderComponent={saving.length > 0 ? (
            <View className="flex-row items-center py-2">
              <ActivityIndicator size="small" color={ACCENT} />
              <Text className="text-gray-400 text-xs ml-2">Saving {saving.length} song{saving.length > 1 ? "s" : ""}…</Text>
            </View>
          ) : null}
          renderItem={({ item, index }: { item: DownloadedTrack; index: number }) => songRow(savedSongs[index], index, savedSongs, null, item.size)}
          initialNumToRender={20}
          windowSize={10}
          ListEmptyComponent={
            <View className="items-center mt-10 px-6">
              <Ionicons name="download-outline" size={40} color="#444" />
              <Text className="text-gray-500 text-sm mt-3 text-center">
                No saved songs yet. Tap “Add songs” to find songs on YouTube, or the download button under the player in a room.
              </Text>
            </View>
          }
        />
      ) : tab === "phone" ? (
        <FlatList
          data={device.songs}
          keyExtractor={(t) => t.videoId}
          contentContainerClassName="px-5 pb-4"
          ListHeaderComponent={
            <View className="flex-row items-center bg-surface border border-gray-800 rounded-xl px-3 py-2 my-2">
              <Ionicons name="phone-portrait-outline" size={18} color="#9CA3AF" />
              <Text className="text-gray-300 text-xs flex-1 ml-2">
                {device.scanning
                  ? "Looking for music on this phone…"
                  : device.denied
                    ? "Allow access to your music to see it here."
                    : device.scanned
                      ? `${device.songs.length} song${device.songs.length === 1 ? "" : "s"} from this phone`
                      : "Find the music already on this phone"}
              </Text>
              {device.scanning ? (
                <ActivityIndicator size="small" color={ACCENT} />
              ) : (
                <TouchableOpacity onPress={() => void scanDeviceSongs()} className="px-2 py-1" accessibilityRole="button">
                  <Text className="text-primary text-xs font-bold">{device.scanned ? "Rescan" : "Scan this phone"}</Text>
                </TouchableOpacity>
              )}
            </View>
          }
          renderItem={({ index }) => songRow(phoneSongs[index], index, phoneSongs, null)}
          initialNumToRender={20}
          windowSize={10}
          ListEmptyComponent={device.scanned && !device.scanning ? (
            <Text className="text-gray-500 text-sm text-center mt-6 px-6">No music files found on this phone.</Text>
          ) : null}
        />
      ) : (
        <FlatList
          data={playlists}
          keyExtractor={(p) => p.id}
          contentContainerClassName="px-5 pb-4"
          ListHeaderComponent={
            <View className="flex-row items-center my-2">
              <TextInput
                className="flex-1 bg-surface text-white px-3 py-3 rounded-xl border border-gray-700"
                placeholder="New playlist name"
                placeholderTextColor="#666"
                value={newName}
                onChangeText={setNewName}
                onSubmitEditing={createNew}
                returnKeyType="done"
              />
              <TouchableOpacity
                onPress={createNew}
                disabled={!newName.trim()}
                className={`ml-2 bg-primary px-4 py-3 rounded-xl ${newName.trim() ? "" : "opacity-50"}`}
              >
                <Text className="text-white font-bold">Create</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity onPress={() => setOpenId(item.id)} className="flex-row items-center py-3 border-b border-gray-800">
              <View className="w-12 h-12 rounded-md bg-surface border border-gray-800 items-center justify-center">
                <Ionicons name={player.playlistId === item.id ? "volume-high" : "list"} size={20} color={player.playlistId === item.id ? ACCENT : "#9CA3AF"} />
              </View>
              <View className="flex-1 ml-3">
                <Text className="text-white text-base" numberOfLines={1}>{item.name}</Text>
                <Text className="text-gray-500 text-xs mt-0.5">
                  {item.songs.length} song{item.songs.length === 1 ? "" : "s"}
                  {item.linked ? " · on your profile" : ""}
                </Text>
              </View>
              {item.linked && <Ionicons name={needsSync(item) ? "cloud-upload-outline" : "cloud-done-outline"} size={18} color="#9CA3AF" />}
              <Ionicons name="chevron-forward" size={18} color="#555" style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <Text className="text-gray-500 text-sm text-center mt-6 px-6">
              Make a playlist from songs on YouTube. It plays without the server, and you can put it on your profile.
            </Text>
          }
        />
      )}

      <PlayerBar />

      {adding && <AddSongsSheet playlist={adding.playlist && (playlists.find((p) => p.id === adding.playlist!.id) ?? null)} onClose={() => setAdding(null)} />}
      {picking && <PlaylistPicker song={picking} onClose={() => setPicking(null)} />}
    </View>
  );
}

interface HeaderProps {
  playlist: OfflinePlaylist;
  signedIn: boolean;
  serverUp: boolean;
  missing: number;
  /** Internet (YouTube) is reachable: songs can be added and saved. */
  online: boolean;
  onPlay: () => void;
  onAdd: () => void;
  onDelete: () => void;
  onDownloadMissing: () => void;
}

/** An open playlist: name (tap to rename), its link to the profile, and actions. */
function PlaylistHeader({ playlist, signedIn, serverUp, missing, online, onPlay, onAdd, onDelete, onDownloadMissing }: HeaderProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(playlist.name);

  const save = () => {
    renameOfflinePlaylist(playlist.id, name);
    setEditing(false);
  };

  const linkStatus = !playlist.linked
    ? "Only on this phone"
    : !signedIn
      ? "Sign in to put it on your profile"
      : !needsSync(playlist)
        ? playlist.songs.some((s) => isLocalSong(s.videoId)) ? "On your profile (songs from this phone stay here)" : "On your profile, up to date"
        : serverUp
          ? "Updating your profile…"
          : "Goes on your profile when the server is back";

  return (
    <View className="mb-2">
      {editing ? (
        <TextInput
          className="text-white text-2xl font-bold border-b border-primary pb-1"
          value={name}
          onChangeText={setName}
          onSubmitEditing={save}
          onBlur={save}
          autoFocus
          returnKeyType="done"
        />
      ) : (
        <TouchableOpacity onPress={() => { setName(playlist.name); setEditing(true); }} className="flex-row items-center" accessibilityLabel="Rename playlist">
          <Text className="text-white text-2xl font-bold flex-shrink" numberOfLines={1}>{playlist.name}</Text>
          <Ionicons name="pencil" size={14} color="#777" style={{ marginLeft: 8 }} />
        </TouchableOpacity>
      )}
      <Text className="text-gray-500 text-xs mt-1">
        {playlist.songs.length} song{playlist.songs.length === 1 ? "" : "s"}
        {missing > 0 ? ` · ${missing} not on this phone` : ""}
      </Text>

      <View className="flex-row items-center bg-surface border border-gray-800 rounded-xl px-3 py-2 mt-3">
        <Ionicons name={playlist.linked ? "person-circle" : "phone-portrait-outline"} size={20} color={playlist.linked ? ACCENT : "#9CA3AF"} />
        <View className="flex-1 ml-2">
          <Text className="text-white text-sm font-bold">Show on my profile</Text>
          <Text className="text-gray-500 text-xs">{linkStatus}</Text>
        </View>
        <Switch
          value={playlist.linked}
          onValueChange={(v) => linkPlaylist(playlist.id, v)}
          trackColor={{ true: ACCENT, false: "#374151" }}
          thumbColor="white"
        />
      </View>

      <View className="flex-row items-center mt-3 gap-2">
        <TouchableOpacity
          onPress={onPlay}
          disabled={playlist.songs.length === 0}
          className={`flex-row items-center bg-primary rounded-full px-4 py-2 ${playlist.songs.length ? "" : "opacity-50"}`}
        >
          <Ionicons name="play" size={16} color="white" />
          <Text className="text-white font-bold ml-1">Play</Text>
        </TouchableOpacity>
        {online && (
          <TouchableOpacity onPress={onAdd} className="flex-row items-center border border-gray-700 rounded-full px-4 py-2">
            <Ionicons name="add" size={16} color="#ddd" />
            <Text className="text-gray-200 font-bold ml-1">Add songs</Text>
          </TouchableOpacity>
        )}
        {missing > 0 && online && (
          <TouchableOpacity onPress={onDownloadMissing} className="p-2" accessibilityLabel="Save the missing songs on this phone">
            <Ionicons name="download-outline" size={20} color="#ddd" />
          </TouchableOpacity>
        )}
        <View className="flex-1" />
        <TouchableOpacity onPress={onDelete} className="p-2" accessibilityLabel="Delete playlist">
          <Ionicons name="trash-outline" size={18} color="#9CA3AF" />
        </TouchableOpacity>
      </View>
    </View>
  );
}
