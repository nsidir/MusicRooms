import type { ConnectionState } from '../../services/connection';

/**
 * Whether the app knows enough at launch to pick its home screen: the rooms
 * (online) or the phone's music library (offline).
 */
export const launchSettled = (c: ConnectionState): boolean =>
    c.networkChecked && (!c.internet || c.server !== null);

/** The launch screen gives up waiting after this long; a server that never answers shouldn't hold the app. */
export const LAUNCH_MAX_MS = 5000;
