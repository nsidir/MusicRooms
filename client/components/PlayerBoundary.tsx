import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

interface Props {
    children: React.ReactNode;
}

interface State {
    error: Error | null;
    /** Bumped on each recovery so the players remount from scratch. */
    generation: number;
}

const RECOVER_MS = 1200;

/**
 * Contains player crashes. Third-party players (YouTube IFrame API, WebView)
 * can throw from inside React effects; without a boundary that unmounts the
 * whole app (a blank white page until reload). Here the stage shows a short
 * notice and remounts its players, which re-sync to the room on ready, while
 * the rest of the room (queue, chat) stays put.
 */
export default class PlayerBoundary extends React.Component<Props, State> {
    state: State = { error: null, generation: 0 };
    private timer: ReturnType<typeof setTimeout> | null = null;

    static getDerivedStateFromError(error: Error): Partial<State> {
        return { error };
    }

    componentDidCatch(error: Error) {
        console.error('[Player] crashed, remounting:', error);
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = null;
            this.setState(s => ({ error: null, generation: s.generation + 1 }));
        }, RECOVER_MS);
    }

    componentWillUnmount() {
        if (this.timer) clearTimeout(this.timer);
    }

    render() {
        if (this.state.error) {
            return (
                <View className="w-full aspect-video bg-black rounded-xl items-center justify-center border border-gray-800">
                    <ActivityIndicator color="#E11D48" />
                    <Text className="text-gray-400 text-xs mt-2">Player hiccup — reconnecting…</Text>
                </View>
            );
        }
        return <React.Fragment key={this.state.generation}>{this.props.children}</React.Fragment>;
    }
}
