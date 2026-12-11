/**
 * Direct YouTube streams for the mobile app: asks YouTube's player API for a
 * video's streams, as the visionOS app does (the client yt-dlp uses by
 * default: its URLs need no signature deciphering and no PO token), and
 * picks one the native player can play. The response carries no ads.
 *
 * Pure request / response logic; fetching and caching are in resolve.ts.
 */

export const STREAM_USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const CLIENT = {
    clientName: 'VISIONOS',
    clientVersion: '1.02',
    deviceMake: 'Apple',
    deviceModel: 'RealityDevice17,1',
    userAgent: STREAM_USER_AGENT,
    osName: 'visionOS',
    osVersion: '26.5.23O471',
    hl: 'en',
};
const CLIENT_ID = '101';

export const PLAYER_ENDPOINT = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

/** Body and headers of the player API request for `videoId`. */
export const playerRequest = (videoId: string) => ({
    method: 'POST' as const,
    headers: {
        'Content-Type': 'application/json',
        'User-Agent': STREAM_USER_AGENT,
        'X-YouTube-Client-Name': CLIENT_ID,
        'X-YouTube-Client-Version': CLIENT.clientVersion,
        Origin: 'https://www.youtube.com',
    },
    body: JSON.stringify({ videoId, contentCheckOk: true, racyCheckOk: true, context: { client: CLIENT } }),
});

export interface Stream {
    uri: string;
    /** HLS: adaptive video + audio. Progressive: one file (a muxed mp4, or audio only). */
    contentType: 'hls' | 'progressive';
    /** When YouTube stops serving these URLs (ms since epoch). */
    expiresAt: number;
}

export class StreamUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'StreamUnavailableError';
    }
}

interface Format {
    itag?: number;
    url?: string;
}

/** Start using a stream URL only if it stays valid at least this long (ms). */
const EXPIRY_MARGIN_MS = 10 * 60_000;
/** YouTube's usual lifetime when the response doesn't say (s). */
const DEFAULT_EXPIRES_S = 6 * 3600;

const AUDIO_M4A = 140; // AAC 128 kbps
const MUXED_360P = 18; // H.264 + AAC

/**
 * The stream to play from a player API response: audio only (m4a) when the
 * video is hidden, otherwise the HLS manifest, falling back to the muxed 360p
 * file and then to audio only. Throws StreamUnavailableError otherwise.
 */
export const pickStream = (response: any, audioOnly: boolean, now: number = Date.now()): Stream => {
    const status = response?.playabilityStatus?.status;
    if (status !== 'OK') {
        throw new StreamUnavailableError(response?.playabilityStatus?.reason || `Not playable (${status ?? 'no status'})`);
    }
    const data = response.streamingData ?? {};
    const expiresIn = Number(data.expiresInSeconds) > 0 ? Number(data.expiresInSeconds) : DEFAULT_EXPIRES_S;
    const expiresAt = now + expiresIn * 1000 - EXPIRY_MARGIN_MS;

    const byItag = (list: Format[] | undefined, itag: number) => list?.find(f => f.itag === itag && !!f.url)?.url;
    const audio = byItag(data.adaptiveFormats, AUDIO_M4A);
    const muxed = byItag(data.formats, MUXED_360P);
    const hls: string | undefined = data.hlsManifestUrl;

    if (audioOnly && audio) return { uri: audio, contentType: 'progressive', expiresAt };
    if (hls) return { uri: hls, contentType: 'hls', expiresAt };
    if (muxed) return { uri: muxed, contentType: 'progressive', expiresAt };
    if (audio) return { uri: audio, contentType: 'progressive', expiresAt };
    throw new StreamUnavailableError('No playable stream');
};
