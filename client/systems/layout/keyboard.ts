/**
 * Bottom padding that lifts a screen's content above the on-screen keyboard,
 * for a screen that already pads the bottom safe area. Android reports the
 * keyboard's height above the navigation bar; iOS includes the home-indicator
 * area, which the safe-area padding already covers.
 */
export const keyboardPadding = (os: string, keyboardHeight: number, safeBottom: number): number =>
    Math.max(0, os === 'ios' ? keyboardHeight - safeBottom : keyboardHeight);
