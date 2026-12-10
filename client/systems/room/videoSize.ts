/** How much of the window the room's video frame may take. */
export type VideoSizeMode = 'normal' | 'large' | 'fullscreen';

const MIN_HEIGHT = 220;

/** Share of the window height the video may fill: normal keeps the queue below on screen. */
const HEIGHT_SHARE: Record<VideoSizeMode, number> = { normal: 0.5, large: 0.8, fullscreen: 1 };

/**
 * Height (px) of a 16:9 video frame in a container `containerWidth` wide:
 * as wide as the container allows, but no taller than the mode's share of
 * the window. 0 = not measured yet.
 */
export const videoHeight = (containerWidth: number, windowHeight: number, mode: VideoSizeMode): number => {
    const fit = containerWidth > 0 ? containerWidth * 9 / 16 : MIN_HEIGHT;
    const cap = windowHeight * HEIGHT_SHARE[mode];
    return Math.min(fit, mode === 'fullscreen' ? cap : Math.max(MIN_HEIGHT, cap));
};
