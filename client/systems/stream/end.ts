/** How far the room's playhead may be from the stream's end when the player reports it (s). */
export const END_SLACK_S = 5;

/**
 * A native player's "played to end" is a real track end only when the room's
 * playhead is at the end of the stream too. Otherwise it is a stray event
 * (a stream that stopped early, or the previous song's player still loaded),
 * and reporting it would skip the song the room just started.
 */
export const isTrackEnd = (roomPosition: number, duration: number): boolean =>
    duration > 0 && roomPosition >= duration - END_SLACK_S;
