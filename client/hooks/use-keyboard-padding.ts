import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../systems/layout/keyboard';

/**
 * Bottom padding that keeps a screen's content (its text input included)
 * above the on-screen keyboard; 0 on web and while the keyboard is hidden.
 */
export function useKeyboardPadding(): number {
    const [height, setHeight] = useState(0);
    const { bottom } = useSafeAreaInsets();

    useEffect(() => {
        if (Platform.OS === 'web') return;
        // iOS announces the keyboard before it animates in; Android only once it is up
        const ios = Platform.OS === 'ios';
        const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', e => setHeight(e.endCoordinates.height));
        const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
        return () => {
            show.remove();
            hide.remove();
        };
    }, []);

    return keyboardPadding(Platform.OS, height, bottom);
}
