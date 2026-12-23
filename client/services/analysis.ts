import { useEffect, useState } from 'react';
import { API_URL } from './api';
import { FullAnalysis } from '../systems/mix/types';
import { serverFetch } from './serverFetch';

export type AnalysisState =
    | { status: 'ready'; analysis: FullAnalysis }
    | { status: 'pending' }
    | { status: 'unavailable'; reason: string };

// Analyses never change, so finished ones are cached for the session
const cache = new Map<string, FullAnalysis>();

const POLL_MS = 4000;
const MAX_POLLS = 60; // ~4 minutes

export const fetchAnalysis = async (videoId: string): Promise<AnalysisState> => {
    const hit = cache.get(videoId);
    if (hit) return { status: 'ready', analysis: hit };

    try {
        const res = await serverFetch(`${API_URL}/api/analysis/${encodeURIComponent(videoId)}`);
        if (res.status === 202) return { status: 'pending' };
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { status: 'unavailable', reason: data.error || 'Analysis unavailable' };
        cache.set(videoId, data);
        return { status: 'ready', analysis: data };
    } catch (e) {
        return { status: 'unavailable', reason: 'Could not reach the server' };
    }
};

/** Full analysis (with waveform) of a video; polls while the server is still analysing it. */
export const useTrackAnalysis = (videoId: string | null | undefined): AnalysisState => {
    const [state, setState] = useState<AnalysisState>({ status: 'pending' });

    useEffect(() => {
        if (!videoId) return;
        let cancelled = false;
        let polls = 0;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const load = async () => {
            const next = await fetchAnalysis(videoId);
            if (cancelled) return;
            if (next.status === 'pending' && ++polls >= MAX_POLLS) {
                setState({ status: 'unavailable', reason: 'Analysis is taking too long' });
                return;
            }
            setState(next);
            if (next.status === 'pending') timer = setTimeout(load, POLL_MS);
        };
        load();

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
        };
    }, [videoId]);

    return videoId ? state : { status: 'unavailable', reason: 'No track' };
};
