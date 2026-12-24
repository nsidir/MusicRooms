import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, Platform, FlatList, LayoutChangeEvent, useWindowDimensions, Alert, Image, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { NavigationBar } from 'expo-navigation-bar';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RoomVideoState } from '../../systems/sync/SyncManager';
import UserPopup, { PopupTarget } from '../../components/UserPopup';
import DeckStage from '../../components/DeckStage';
import PlayerBoundary from '../../components/PlayerBoundary';
import ConnectionBanner from '../../components/room/ConnectionBanner';
import { stop as stopOfflineMusic } from '../../systems/offline/player';
import TransportBar from '../../components/TransportBar';
import MixPanel from '../../components/mix/MixPanel';
import TransitionEditor from '../../components/mix/TransitionEditor';
import TrackMetaEditor from '../../components/mix/TrackMetaEditor';
import { MetaBadges } from '../../components/mix/ui';
import { CinemaRow, HandoffPill, TrackRow } from '../../components/mix/TrackRow';
import { DraggableList } from '../../components/mix/DraggableList';
import { useEdgeScroll } from '../../components/mix/edgeScroll';
import { useKeyboardPadding } from '../../hooks/use-keyboard-padding';
import { phoneRoom } from '../../systems/layout/phoneRoom';
import { PHONE_MAX_SHORT_SIDE, useRotateToFullscreen } from '../../hooks/use-rotate-to-fullscreen';
import TrackMenu from '../../components/mix/TrackMenu';
import { PRESET_LABELS } from '../../systems/mix/automation';
import { DEFAULT_MIX_SETTINGS, mixableQueue, MixSettings, QueueItem, RoomTransition, TrackMeta, TransitionSpec } from '../../systems/mix/types';
import { autoTransition, describeMode } from '../../systems/mix/resolve';
import { socket, initializeSocket } from '../../services/socket';
import ChatMessageItem from '../../components/chat/ChatMessageItem';
import ChatComposer from '../../components/chat/ChatComposer';
import ReactionPicker from '../../components/chat/ReactionPicker';
import { useStickToEnd } from '../../components/chat/useStickToEnd';
import type { ChatImage, ChatMessage, Reactions } from '../../systems/chat/types';
import { applyReactions, reactionPills } from '../../systems/chat/reactions';
import type { GifResult } from '../../services/gifs';
import { API_URL } from '../../services/api';
import CinemaStage from '../../components/cinema/CinemaStage';
import CinemaBrowser, { CinemaPlayRequest } from '../../components/cinema/CinemaBrowser';
import type { CinemaInfo } from '../../services/cinema';
import { vars } from 'nativewind';
import RoomOptionsModal from '../../components/room/RoomOptionsModal';
import MyListPanel from '../../components/room/MyListPanel';
import DjSeatsBar from '../../components/room/DjSeatsBar';
import StealButton, { StealRound } from '../../components/room/StealButton';
import { DenRadio, DenWall, PAPER_STYLE, RADIO_STYLE } from '../../components/room/DenDecor';
import { DenShelf } from '../../components/room/DenShelf';
import { DenAir, Hanging } from '../../components/room/DenAmbience';
import { DecorPanel } from '../../components/room/DecorPicker';
import { isDecorated, roomDecor } from '../../systems/room/decor';
import { WORLDS, isWorld, worldVars } from '../../systems/room/worlds';
import type { Garden } from '../../systems/room/worlds/play';
import { WorldScene } from '../../components/room/worlds';
import { WorldAir } from '../../components/room/worlds/WorldAir';
import { WorldFrame, WorldPage, frameStyle, worldChat } from '../../components/room/worlds/WorldFrame';
import { CHAT_STYLE, ChristmasLights, ChristmasScene, Garland, HEARTH_STYLE, LABEL_STYLE, Snowfall, treeSpace } from '../../components/room/ChristmasDecor';
import { PaperContext, RoomStyleProvider } from '../../components/room/roomStyle';
import { useStyleFonts } from '../../hooks/use-style-fonts';
import { INK, INK_SOFT, WALL, woodVars } from '../../systems/room/den';
import { WINE, christmasVars } from '../../systems/room/christmas';
import JoinCodePrompt from '../../components/room/JoinCodePrompt';
import {
    RoomSettings, allowsMix, allowsRequest, allowsSteal, allowsTracks, genreLabel, normalizeSettings, paletteById, paletteVars,
} from '../../systems/room/settings';
import { imageSource } from '../../services/uploads';
import { nativePlaybackFor } from '../../systems/audio/mode';
import { roomCodeKey } from '../../services/rooms';
import type { ListSong } from '../../services/lists';
import { serverFetch } from '../../services/serverFetch';

interface SearchResult {
    videoId: string;
    title: string;
    artists: string;
    duration: string | null;
    thumbnail: string | null;
}

interface RoomState {
    name?: string;
    /** What the garden style keeps. */
    garden?: Garden;
    currentVideo: RoomVideoState | null;
    djId: string | null;
    ownerId?: string;
    hostId?: string;
    users: string[];
    usernames: Record<string, string>;
    queue: QueueItem[];
    transition?: RoomTransition | null;
    mixSettings?: MixSettings;
    /** The server can stream track audio to the audio engine (absent = no). */
    audioAvailable?: boolean;
    /** The server has Cinema mode (torrent streaming) enabled, and the room allows films. */
    cinemaAvailable?: boolean;
    settings?: RoomSettings;
    /** Private rooms: the code people join with. */
    inviteCode?: string | null;
    /** Personal-lists rooms: the DJs taking turns (djId = whose song plays). */
    djSeats?: string[];
    steal?: StealRound | null;
    stealCooldown?: Record<string, number>;
}

/** Most messages kept on screen (the server keeps the last 100 with reactions). */
const MAX_MESSAGES = 200;

/** Laid out but not shown: what's around the player while it's full screen (unmounting would move the player and reload it). */
const HIDDEN = { display: 'none' } as const;

// Cross-platform alert (Alert.alert is a no-op on react-native-web)
const showAlert = (title: string, message: string) => {
    if (Platform.OS === 'web') {
        window.alert(`${title}\n\n${message}`);
    } else {
        Alert.alert(title, message);
    }
};

// Accepts full URLs, youtu.be links, shorts links, or a bare video ID
const extractVideoId = (input: string): string | null => {
    const trimmed = input.trim();
    if (!trimmed) return null;

    const patterns = [
        /(?:youtube\.com\/watch\?.*v=)([\w-]{11})/,
        /(?:youtu\.be\/)([\w-]{11})/,
        /(?:youtube\.com\/shorts\/)([\w-]{11})/,
        /(?:youtube\.com\/embed\/)([\w-]{11})/,
    ];
    for (const p of patterns) {
        const m = trimmed.match(p);
        if (m) return m[1];
    }
    return /^[\w-]{11}$/.test(trimmed) ? trimmed : null;
};

// Extracts a playlist ID from playlist links (youtube.com/playlist?list=...).
// Links that also contain a video ID (watch?v=...&list=...) are treated as a
// single video by extractVideoId, so the video wins there.
const extractPlaylistId = (input: string): string | null => {
    const trimmed = input.trim();
    if (!trimmed || !/youtu(\.be|be\.com)/.test(trimmed)) return null;
    const m = trimmed.match(/[?&]list=([\w-]+)/);
    return m ? m[1] : null;
};

const QUEUE_FOLDED_KEY = 'musicrooms.queueFolded';

export default function Room() {
    const { id, code: codeParam } = useLocalSearchParams();
    const roomId = id as string;
    const router = useRouter();

    const [userId, setUserId] = useState<string | null>(null);
    const [connected, setConnected] = useState(socket.connected);
    const [roomState, setRoomState] = useState<RoomState>({
        currentVideo: null,
        djId: null,
        users: [],
        usernames: {},
        queue: []
    });
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [djRequest, setDjRequest] = useState<{ requesterId: string; requesterName: string } | null>(null);
    const [popupUser, setPopupUser] = useState<PopupTarget | null>(null);

    const [videoInput, setVideoInput] = useState('');
    // Message whose reaction picker is open
    const [reactingTo, setReactingTo] = useState<ChatMessage | null>(null);
    const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
    const [searching, setSearching] = useState(false);
    // Mix editors: the queue item whose incoming transition is being edited,
    // and the track (queue item or current) whose BPM / key is being tagged
    const [editingTransitionUid, setEditingTransitionUid] = useState<string | null>(null);
    const [editingMetaUid, setEditingMetaUid] = useState<string | null>(null);
    const [menuUid, setMenuUid] = useState<string | null>(null);
    // Cinema mode: the picker, and a torrent the server is resolving for the room
    const [cinemaOpen, setCinemaOpen] = useState(false);
    const [cinemaLoading, setCinemaLoading] = useState<{ title: string; poster: string | null } | null>(null);
    // This viewer's layout: chat hidden (not in the phone app), and (desktop) theater mode for a larger video
    const [chatHidden, setChatHidden] = useState(false);
    const [theater, setTheater] = useState(false);
    const flatListRef = useRef<FlatList>(null);
    // The player and the queue (group chat on phones: the queue and mix under the player)
    const playerScrollRef = useRef<ScrollView>(null);
    const playerEdgeScroll = useEdgeScroll(playerScrollRef);
    const chatEnd = useStickToEnd(flatListRef);
    // While the DJ drags a queue row, the page must not scroll under the finger
    const [queueDragging, setQueueDragging] = useState(false);
    // Phones: the queue folds to its header, and stays as it was left
    const [queueFolded, setQueueFolded] = useState(false);
    useEffect(() => {
        AsyncStorage.getItem(QUEUE_FOLDED_KEY).then(v => setQueueFolded(v === '1')).catch(() => {});
    }, []);
    const toggleQueue = () => {
        setQueueFolded(!queueFolded);
        AsyncStorage.setItem(QUEUE_FOLDED_KEY, queueFolded ? '0' : '1').catch(() => {});
    };
    // Group chat: the song search above the message box, and (phones) the queue and mix under the player
    const [addOpen, setAddOpen] = useState(false);
    const [toolsOpen, setToolsOpen] = useState(false);
    const msgCounter = useRef(0);
    // Personal-lists rooms: my own list (the server sends it only to me)
    const [myList, setMyList] = useState<ListSong[]>([]);
    // Private room refused us: no code yet, or a wrong one
    const [joinDenied, setJoinDenied] = useState<'code_required' | 'bad_code' | null>(null);
    const [optionsOpen, setOptionsOpen] = useState(false);
    // The style's decorations as the owner has them while decorating (null = not decorating)
    const [decorDraft, setDecorDraft] = useState<string[] | null>(null);
    const [isGuest, setIsGuest] = useState(true);
    // The phone's own music and the room share the audio output
    useEffect(() => { stopOfflineMusic(); }, []);
    // Audio-only rooms: the current track's length, as its player reports it
    const [playerDuration, setPlayerDuration] = useState<{ videoId: string; duration: number } | null>(null);
    const onDuration = useCallback((videoId: string, duration: number) => setPlayerDuration(prev =>
        prev?.videoId === videoId && prev.duration === duration ? prev : { videoId, duration }), []);

    const settings = normalizeSettings(roomState.settings);
    const palette = paletteById(settings.theme.palette);
    const style = settings.theme.style;
    const den = style === 'den';
    const chatFirst = style === 'chat';
    const christmas = style === 'christmas';
    const world = isWorld(style) ? style : null;
    const decorStyle = isDecorated(style) ? style : null;
    const decorIds = decorStyle ? roomDecor(decorStyle, decorDraft || settings.theme.decor[decorStyle]).map(d => d.id) : [];
    const decorKey = decorIds.join();
    const decor = useMemo(() => {
        const items = decorStyle ? roomDecor(decorStyle, decorKey.split(',')) : [];
        return {
            shelf: items.filter(d => d.place === 'shelf'),
            view: items.find(d => d.place === 'view')?.id,
            movers: items.filter(d => d.place === 'mover'),
            hanging: items.find(d => d.place === 'hanging'),
            air: items.find(d => d.place === 'air')?.id,
        };
    }, [decorStyle, decorKey]);
    const somethingPlays = !!roomState.currentVideo && !roomState.currentVideo.paused;
    const fonts = useStyleFonts(style);
    const background = imageSource(settings.theme.backgroundUrl);
    const lists = settings.personalLists;
    const tracksOn = allowsTracks(settings);
    // DJ Mix (transitions, BPM / key) only exists in music and mixed rooms
    const mixOn = allowsMix(settings);
    // Phones: music rooms play server audio (no video), YouTube rooms the embed
    // (no server audio), rooms with both the embed's picture with server audio
    const nativePlayback = Platform.OS === 'web' ? null : nativePlaybackFor(settings.content);
    const coverOnly = settings.hideVideo || nativePlayback === 'server';
    // Audio-only rooms, and phones playing server audio: the transport bar drives playback
    const transportOnly = coverOnly || nativePlayback === 'hybrid';
    const seats = roomState.djSeats || [];
    const severalDjs = settings.djCount > 1;
    // Who may steal: anyone without a seat (or who isn't the DJ), during a song
    const holdsSeat = !!userId && (lists ? seats.includes(userId) : roomState.djId === userId);

    const isDJ = !!(userId && roomState.djId === userId);
    const isOwner = !!(userId && roomState.ownerId === userId);
    const djName = roomState.djId ? (roomState.usernames[roomState.djId] || 'Unknown') : null;

    // Browser tab title: room name + whatever's currently playing (web only)
    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const roomName = roomState.name || roomId;
        const nowPlaying = roomState.currentVideo?.title;
        document.title = nowPlaying ? `${nowPlaying} - ${roomName}` : roomName;
        return () => { document.title = 'MusicRooms'; };
    }, [roomState.name, roomId, roomState.currentVideo?.title]);

    const mixSettings = roomState.mixSettings || DEFAULT_MIX_SETTINGS;
    // Never leave the loading banner up forever (the server gives up after 60 s)
    useEffect(() => {
        if (!cinemaLoading) return;
        const id = setTimeout(() => setCinemaLoading(null), 90_000);
        return () => clearTimeout(id);
    }, [cinemaLoading]);

    const cinemaVideo = roomState.currentVideo?.kind === 'cinema' && roomState.currentVideo.cinema
        ? roomState.currentVideo as RoomVideoState & { cinema: CinemaInfo }
        : null;

    // --- Socket lifecycle ---
    useEffect(() => {
        let mounted = true;

        // Private rooms: the code from the invite link, or the one remembered from last time
        const joinRoom = async () => {
            const fromLink = typeof codeParam === 'string' ? codeParam : null;
            if (fromLink) await AsyncStorage.setItem(roomCodeKey(roomId), fromLink).catch(() => {});
            const code = fromLink || await AsyncStorage.getItem(roomCodeKey(roomId)).catch(() => null);
            // Left while the code was being read: joining now would leave a ghost listener
            if (mounted) socket.emit('join_room', { roomId, code: code || undefined });
        };

        const onConnect = () => {
            if (!mounted) return;
            setConnected(true);
            // A torrent load in flight died with the old connection (or server)
            setCinemaLoading(null);
            joinRoom();
        };
        const onDisconnect = () => mounted && setConnected(false);

        const onAuthSuccess = ({ userId: uid, isGuest: guest }: { userId: string; isGuest?: boolean }) => {
            if (!mounted) return;
            setUserId(uid);
            setIsGuest(!!guest);
        };

        const onRoomState = (state: RoomState) => {
            if (!mounted) return;
            setJoinDenied(null);
            setRoomState(prev => ({ ...prev, ...state }));
        };

        const onMyList = ({ roomId: rid, items }: { roomId: string; items: ListSong[] }) => {
            if (mounted && rid === roomId) setMyList(items);
        };

        const onJoinDenied = ({ roomId: rid, reason }: { roomId: string; reason: 'code_required' | 'bad_code' }) => {
            if (mounted && rid === roomId) setJoinDenied(reason);
        };

        const onMessage = (msg: ChatMessage) => {
            if (!mounted) return;
            msgCounter.current += 1;
            const message = { ...msg, id: msg.id || `local-${msgCounter.current}` };
            setMessages(prev => (prev.some(m => m.id === message.id) ? prev : [...prev.slice(-(MAX_MESSAGES - 1)), message]));
        };

        // Recent history on (re)join: stored messages, then anything newer already shown
        const onChatHistory = ({ roomId: rid, messages: history }: { roomId: string; messages: ChatMessage[] }) => {
            if (!mounted || rid !== roomId || !Array.isArray(history)) return;
            setMessages(prev => {
                const ids = new Set(history.map(m => m.id));
                const last = history.length ? history[history.length - 1].timestamp : 0;
                const newer = prev.filter(m => !ids.has(m.id) && m.timestamp > last);
                return [...history, ...newer].slice(-MAX_MESSAGES);
            });
        };

        const onMessageReactions = ({ messageId, reactions }: { messageId: string; reactions: Reactions }) => {
            if (mounted) setMessages(prev => applyReactions(prev, messageId, reactions));
        };

        const onDjRequest = (req: { requesterId: string; requesterName: string }) => {
            if (mounted) setDjRequest(req);
        };

        const onDjDenied = () => showAlert('Request Denied', 'The DJ denied your request.');

        const onErrorMessage = ({ message }: { message: string }) => showAlert('Error', message);

        const onCinemaLoading = (info: { title: string; poster: string | null } | null) => {
            if (mounted) setCinemaLoading(info);
        };

        const onRoomClosed = () => {
            showAlert('Room Closed', 'The owner has closed this room.');
            router.replace('/');
        };

        socket.on('connect', onConnect);
        socket.on('disconnect', onDisconnect);
        socket.on('auth_success', onAuthSuccess);
        socket.on('room_state', onRoomState);
        socket.on('message', onMessage);
        socket.on('chat_history', onChatHistory);
        socket.on('message_reactions', onMessageReactions);
        socket.on('dj_request', onDjRequest);
        socket.on('dj_denied', onDjDenied);
        socket.on('error_message', onErrorMessage);
        socket.on('room_closed', onRoomClosed);
        socket.on('cinema_loading', onCinemaLoading);
        socket.on('my_list', onMyList);
        socket.on('join_denied', onJoinDenied);

        // Bootstrap: restore identity + connect + join
        (async () => {
            const storedId = await AsyncStorage.getItem('userId');
            if (mounted && storedId) setUserId(storedId);
            const storedGuest = await AsyncStorage.getItem('isGuest');
            if (mounted && storedGuest !== null) setIsGuest(storedGuest === '1');

            if (socket.connected) {
                joinRoom();
            } else {
                await initializeSocket();
            }
        })();

        return () => {
            mounted = false;
            socket.emit('leave_room', { roomId });
            socket.off('connect', onConnect);
            socket.off('disconnect', onDisconnect);
            socket.off('auth_success', onAuthSuccess);
            socket.off('room_state', onRoomState);
            socket.off('message', onMessage);
            socket.off('chat_history', onChatHistory);
            socket.off('message_reactions', onMessageReactions);
            socket.off('dj_request', onDjRequest);
            socket.off('dj_denied', onDjDenied);
            socket.off('error_message', onErrorMessage);
            socket.off('room_closed', onRoomClosed);
            socket.off('cinema_loading', onCinemaLoading);
            socket.off('my_list', onMyList);
            socket.off('join_denied', onJoinDenied);
        };
    }, [roomId]);

    const submitInviteCode = async (code: string) => {
        await AsyncStorage.setItem(roomCodeKey(roomId), code).catch(() => {});
        setJoinDenied(null);
        socket.emit('join_room', { roomId, code });
    };

    // --- Actions ---
    // Any non-link text in the track input is treated as a YouTube Music search
    const handleSearch = async () => {
        const q = videoInput.trim();
        if (!q) return;
        setSearching(true);
        setSearchResults([]);
        try {
            const res = await serverFetch(`${API_URL}/api/search?q=${encodeURIComponent(q)}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Search failed');
            setSearchResults(data.results || []);
            if (!data.results?.length) showAlert('No results', `Nothing found for "${q}".`);
        } catch (e: any) {
            showAlert('Search failed', e?.message || 'Please try again.');
        } finally {
            setSearching(false);
        }
    };

    const clearSearch = () => {
        setSearchResults([]);
        setSearching(false);
    };

    // Personal-lists rooms: songs go to my own list
    const handleQueueResult = (result: SearchResult) => {
        socket.emit(lists ? 'list_add' : 'add_to_queue', { roomId, videoId: result.videoId });
    };

    const handlePlayResult = (result: SearchResult) => {
        socket.emit('play_video', { roomId, videoId: result.videoId });
        clearSearch();
        setVideoInput('');
    };

    const handlePlayNow = () => {
        const vId = extractVideoId(videoInput);
        if (vId) {
            socket.emit('play_video', { roomId, videoId: vId });
            return setVideoInput('');
        }
        // Pure playlist link: queue it all (server starts the first track if idle)
        const pId = extractPlaylistId(videoInput);
        if (pId) {
            socket.emit('add_playlist_to_queue', { roomId, playlistId: pId });
            return setVideoInput('');
        }
        handleSearch();
    };

    const handleAddToQueue = () => {
        const vId = extractVideoId(videoInput);
        if (vId) {
            socket.emit(lists ? 'list_add' : 'add_to_queue', { roomId, videoId: vId });
            return setVideoInput('');
        }
        const pId = extractPlaylistId(videoInput);
        if (pId) {
            socket.emit(lists ? 'list_add_playlist' : 'add_playlist_to_queue', { roomId, playlistId: pId });
            return setVideoInput('');
        }
        handleSearch();
    };

    const handleSkip = () => socket.emit('play_next', { roomId });

    const handleRemoveFromQueue = (index: number) => socket.emit('remove_from_queue', { roomId, index });
    const handleMoveInQueue = (uid: string, toIndex: number) => socket.emit('move_in_queue', { roomId, uid, toIndex });
    const handleClearQueue = () => {
        const clear = () => socket.emit('clear_queue', { roomId });
        if (Platform.OS === 'web') {
            if (window.confirm('Clear the queue? Every track up next will be removed.')) clear();
        } else {
            Alert.alert('Clear queue', 'Every track up next will be removed. Are you sure?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: clear },
            ]);
        }
    };

    // --- DJ mix ---
    const handleMixSettings = (patch: Partial<MixSettings>) =>
        socket.emit('update_mix_settings', { roomId, settings: { ...mixSettings, ...patch } });

    const setTransitions = (transitions: Record<string, TransitionSpec | null>) =>
        socket.emit('set_transitions', { roomId, transitions });

    // The track that plays before queue item `index` (the current one for index 0)
    const trackBefore = (index: number): (TrackMeta & { title: string; videoId?: string }) | null => {
        if (index > 0) return roomState.queue[index - 1];
        const cur = roomState.currentVideo;
        return cur ? { title: cur.title || cur.videoId, videoId: cur.videoId, bpm: cur.bpm, key: cur.key, analysis: cur.analysis } : null;
    };

    // A handoff into queue item `index` can be mixed only between two songs
    const isMixable = (index: number): boolean => {
        const item = roomState.queue[index];
        const before = index > 0 ? roomState.queue[index - 1] : roomState.currentVideo;
        return !!item && item.kind !== 'cinema' && before?.kind !== 'cinema';
    };

    // "Auto" for a whole queue: a suggested transition into every track
    const handleAutoMixQueue = () => {
        const transitions: Record<string, TransitionSpec> = {};
        roomState.queue.forEach((item, i) => {
            if (!isMixable(i)) return;
            transitions[item.uid] = autoTransition(trackBefore(i) || {}, item);
        });
        setTransitions(transitions);
        if (!mixSettings.mixEnabled) handleMixSettings({ mixEnabled: true });
    };

    const handleClearCustom = () => {
        const transitions: Record<string, null> = {};
        roomState.queue.forEach(item => { if (item.transition) transitions[item.uid] = null; });
        setTransitions(transitions);
    };

    const handleSaveMeta = (meta: { bpm: number | null; key: string | null }) => {
        if (editingMetaUid) socket.emit('set_track_meta', { roomId, uid: editingMetaUid, ...meta });
        setEditingMetaUid(null);
    };

    const customCount = roomState.queue.filter(item => item.transition).length;
    const editingTransitionIndex = roomState.queue.findIndex(item => item.uid === editingTransitionUid);
    const editingTransitionItem = editingTransitionIndex >= 0 ? roomState.queue[editingTransitionIndex] : null;
    const editingMetaTrack: (TrackMeta & { title: string }) | null = (() => {
        if (!editingMetaUid) return null;
        const cur = roomState.currentVideo;
        if (cur?.uid === editingMetaUid) return { title: cur.title || cur.videoId, bpm: cur.bpm, key: cur.key };
        return roomState.queue.find(item => item.uid === editingMetaUid) || null;
    })();

    const handleCinemaPlay = (req: CinemaPlayRequest) => {
        socket.emit('cinema_play', { roomId, ...req });
        setCinemaOpen(false);
    };

    const handleCinemaQueue = (req: CinemaPlayRequest) => socket.emit('cinema_queue', { roomId, ...req });

    const handleRequestDj = () => {
        socket.emit('request_dj', { roomId });
    };

    const handleApproveDj = () => {
        if (!djRequest) return;
        socket.emit('approve_dj', { roomId, targetUserId: djRequest.requesterId });
        setDjRequest(null);
    };

    const handleDenyDj = () => {
        if (!djRequest) return;
        socket.emit('deny_dj', { roomId, targetUserId: djRequest.requesterId });
        setDjRequest(null);
    };

    const handleSendMessage = (text: string) => {
        if (!text.trim()) return;
        chatEnd.stick();
        socket.emit('message', { roomId, text });
    };

    const handleSendGif = (gif: GifResult, query: string) => {
        const { slug, title, url, width, height, preview } = gif;
        chatEnd.stick();
        socket.emit('message', { roomId, gif: { slug, title, url, width, height, preview }, gifQuery: query });
    };

    const handleSendImage = (image: ChatImage) => {
        chatEnd.stick();
        socket.emit('message', { roomId, image });
    };

    const toggleDecorating = () => {
        setDecorDraft(draft => (draft ? null : decorIds));
        if (decorDraft) return;
        // What it changes is at the top: show it
        if (!pinnedPlayer) playerScrollRef.current?.scrollTo({ y: 0, animated: true });
    };

    const handleDecorate = (next: string[]) => {
        setDecorDraft(next);
        socket.emit('update_room_settings', { roomId, settings: { theme: { decor: { [style]: next } } } });
    };

    const handleSaveSettings = (name: string, next: RoomSettings) => {
        setDecorDraft(null);
        socket.emit('update_room_settings', { roomId, name, settings: next });
        setOptionsOpen(false);
    };

    // Opens this room with its code (the web client and the API share an origin in production)
    const inviteLink = (code: string) =>
        `${Platform.OS === 'web' ? window.location.origin : API_URL}/room/${encodeURIComponent(roomId)}?code=${code}`;

    const handleReact = useCallback((messageId: string, emoji: string) => {
        socket.emit('react', { roomId, messageId, emoji });
    }, [roomId]);

    const openReactionPicker = useCallback((message: ChatMessage) => setReactingTo(message), []);
    const openSenderPopup = useCallback((uid: string, username: string) => setPopupUser({ userId: uid, username }), []);

    const handleLeave = () => {
        router.replace('/');
    };

    const handleDeleteRoom = () => {
        if (Platform.OS === 'web') {
            if (window.confirm('Close this room? Everyone will be disconnected.')) {
                socket.emit('delete_room', { roomId });
            }
        } else {
            Alert.alert('Close Room', 'Everyone will be disconnected. Are you sure?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Close Room', style: 'destructive', onPress: () => socket.emit('delete_room', { roomId }) }
            ]);
        }
    };

    // --- Layout ---
    const isWeb = Platform.OS === 'web';
    const { width, height: windowHeight } = useWindowDimensions();
    // Phones keep the one-column layout when turned sideways (the video is full screen then)
    const isDesktop = isWeb ? width > 600 : Math.min(width, windowHeight) > PHONE_MAX_SHORT_SIDE;
    // Group chat on phones: the player stays on top, and one row opens everything else
    const pinnedPlayer = chatFirst && !isDesktop;
    const queueMinimized = queueFolded && !isDesktop && !pinnedPlayer;
    // Group chat gives the conversation the wide column, unless the video is made large
    const chatLarge = chatFirst && !chatHidden && !theater;
    const inputInChat = chatFirst && !chatHidden;
    const largeVideo = isDesktop && theater;
    // The chat list is a new one after these change: open it on the latest message
    useEffect(() => {
        if (!chatHidden) chatEnd.stick();
    }, [chatHidden, isDesktop, pinnedPlayer, chatEnd]);
    const Container = isWeb ? View : SafeAreaView;
    // Mobile: the chat input sits right above the keyboard
    const keyboardPadding = useKeyboardPadding();
    // Phones: turned sideways while a video shows, the player fills the screen
    const videoShown = !!cinemaVideo || (!!roomState.currentVideo && !coverOnly);
    const fullscreen = useRotateToFullscreen(videoShown);
    useEffect(() => {
        if (fullscreen) playerScrollRef.current?.scrollTo({ y: 0, animated: false });
    }, [fullscreen]);
    const hangingSpace = christmas ? 32 : decor.hanging ? Math.max(56, decor.hanging.height) - 12 : 0;
    // Phones: the heights of what shares the screen, as they are laid out
    const [heights, setHeights] = useState<Record<string, number>>({});
    const measured = (block: string) => (e: LayoutChangeEvent) => {
        const { height } = e.nativeEvent.layout;
        if (!fullscreen) setHeights(prev => (prev[block] === height ? prev : { ...prev, [block]: height }));
    };
    const phone = phoneRoom(heights.space ?? windowHeight - 170, {
        scene: heights.scene ?? 0,
        player: heights.player ?? width * 9 / 16,
        under: [heights.status ?? 0, heights.input ?? 0],
    });
    // A screen too small for the scene and the player opens on the player; the scene is a swipe away
    const firstLook = phone.sceneFits ? 0 : heights.scene ?? 0;
    useEffect(() => {
        if (!isDesktop && !pinnedPlayer && !fullscreen) playerScrollRef.current?.scrollTo({ y: firstLook, animated: false });
    }, [firstLook, isDesktop, pinnedPlayer, fullscreen]);

    const renderDjRequestBanner = () => djRequest && (
        <View className="bg-surface border border-primary/60 rounded-xl p-3 mb-3 flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 mr-2">
                <Ionicons name="headset" size={18} color="#E11D48" />
                <Text className="text-white ml-2 flex-shrink" numberOfLines={2}>
                    <Text className="font-bold">{djRequest.requesterName}</Text> wants the DJ seat
                </Text>
            </View>
            <View className="flex-row gap-2">
                <TouchableOpacity onPress={handleDenyDj} className="bg-gray-800 px-3 py-2 rounded-lg">
                    <Text className="text-gray-300 text-xs font-bold">Deny</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleApproveDj} className="bg-primary px-3 py-2 rounded-lg">
                    <Text className="text-white text-xs font-bold">Approve</Text>
                </TouchableOpacity>
            </View>
        </View>
    );

    // The handoff into a queued track ("✦ Auto ›"). The DJ taps it to open the editor.
    const renderTransitionRow = (item: QueueItem, index: number) => {
        if (!mixOn || !isMixable(index)) return null;
        const custom = mixSettings.mixEnabled && item.transition ? item.transition : null;
        const mixing = mixSettings.mode !== 'off' || !!custom;
        if (!isDJ && !mixing) return null;
        if (index === 0 && !roomState.currentVideo) return null;

        const label = custom
            ? PRESET_LABELS[custom.preset]
            : mixSettings.mode === 'off' ? 'Add transition' : describeMode(mixSettings);

        return (
            <HandoffPill
                label={label}
                custom={!!custom}
                auto={custom?.preset === 'auto' || (!custom && mixSettings.mode === 'automix')}
                onPress={isDJ && item.uid ? () => setEditingTransitionUid(item.uid) : undefined}
            />
        );
    };

    // In the den the queue is a page of the notebook
    const paperIcon = den ? { soft: INK_SOFT, button: INK } : { soft: '#9CA3AF', button: '#ccc' };

    const renderSkip = () => isDJ && (roomState.currentVideo || roomState.queue.length > 0) && (
        <TouchableOpacity onPress={handleSkip} className="flex-row items-center bg-gray-800 px-3 py-1 rounded-full">
            <Ionicons name="play-skip-forward" size={12} color={paperIcon.button} />
            <Text className="text-gray-300 text-xs ml-1 font-bold">
                {roomState.currentVideo ? 'Skip' : 'Play next'}
            </Text>
        </TouchableOpacity>
    );

    const renderQueue = () => (
        <PaperContext.Provider value={den}>
        <View className="bg-surface rounded-xl border border-gray-800 p-3 mb-3" style={den ? PAPER_STYLE : undefined}>
            <View className={`flex-row justify-between items-center ${queueMinimized ? '' : 'mb-2'}`}>
                {isDesktop ? (
                    <Text className="text-gray-300 font-bold">Up Next ({roomState.queue.length})</Text>
                ) : (
                    <TouchableOpacity
                        onPress={toggleQueue}
                        className="flex-1 flex-row items-center py-2 mr-2"
                        accessibilityRole="button"
                        accessibilityLabel={queueMinimized ? 'Show the queue' : 'Minimize the queue'}
                        accessibilityState={{ expanded: !queueMinimized }}
                    >
                        <Ionicons name={queueMinimized ? 'chevron-forward' : 'chevron-down'} size={18} color={paperIcon.soft} />
                        <View className="flex-1 ml-2">
                            <Text className="text-gray-300 font-bold">Up Next ({roomState.queue.length})</Text>
                            {queueMinimized && roomState.queue.length > 0 && (
                                <Text className="text-gray-400 text-xs" numberOfLines={1}>{roomState.queue[0].title}</Text>
                            )}
                        </View>
                    </TouchableOpacity>
                )}
                <View className="flex-row items-center gap-2">
                    {isDJ && !queueMinimized && roomState.queue.some(item => !item.rotation) && (
                        <TouchableOpacity onPress={handleClearQueue} className="flex-row items-center bg-gray-800 px-3 py-1 rounded-full">
                            <Ionicons name="trash-outline" size={12} color={paperIcon.button} />
                            <Text className="text-gray-300 text-xs ml-1 font-bold">Clear</Text>
                        </TouchableOpacity>
                    )}
                    {renderSkip()}
                </View>
            </View>
            {!queueMinimized && <>
            {cinemaVideo && (
                <CinemaRow
                    title={cinemaVideo.title || 'Film'}
                    subtitle="Now showing"
                    poster={cinemaVideo.cinema.poster}
                    quality={cinemaVideo.cinema.quality}
                />
            )}
            {roomState.currentVideo && !cinemaVideo && (
                <TrackRow
                    videoId={roomState.currentVideo.videoId}
                    title={roomState.currentVideo.title || roomState.currentVideo.videoId}
                    subtitle="Now playing"
                    meta={roomState.currentVideo}
                    nowPlaying
                    // Its only action is BPM & key
                    onMenu={isDJ && mixOn && roomState.currentVideo.uid ? () => setMenuUid(roomState.currentVideo!.uid!) : undefined}
                />
            )}
            {roomState.queue.length === 0 ? (
                <Text className="text-gray-600 text-xs italic mt-1">
                    {!tracksOn
                        ? 'Queue is empty: open Cinema to pick a film.'
                        : lists
                            ? holdsSeat
                                ? 'Nothing up next: add songs to your list below.'
                                : 'Nothing up next: waiting for a DJ to add songs.'
                            : 'Queue is empty — search or paste a link to add a track.'}
                </Text>
            ) : (
                <DraggableList
                    items={roomState.queue}
                    keyOf={(item, index) => item.uid || `${item.videoId}-${index}`}
                    // With personal lists the queue is films plus the song on deck: each DJ orders their own list
                    enabled={isDJ && !lists && roomState.queue.every(item => !!item.uid)}
                    onMove={(item, _from, to) => handleMoveInQueue(item.uid!, to)}
                    onDragActive={setQueueDragging}
                    scroller={playerEdgeScroll.scroller}
                    renderItem={(item, index, handle) => (
                        <View>
                            {renderTransitionRow(item, index)}
                            {item.kind === 'cinema' ? (
                                <CinemaRow
                                    title={item.title}
                                    subtitle={`#${index + 1} in queue`}
                                    poster={item.poster}
                                    quality={item.quality}
                                    onMenu={isDJ && item.uid ? () => setMenuUid(item.uid) : undefined}
                                    dragHandle={handle}
                                />
                            ) : (
                                <TrackRow
                                    videoId={item.videoId}
                                    title={item.title}
                                    subtitle={item.rotation
                                        ? `From ${item.djId === userId ? 'your' : `${roomState.usernames[item.djId || ''] || 'a DJ'}'s`} list`
                                        : `#${index + 1} in queue`}
                                    meta={item}
                                    onMenu={isDJ && item.uid ? () => setMenuUid(item.uid) : undefined}
                                    dragHandle={handle}
                                />
                            )}
                        </View>
                    )}
                />
            )}
            </>}
        </View>
        </PaperContext.Provider>
    );

    const renderSeatControls = () => {
        const song = roomState.currentVideo;
        const stealable = allowsSteal(settings) && !holdsSeat && !!song && song.kind !== 'cinema';
        return stealable ? (
            <StealButton roomId={roomId} userId={userId} songUid={song!.uid} steal={roomState.steal} cooldown={roomState.stealCooldown} />
        ) : null;
    };

    // Search by name or paste a link; the DJ can play instantly, everyone can queue
    const renderTrackInput = () => tracksOn && (
        <View className="mb-4">
            <View className="flex-row">
                <TextInput
                    className={`flex-1 min-w-0 bg-surface text-white p-3 rounded-l-xl border border-gray-700 border-r-0 ${isWeb ? 'outline-none' : ''}`}
                    placeholder="Search a song, or paste a YouTube link"
                    placeholderTextColor="#666"
                    value={videoInput}
                    onChangeText={setVideoInput}
                    onSubmitEditing={isDJ ? handlePlayNow : handleAddToQueue}
                    autoCapitalize="none"
                />
                {isDJ && (
                    <TouchableOpacity
                        className="bg-primary px-4 justify-center"
                        onPress={handlePlayNow}
                    >
                        <Text className="text-white font-bold">Play</Text>
                    </TouchableOpacity>
                )}
                <TouchableOpacity
                    className={`bg-gray-700 px-4 justify-center rounded-r-xl ${isDJ ? '' : 'bg-primary'}`}
                    onPress={handleAddToQueue}
                >
                    <Text className="text-white font-bold">{lists ? 'Add' : 'Queue'}</Text>
                </TouchableOpacity>
            </View>

            {/* Search results: tap + to queue (list stays open for adding several) */}
            {(searching || searchResults.length > 0) && (
                <View className="bg-surface border border-gray-700 rounded-xl mt-2 overflow-hidden">
                    <View className="flex-row justify-between items-center px-3 py-2 border-b border-gray-800">
                        <Text className="text-gray-400 text-xs font-bold">
                            {searching ? 'Searching…' : `Results (${searchResults.length})`}
                        </Text>
                        {!searching && (
                            <TouchableOpacity onPress={clearSearch} className="p-1">
                                <Ionicons name="close" size={16} color="#666" />
                            </TouchableOpacity>
                        )}
                    </View>
                    {searching ? (
                        <View className="py-4 items-center">
                            <ActivityIndicator color="#E11D48" />
                        </View>
                    ) : (
                        searchResults.map((result) => (
                            <View
                                key={result.videoId}
                                className="flex-row items-center px-3 py-2 border-b border-gray-800/50"
                            >
                                {result.thumbnail ? (
                                    <Image
                                        source={{ uri: result.thumbnail }}
                                        style={{ width: 40, height: 40, borderRadius: 6 }}
                                    />
                                ) : (
                                    <View className="w-10 h-10 rounded-md bg-gray-800 items-center justify-center">
                                        <Ionicons name="musical-note" size={16} color="#666" />
                                    </View>
                                )}
                                <View className="flex-1 ml-3 mr-2">
                                    <Text className="text-white text-sm" numberOfLines={1}>{result.title}</Text>
                                    <Text className="text-gray-500 text-xs" numberOfLines={1}>
                                        {result.artists}{result.duration ? `  ·  ${result.duration}` : ''}
                                    </Text>
                                </View>
                                {isDJ && (
                                    <TouchableOpacity
                                        onPress={() => handlePlayResult(result)}
                                        className="bg-primary w-8 h-8 rounded-full items-center justify-center mr-2"
                                    >
                                        <Ionicons name="play" size={14} color="white" />
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    onPress={() => handleQueueResult(result)}
                                    className="bg-gray-700 w-8 h-8 rounded-full items-center justify-center"
                                >
                                    <Ionicons name="add" size={16} color="white" />
                                </TouchableOpacity>
                            </View>
                        ))
                    )}
                </View>
            )}
        </View>
    );

    const renderStatus = () => (
            <View style={fullscreen ? HIDDEN : christmas && isDesktop ? LABEL_STYLE : world && isDesktop ? { ...LABEL_STYLE, backgroundColor: `${WORLDS[world].colors.dark}C7`, marginBottom: 8 } : undefined}>
            {(isDesktop || pinnedPlayer) && renderDjRequestBanner()}

            {/* Status row */}
            <View className="flex-row justify-between items-center mb-2 px-1">
                <View className="flex-row items-center flex-1">
                    <Ionicons name="headset" size={18} color={isDJ ? "#E11D48" : "#9CA3AF"} />
                    <Text className="text-gray-300 ml-2 font-medium" numberOfLines={1}>
                        {isDJ
                            ? <Text className="text-primary font-bold">{severalDjs ? 'Your turn as DJ' : 'You are the DJ'}</Text>
                            : <Text>{severalDjs ? 'DJ now' : 'DJ'}: <Text className="text-white font-bold">{djName || '—'}</Text></Text>}
                    </Text>
                </View>
                {isOwner && decorStyle && !isDesktop && (
                    <TouchableOpacity
                        onPress={toggleDecorating}
                        accessibilityLabel="Decorate the room"
                        className="flex-row items-center bg-gray-800 px-3 py-1 rounded-full border border-gray-600 mr-2"
                    >
                        <Ionicons name="brush-outline" size={12} color="white" />
                        <Text className="text-xs text-gray-200 ml-1 font-bold">Decorate</Text>
                    </TouchableOpacity>
                )}
                {roomState.cinemaAvailable && (
                    <TouchableOpacity
                        onPress={() => setCinemaOpen(true)}
                        className={`flex-row items-center bg-gray-800 px-3 py-1 rounded-full border border-gray-600 ${isDJ ? '' : 'mr-2'}`}
                    >
                        <Ionicons name="film-outline" size={12} color="#E11D48" />
                        <Text className="text-xs text-gray-200 ml-1 font-bold">Cinema</Text>
                    </TouchableOpacity>
                )}
                {!isDJ && !holdsSeat && connected && !severalDjs && (allowsRequest(settings) || !roomState.djId) && (
                    <TouchableOpacity
                        onPress={handleRequestDj}
                        className="bg-gray-800 px-3 py-1 rounded-full border border-gray-600"
                    >
                        <Text className="text-xs text-gray-300">Request DJ</Text>
                    </TouchableOpacity>
                )}
                {connected && renderSeatControls()}
            </View>

            {severalDjs && (
                <DjSeatsBar
                    roomId={roomId}
                    userId={userId}
                    seats={seats}
                    djCount={settings.djCount}
                    djId={roomState.djId}
                    usernames={roomState.usernames}
                    canRequest={allowsRequest(settings)}
                />
            )}

            {/* Now playing title (on phones the cover already shows it) */}
            {roomState.currentVideo && (isDesktop || cinemaVideo || !coverOnly) && (
                <View className="flex-row items-center mb-2 px-1">
                    <Text className="text-white font-bold flex-1" numberOfLines={1}>
                        <Ionicons name={cinemaVideo ? 'film' : 'musical-note'} size={14} color="#E11D48" />{' '}
                        {roomState.currentVideo.title || roomState.currentVideo.videoId}
                    </Text>
                    {!cinemaVideo && (
                        <MetaBadges
                            meta={roomState.currentVideo}
                            onPress={isDJ && mixOn && roomState.currentVideo.uid ? () => setEditingMetaUid(roomState.currentVideo!.uid!) : undefined}
                        />
                    )}
                </View>
            )}

            {cinemaLoading && (
                <View className="flex-row items-center bg-surface border border-gray-800 rounded-xl p-3 mb-3">
                    {cinemaLoading.poster ? (
                        <Image source={{ uri: cinemaLoading.poster }} style={{ width: 32, height: 48, borderRadius: 4 }} />
                    ) : (
                        <Ionicons name="film" size={24} color="#E11D48" />
                    )}
                    <View className="flex-1 ml-3">
                        <Text className="text-white text-sm font-bold" numberOfLines={1}>{cinemaLoading.title}</Text>
                        <Text className="text-gray-400 text-xs">Finding peers and fetching torrent metadata…</Text>
                    </View>
                    <ActivityIndicator color="#E11D48" />
                </View>
            )}
            </View>
    );

    /** What stands on the player's frame. */
    const renderScene = () => (
            <>
            {den && !fullscreen && <DenShelf view={decor.view} items={decor.shelf} playing={somethingPlays} />}
            {world && !fullscreen && (
                <WorldScene
                    world={world}
                    roomId={roomId}
                    view={decor.view}
                    standing={decor.shelf}
                    movers={decor.movers}
                    playing={somethingPlays}
                    garden={roomState.garden}
                />
            )}
            </>
    );

    const renderPlayer = () => (
            <View className={fullscreen ? '' : 'mb-3'} style={fullscreen ? undefined : den ? RADIO_STYLE : christmas ? HEARTH_STYLE : world ? frameStyle(world, isDesktop) : undefined}>
                {den && !fullscreen && <DenRadio />}
                {christmas && !fullscreen && <Garland />}
                {world && !fullscreen && <WorldFrame world={world} desktop={isDesktop} playing={somethingPlays} />}
                {cinemaVideo ? (
                    <PlayerBoundary>
                        <CinemaStage key={cinemaVideo.videoId} video={cinemaVideo} isDJ={isDJ} roomId={roomId} fullscreen={fullscreen} large={largeVideo} />
                    </PlayerBoundary>
                ) : roomState.currentVideo ? (
                    <PlayerBoundary>
                        <DeckStage
                            currentVideo={roomState.currentVideo}
                            transition={roomState.transition || null}
                            queue={mixableQueue(roomState.queue)}
                            mixSettings={mixSettings}
                            isDJ={isDJ}
                            roomId={roomId}
                            audioAvailable={roomState.audioAvailable}
                            hideVideo={coverOnly}
                            transportOnly={transportOnly}
                            nativePlayback={nativePlayback}
                            fullscreen={fullscreen}
                            onDuration={onDuration}
                            large={largeVideo}
                        />
                    </PlayerBoundary>
                ) : (
                    <View className="w-full aspect-video bg-surface rounded-2xl justify-center items-center border border-gray-800">
                        <Ionicons name={tracksOn ? 'musical-notes' : 'film-outline'} size={48} color="#333" />
                        <Text className="text-gray-500 mt-2 font-medium">{tracksOn ? 'No music playing' : 'No film showing'}</Text>
                        {!tracksOn ? (
                            <Text className="text-gray-600 text-xs mt-1">{isDJ ? 'Open Cinema to pick a film' : 'Waiting for the DJ…'}</Text>
                        ) : lists && holdsSeat ? (
                            <Text className="text-gray-600 text-xs mt-1">Add songs to your list to start</Text>
                        ) : isDJ ? (
                            <Text className="text-primary mt-1 text-sm">Paste a YouTube link below to start!</Text>
                        ) : (
                            <Text className="text-gray-600 text-xs mt-1">Waiting for the DJ…</Text>
                        )}
                    </View>
                )}
                {roomState.currentVideo && !cinemaVideo && !fullscreen && (
                    <View className={den || world ? 'bg-dark rounded-2xl mt-3 px-2 pb-2' : ''}>
                        <TransportBar
                            currentVideo={roomState.currentVideo}
                            isDJ={isDJ}
                            roomId={roomId}
                            hideVideo={transportOnly}
                            playerDuration={playerDuration}
                        />
                    </View>
                )}
            </View>
    );

    const renderTools = () => (
            <View style={fullscreen ? HIDDEN : undefined}>
            {/* Phones: adding a song comes first, right under the player */}
            {!isDesktop && !inputInChat && <View onLayout={measured('input')}>{renderTrackInput()}</View>}

            {!cinemaVideo && mixOn && <MixPanel
                settings={mixSettings}
                isDJ={isDJ}
                queueLength={roomState.queue.length}
                customCount={customCount}
                onChange={handleMixSettings}
                onAutoMixQueue={handleAutoMixQueue}
                onClearCustom={handleClearCustom}
            />}

            {renderQueue()}

            {lists && (
                <MyListPanel
                    roomId={roomId}
                    items={myList}
                    isSeated={holdsSeat}
                    canSave={!isGuest}
                    onDragActive={setQueueDragging}
                    scroller={playerEdgeScroll.scroller}
                    onError={(message) => showAlert('Lists', message)}
                />
            )}

            {isDesktop && !inputInChat && renderTrackInput()}
            </View>
    );

    const renderPlayerSection = () => (
        <View className="w-full">
            {renderStatus()}
            {renderScene()}
            {renderPlayer()}
            {renderTools()}
        </View>
    );

    // Group chat on phones: everything but the conversation, above it
    const renderPinnedPlayer = () => (
        <View className={fullscreen ? '' : 'px-1'}>
            {renderStatus()}
            {renderScene()}
            {renderPlayer()}
            <View style={fullscreen ? HIDDEN : undefined} className="bg-surface rounded-xl border border-gray-800 mb-3">
                <View className="flex-row items-center px-3">
                    <TouchableOpacity
                        onPress={() => setToolsOpen(open => !open)}
                        className="flex-1 flex-row items-center py-3 mr-2"
                        accessibilityRole="button"
                        accessibilityLabel={toolsOpen ? 'Hide the queue and mix' : 'Show the queue and mix'}
                        accessibilityState={{ expanded: toolsOpen }}
                    >
                        <Text className="text-white font-bold mr-2">Next</Text>
                        <Text className="text-gray-400 flex-1" numberOfLines={1}>
                            {roomState.queue.length === 0 ? 'Nothing yet'
                                : roomState.queue[0].title + (roomState.queue.length > 1 ? ` (+${roomState.queue.length - 1})` : '')}
                        </Text>
                        <Ionicons name={toolsOpen ? 'chevron-up' : 'chevron-down'} size={18} color="#9CA3AF" />
                    </TouchableOpacity>
                    {!toolsOpen && renderSkip()}
                </View>
                {toolsOpen && (
                    <ScrollView
                        ref={playerScrollRef}
                        {...playerEdgeScroll.listeners}
                        scrollEnabled={!queueDragging}
                        style={{ maxHeight: windowHeight * 0.38 }}
                        className="px-2"
                        keyboardShouldPersistTaps="handled"
                    >
                        {renderTools()}
                    </ScrollView>
                )}
            </View>
        </View>
    );

    const renderChatMessage = ({ item }: { item: ChatMessage }) => (
        <ChatMessageItem
            message={item}
            userId={userId}
            onReact={handleReact}
            onOpenPicker={openReactionPicker}
            onSenderPress={openSenderPopup}
        />
    );

    const composer = (
        <ChatComposer
            onSendText={handleSendMessage}
            onSendGif={handleSendGif}
            onSendImage={handleSendImage}
            onError={(message) => showAlert('Image', message)}
            pickerHeight={isDesktop ? undefined : phone.picker}
        />
    );

    const renderChatInput = () => (
        <PaperContext.Provider value={den}>
            {inputInChat && tracksOn && addOpen && (
                <ScrollView style={{ maxHeight: windowHeight * 0.4, flexGrow: 0 }} className="px-2 pt-2" keyboardShouldPersistTaps="handled">
                    {renderTrackInput()}
                </ScrollView>
            )}
            {inputInChat && tracksOn ? (
                <View className="flex-row items-end">
                    <TouchableOpacity
                        onPress={() => setAddOpen(open => !open)}
                        accessibilityLabel={addOpen ? 'Close the song search' : 'Add a song'}
                        className="bg-primary w-10 h-10 rounded-full items-center justify-center ml-2 mb-2"
                    >
                        <Ionicons name={addOpen ? 'close' : 'add'} size={22} color="white" />
                    </TouchableOpacity>
                    <View className="flex-1">{composer}</View>
                </View>
            ) : composer}
        </PaperContext.Provider>
    );

    return (
        // The room's palette and style: Tailwind's colours read these variables
        <RoomStyleProvider style={style} handwriting={fonts.handwriting} titleFont={fonts.title}>
        <View style={[
            { flex: 1, backgroundColor: den ? WALL : christmas && palette.id === 'default' ? WINE : world ? WORLDS[world].page : palette.dark },
            vars(den ? woodVars(palette) : christmas ? christmasVars(palette) : world ? worldVars(world, palette) : paletteVars(palette)),
        ]}>
        {den && <DenWall palette={palette} hasBackground={!!background} />}
        {christmas && !fullscreen && <ChristmasScene palette={palette} hasBackground={!!background} />}
        {world && !fullscreen && <WorldPage world={world} palette={palette} hasBackground={!!background} air={decor.air} />}
        {background && (
            <Image
                source={{ uri: background }}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: den || world ? 0.6 : 0.3 }}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
            />
        )}
        <Container className="flex-1" edges={fullscreen ? [] : undefined}>
            {fullscreen && <StatusBar hidden />}
            {fullscreen && <NavigationBar hidden />}
            {editingTransitionItem && (
                <TransitionEditor
                    key={editingTransitionItem.uid}
                    visible
                    from={trackBefore(editingTransitionIndex) || { title: 'Current track' }}
                    to={editingTransitionItem}
                    defaultLabel={describeMode(mixSettings)}
                    audioAvailable={!!roomState.audioAvailable}
                    onSave={(spec) => {
                        setTransitions({ [editingTransitionItem.uid]: spec });
                        if (!mixSettings.mixEnabled) handleMixSettings({ mixEnabled: true });
                        setEditingTransitionUid(null);
                    }}
                    onRemove={() => {
                        setTransitions({ [editingTransitionItem.uid]: null });
                        setEditingTransitionUid(null);
                    }}
                    onClose={() => setEditingTransitionUid(null)}
                />
            )}
            {menuUid && (() => {
                const index = roomState.queue.findIndex(item => item.uid === menuUid);
                const track = index >= 0 ? roomState.queue[index] : roomState.currentVideo;
                if (!track) return null;
                const last = roomState.queue.length - 1;
                const moveActions = index >= 0 ? [
                    ...(index > 0 ? [{ label: 'Move to top', icon: 'arrow-up-outline' as const, onPress: () => handleMoveInQueue(menuUid, 0) }] : []),
                    ...(index < last ? [{ label: 'Move to bottom', icon: 'arrow-down-outline' as const, onPress: () => handleMoveInQueue(menuUid, last) }] : []),
                ] : [];
                return (
                    <TrackMenu
                        title={track.title || track.videoId}
                        onClose={() => setMenuUid(null)}
                        actions={index >= 0 && roomState.queue[index].kind === 'cinema' ? [
                            ...moveActions,
                            { label: 'Remove from queue', icon: 'trash-outline' as const, destructive: true, onPress: () => handleRemoveFromQueue(index) }
                        ] : [
                            ...(mixOn ? [{ label: 'BPM & key', icon: 'speedometer-outline' as const, onPress: () => setEditingMetaUid(menuUid) }] : []),
                            ...(index >= 0 ? [
                                ...(mixOn ? [{ label: 'Edit transition into this track', icon: 'git-merge-outline' as const, onPress: () => setEditingTransitionUid(menuUid) }] : []),
                                ...moveActions,
                                { label: 'Remove from queue', icon: 'trash-outline' as const, destructive: true, onPress: () => handleRemoveFromQueue(index) }
                            ] : [])
                        ]}
                    />
                );
            })()}
            {editingMetaTrack && editingMetaUid && (
                <TrackMetaEditor
                    key={editingMetaUid}
                    visible
                    title={editingMetaTrack.title}
                    meta={editingMetaTrack}
                    onSave={handleSaveMeta}
                    onClose={() => setEditingMetaUid(null)}
                />
            )}
            <View className={fullscreen ? "flex-1" : "flex-1 p-4"} style={isWeb && isDesktop ? { height: '100vh', maxHeight: '100vh' } as any : { flex: 1 }}>

                {christmas && !fullscreen && <ChristmasLights />}
                {decorStyle && decor.hanging && !fullscreen && <Hanging style={decorStyle} item={decor.hanging} />}

                {/* Header */}
                {!fullscreen && <View className="flex-row justify-between items-center mb-4" style={{ marginTop: hangingSpace }}>
                    <View className={(den || christmas || world) && isDesktop ? 'mr-2 flex-shrink bg-dark/80 rounded-2xl px-4 py-2' : 'flex-1 mr-2'} style={christmas && !isDesktop ? LABEL_STYLE : undefined}>
                        <Text className={`text-white text-xl ${fonts.title ? '' : 'font-bold'}`} style={fonts.title ? { fontFamily: fonts.title, ...(fonts.titleSize ? { fontSize: fonts.titleSize } : null) } : undefined} numberOfLines={1}>
                            {settings.visibility === 'private' && <Ionicons name="lock-closed" size={16} color="#9CA3AF" />}
                            {settings.visibility === 'private' ? ' ' : ''}{roomState.name || roomId}
                        </Text>
                        <View className="flex-row items-center">
                            <View className={`w-2 h-2 rounded-full mr-2 ${connected ? 'bg-green-500' : 'bg-red-500'}`} />
                            <Text className="text-gray-400 text-xs shrink" numberOfLines={1}>
                                {connected ? `${roomState.users.length} listening` : 'Reconnecting…'}
                            </Text>
                            {settings.genre !== 'any' && settings.content !== 'movies' && (
                                <View className="bg-primary/20 rounded-full px-2 ml-2">
                                    <Text className="text-primary text-[10px] font-bold">{genreLabel(settings.genre)}</Text>
                                </View>
                            )}
                        </View>
                    </View>
                    <View className="flex-row gap-2">
                        {isDesktop && (
                            <TouchableOpacity
                                className={`px-3 py-2 rounded-full border ${theater ? 'bg-primary/20 border-primary' : 'bg-surface border-gray-700'}`}
                                onPress={() => setTheater(t => !t)}
                                accessibilityLabel={theater ? 'Exit theater mode' : 'Theater mode'}
                            >
                                <Ionicons name={theater ? 'contract-outline' : 'expand-outline'} size={14} color="white" />
                            </TouchableOpacity>
                        )}
                        {(isWeb || isDesktop) && (
                            <TouchableOpacity
                                className={`px-3 py-2 rounded-full border ${chatHidden ? 'bg-primary/20 border-primary' : 'bg-surface border-gray-700'}`}
                                onPress={() => setChatHidden(h => !h)}
                                accessibilityLabel={chatHidden ? 'Show chat' : 'Hide chat'}
                            >
                                <Ionicons name={chatHidden ? 'chatbubbles-outline' : 'chatbubbles'} size={14} color="white" />
                            </TouchableOpacity>
                        )}
                        {isOwner && decorStyle && isDesktop && (
                            <TouchableOpacity
                                className={`px-3 py-2 rounded-full border ${decorDraft ? 'bg-primary/20 border-primary' : 'bg-surface border-gray-700'}`}
                                onPress={toggleDecorating}
                                accessibilityLabel="Decorate the room"
                            >
                                <Ionicons name="brush-outline" size={14} color="white" />
                            </TouchableOpacity>
                        )}
                        {isOwner && (
                            <TouchableOpacity
                                className="bg-surface px-3 py-2 rounded-full border border-gray-700"
                                onPress={() => setOptionsOpen(true)}
                                accessibilityLabel="Room options"
                            >
                                <Ionicons name="settings-outline" size={14} color="white" />
                            </TouchableOpacity>
                        )}
                        {isOwner && (
                            <TouchableOpacity
                                className="bg-rose-600 px-4 py-2 rounded-full border border-rose-400"
                                accessibilityLabel="Close Room"
                                onPress={handleDeleteRoom}
                            >
                                <Text className="text-white font-bold text-xs">{isDesktop ? 'Close Room' : 'Close'}</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            className="bg-surface px-4 py-2 rounded-full border border-gray-700"
                            onPress={handleLeave}
                        >
                            <Text className="text-white font-bold text-xs">Leave</Text>
                        </TouchableOpacity>
                    </View>
                </View>}

                <View style={{ flex: 1, paddingBottom: fullscreen ? 0 : keyboardPadding, paddingLeft: christmas && !background && !theater && !fullscreen ? treeSpace(width, windowHeight) : 0 }}>
                    {!fullscreen && <ConnectionBanner />}
                    {isDesktop ? (
                        <View className={`flex-1 ${chatFirst ? 'flex-row-reverse' : 'flex-row'} gap-4 h-full`}>
                            {/* Scrollable player column: queue + track input must stay reachable
                                even when the video pushes them past the viewport */}
                            <ScrollView
                                ref={playerScrollRef}
                                {...playerEdgeScroll.listeners}
                                className={chatLarge ? 'flex-1' : 'flex-[2]'}
                                style={chatLarge ? { minWidth: 320 } : undefined}
                                scrollEnabled={!queueDragging}
                                showsVerticalScrollIndicator={false}
                                contentContainerStyle={{ maxWidth: theater ? undefined : 880, width: '100%', paddingBottom: 16 }}
                            >
                                {renderPlayerSection()}
                            </ScrollView>
                            {!chatHidden && <View className={`${chatLarge ? 'flex-[2]' : 'flex-1'} h-full`}>
                                <View className="flex-1 bg-surface rounded-2xl border border-gray-800 overflow-hidden shadow-lg h-full" style={den ? PAPER_STYLE : christmas ? CHAT_STYLE : world ? worldChat(world) : undefined}>
                                    <FlatList
                                        ref={flatListRef}
                                        data={messages}
                                        keyExtractor={item => item.id}
                                        {...chatEnd.listeners}
                                        className="flex-1 p-2"
                                        renderItem={renderChatMessage}
                                    />
                                    {renderChatInput()}
                                </View>
                            </View>}
                        </View>
                    ) : (
                        <View className="flex-1" onLayout={measured('space')}>
                            {pinnedPlayer && renderPinnedPlayer()}
                            <View className={fullscreen ? "flex-1 bg-black overflow-hidden" : den ? "flex-1 rounded-2xl overflow-hidden" : "flex-1 bg-surface rounded-2xl border border-gray-800 overflow-hidden"} style={pinnedPlayer && fullscreen ? HIDDEN : christmas && !fullscreen ? CHAT_STYLE : world && !fullscreen ? worldChat(world) : undefined}>
                                {!pinnedPlayer && (
                                    // The player stays at the top while the queue scrolls under it
                                    <ScrollView
                                        ref={playerScrollRef}
                                        {...playerEdgeScroll.listeners}
                                        style={fullscreen || chatHidden ? { flex: 1 } : { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: Math.min(phone.top, heights.player ?? phone.top) }}
                                        className={fullscreen || den ? '' : 'px-2'}
                                        stickyHeaderIndices={[1]}
                                        scrollEnabled={!queueDragging && !fullscreen}
                                        keyboardShouldPersistTaps="handled"
                                    >
                                        <View style={fullscreen ? HIDDEN : undefined} onLayout={measured('scene')}>
                                            {renderDjRequestBanner()}
                                            {renderScene()}
                                        </View>
                                        <View
                                            onLayout={measured('player')}
                                            className={fullscreen || world ? '' : den ? 'overflow-hidden' : 'pt-2'}
                                            // What scrolls under the player must not show around it
                                            style={fullscreen ? undefined : { backgroundColor: den ? WALL : christmas ? '#380910' : world ? WORLDS[world].colors.surface : palette.surface }}
                                        >
                                            {den && !fullscreen && <DenWall palette={palette} hasBackground={!!background} />}
                                            {renderPlayer()}
                                        </View>
                                        <View>
                                            <View onLayout={measured('status')}>{renderStatus()}</View>
                                            {renderTools()}
                                        </View>
                                    </ScrollView>
                                )}
                                {/* Hidden, not unmounted: a half-typed message survives turning the phone */}
                                {!chatHidden && (
                                    <View
                                        className={pinnedPlayer ? 'flex-1' : 'shrink rounded-t-2xl border-t border-gray-700 overflow-hidden'}
                                        style={fullscreen ? HIDDEN : den ? PAPER_STYLE : undefined}
                                    >
                                        <FlatList
                                            ref={flatListRef}
                                            data={messages}
                                            keyExtractor={item => item.id}
                                            {...chatEnd.listeners}
                                            contentContainerStyle={{ padding: 8 }}
                                            style={pinnedPlayer ? { flex: 1 } : { height: phone.list, flexGrow: 0, flexShrink: 1 }}
                                            renderItem={renderChatMessage}
                                        />
                                        {renderChatInput()}
                                    </View>
                                )}
                            </View>
                        </View>
                    )}
                </View>
            </View>
            {cinemaOpen && (
                <CinemaBrowser
                    visible
                    isDJ={isDJ}
                    onClose={() => setCinemaOpen(false)}
                    onPlay={handleCinemaPlay}
                    onQueue={handleCinemaQueue}
                />
            )}
            <UserPopup target={popupUser} onClose={() => setPopupUser(null)} />
            <ReactionPicker
                visible={!!reactingTo}
                mine={reactionPills(messages.find(m => m.id === reactingTo?.id)?.reactions, userId).filter(p => p.mine).map(p => p.emoji)}
                onPick={(emoji) => reactingTo && handleReact(reactingTo.id, emoji)}
                onClose={() => setReactingTo(null)}
            />
            {decorDraft && isOwner && decorStyle && !fullscreen && (
                <DecorPanel style={decorStyle} value={decorIds} onChange={handleDecorate} onClose={() => setDecorDraft(null)} />
            )}
            {optionsOpen && isOwner && (
                <RoomOptionsModal
                    visible
                    title="Room options"
                    submitLabel="Save"
                    initialName={roomState.name || roomId}
                    initialSettings={settings}
                    invite={roomState.inviteCode ? {
                        code: roomState.inviteCode,
                        link: inviteLink(roomState.inviteCode),
                        onRegenerate: () => socket.emit('regenerate_invite_code', { roomId }),
                    } : null}
                    onSubmit={handleSaveSettings}
                    onClose={() => setOptionsOpen(false)}
                />
            )}
            {joinDenied && (
                <JoinCodePrompt
                    visible
                    wrongCode={joinDenied === 'bad_code'}
                    onSubmit={submitInviteCode}
                    onLeave={handleLeave}
                />
            )}
        </Container>
        {christmas && !fullscreen && <Snowfall />}
        {den && decor.air && !fullscreen && <DenAir id={decor.air} />}
        {world && decor.air && !fullscreen && <WorldAir world={world} id={decor.air} />}
        </View>
        </RoomStyleProvider>
    );
}
