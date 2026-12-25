import React from 'react';
import { ActivityIndicator, Alert, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { downloadsSupported, downloadTrack, useDownloads } from '../services/downloads';
import { FRAMED } from './VolumeControl';
import type { RoomVideoState } from '../systems/sync/SyncManager';

/** Native: save the playing song on this phone for offline listening (see the Downloads screen). */
export default function DownloadButton({ video, framed }: { video: RoomVideoState; framed?: boolean }) {
    const { tracks, saving } = useDownloads();
    if (!downloadsSupported || video.kind === 'cinema') return null;

    const saved = tracks.some(t => t.videoId === video.videoId);
    if (saving.includes(video.videoId)) {
        return <ActivityIndicator size="small" color={framed ? FRAMED.fill : '#E11D48'} style={{ width: 32 }} />;
    }

    const save = () => {
        downloadTrack(video.videoId, video.title || video.videoId)
            .catch((e: unknown) => Alert.alert('Download failed', e instanceof Error ? e.message : 'Could not save this song'));
    };

    return (
        <TouchableOpacity
            onPress={saved ? undefined : save}
            disabled={saved}
            accessibilityLabel={saved ? 'Saved for offline listening' : 'Save for offline listening'}
            className="p-2"
        >
            <Ionicons name={saved ? 'checkmark-circle' : 'download-outline'} size={16} color={framed ? FRAMED.fill : saved ? '#E11D48' : '#ccc'} />
        </TouchableOpacity>
    );
}
