/**
 * Native: no audio engine yet — rooms keep playing through the YouTube players.
 *
 * To enable it, return a context from `react-native-audio-api` here (it mirrors
 * the Web Audio API: createGain, createBiquadFilter, createDelay,
 * createBufferSource, decodeAudioData…); the engine only relies on that subset
 * (see CtxLike in graph.ts).
 */

export type EngineAudioContext = AudioContext;

export const audioContextSupported = (): boolean => false;

export const getAudioContext = (): EngineAudioContext | null => null;

export const resumeAudioContext = async (): Promise<boolean> => false;

export const onAudioContextStateChange = (_listener: () => void): (() => void) => () => { };
