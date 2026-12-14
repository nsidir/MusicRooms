/** An abort signal that fires after `ms` (React Native has no AbortSignal.timeout). */
export const timeoutSignal = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
};
