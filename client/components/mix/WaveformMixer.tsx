import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FullAnalysis } from '../../systems/mix/types';
import { beatTimes, snapToGrid } from '../../systems/mix/resolve';
import { ACCENT, Chip } from './ui';

interface Cues {
    outroTrim: number;
    introSkip: number;
}

interface Props extends Cues {
    from: FullAnalysis;
    to: FullAnalysis;
    /** Blend length in seconds (already resolved from bars). */
    length: number;
    onChange: (cues: Cues) => void;
}

const LANE_HEIGHT = 56;
const COL_STEP = 3;               // px per waveform column (2px bar + 1px gap)
const STRIP_SPAN = 90;            // seconds of each track shown around the mix
const ZOOMS = [4, 8, 16, 32];     // px per second

const fmt = (t: number) => {
    const s = Math.max(0, t);
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

// Bass-heavy columns lean warm, bright/hi-hat-heavy columns lean cool
const columnColor = (low: number, high: number) =>
    `rgb(${Math.round(80 + 175 * low)}, ${Math.round(110 + 110 * high)}, ${Math.round(235 - 140 * low)})`;

interface StripProps {
    analysis: FullAnalysis;
    start: number;
    end: number;
    pxPerSec: number;
}

/** A waveform + beat grid for [start, end] of a track, drawn once and slid with a transform. */
const WaveStrip = memo(function WaveStrip({ analysis, start, end, pxPerSec }: StripProps) {
    const { pps, peaks, low, high } = analysis.waveform;
    const columns = Math.max(1, Math.floor(((end - start) * pxPerSec) / COL_STEP));
    const secPerCol = COL_STEP / pxPerSec;

    const bars = useMemo(() => Array.from({ length: columns }, (_, i) => {
        const a = Math.floor((start + i * secPerCol) * pps);
        const b = Math.max(a + 1, Math.floor((start + (i + 1) * secPerCol) * pps));
        let peak = 0, lo = 0, hi = 0, n = 0;
        for (let p = a; p < b && p < peaks.length; p++) {
            peak = Math.max(peak, peaks[p]);
            lo += low[p]; hi += high[p]; n++;
        }
        return { peak: peak / 100, color: columnColor(n ? lo / n / 100 : 0, n ? hi / n / 100 : 0) };
    }), [columns, start, secPerCol, pps, peaks, low, high]);

    const beats = useMemo(() => beatTimes({ analysis }, start, end), [analysis, start, end]);

    return (
        <View style={{ width: columns * COL_STEP, height: LANE_HEIGHT }}>
            {beats.map(({ t, downbeat }) => (
                <View
                    key={t}
                    style={{
                        position: 'absolute', top: 0, bottom: 0, width: 1,
                        left: (t - start) * pxPerSec,
                        backgroundColor: downbeat ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)'
                    }}
                />
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', height: LANE_HEIGHT }}>
                {bars.map((bar, i) => (
                    <View
                        key={i}
                        style={{
                            width: COL_STEP - 1, marginRight: 1,
                            height: Math.max(1, bar.peak * (LANE_HEIGHT - 4)),
                            backgroundColor: bar.color, borderRadius: 1
                        }}
                    />
                ))}
            </View>
        </View>
    );
});

/**
 * Two waveforms lined up on the blend, like the decks in DJ software.
 * Drag the top lane to move where the current track mixes out, the bottom
 * lane to move where the next track comes in. Snaps to beats when on.
 */
export default function WaveformMixer({ from, to, length, outroTrim, introSkip, onChange }: Props) {
    const [width, setWidth] = useState(0);
    const [zoom, setZoom] = useState(8);
    const hasGrid = !!(from.bpm && from.beatOffset != null) || !!(to.bpm && to.beatOffset != null);
    const [snap, setSnap] = useState(hasGrid);
    const [live, setLive] = useState<Cues | null>(null);

    const cues = live ?? { outroTrim, introSkip };
    const pxPerSec = zoom;

    // Strip ranges: the outgoing track's ending and the incoming track's opening
    const outStart = Math.max(0, from.audioEnd - STRIP_SPAN);
    const outEnd = from.duration;
    const inStart = 0;
    const inEnd = Math.min(to.duration, to.audioStart + STRIP_SPAN);

    // Timeline positions (seconds within each track)
    const mixEnd = from.audioEnd - cues.outroTrim;
    const mixStart = mixEnd - length;
    const inPoint = to.audioStart + cues.introSkip;

    const regionWidth = length * pxPerSec;
    const regionLeft = (width - regionWidth) / 2;
    const outTx = regionLeft - (mixStart - outStart) * pxPerSec;
    const inTx = regionLeft - (inPoint - inStart) * pxPerSec;

    // Gesture handlers read the latest values through a ref
    const latest = useRef({ cues, from, to, length, pxPerSec, snap, outStart, inEnd, onChange });
    useEffect(() => {
        latest.current = { cues, from, to, length, pxPerSec, snap, outStart, inEnd, onChange };
    });
    const dragBase = useRef<Cues>(cues);

    const cuesForDrag = (lane: 'out' | 'in', dx: number): Cues => {
        const L = latest.current;
        const base = dragBase.current;
        if (lane === 'out') {
            // Sliding the waveform left brings later audio under the blend
            let end = (L.from.audioEnd - base.outroTrim) - dx / L.pxPerSec;
            if (L.snap) end = snapToGrid({ analysis: L.from }, end - L.length) + L.length;
            end = Math.min(L.from.duration, Math.max(L.outStart + L.length, end));
            return { ...base, outroTrim: Math.round((L.from.audioEnd - end) * 100) / 100 };
        }
        let point = (L.to.audioStart + base.introSkip) - dx / L.pxPerSec;
        if (L.snap) point = snapToGrid({ analysis: L.to }, point);
        point = Math.min(L.inEnd - L.length, Math.max(0, L.to.audioStart - 30, point));
        return { ...base, introSkip: Math.round((point - L.to.audioStart) * 100) / 100 };
    };

    const makeResponder = (lane: 'out' | 'in') => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
            dragBase.current = latest.current.cues;
        },
        onPanResponderMove: (_e, g) => setLive(cuesForDrag(lane, g.dx)),
        onPanResponderRelease: (_e, g) => {
            const next = cuesForDrag(lane, g.dx);
            setLive(null);
            latest.current.onChange(next);
        },
        onPanResponderTerminate: () => setLive(null)
    });
    // Created once. The refs are only read inside the gesture callbacks, never
    // during render, which the lint rule can't see through PanResponder.create.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const outResponder = useMemo(() => makeResponder('out'), []);
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const inResponder = useMemo(() => makeResponder('in'), []);

    const lane = (
        label: string,
        analysis: FullAnalysis,
        stripStart: number,
        stripEnd: number,
        tx: number,
        handlers: any,
        dim: { left: number; width: number }
    ) => (
        <View
            {...handlers}
            style={{ height: LANE_HEIGHT, overflow: 'hidden', backgroundColor: '#0B0B0B', borderRadius: 6, marginBottom: 6 }}
        >
            <View style={{ position: 'absolute', top: 0, left: tx }}>
                <WaveStrip analysis={analysis} start={stripStart} end={stripEnd} pxPerSec={pxPerSec} />
            </View>
            {/* Not heard: after the outgoing track mixes out / before the next comes in */}
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: dim.left, width: Math.max(0, dim.width), backgroundColor: 'rgba(0,0,0,0.6)' }} />
            <Text style={{ position: 'absolute', top: 2, left: 6, color: '#9CA3AF', fontSize: 9, fontWeight: 'bold' }}>{label}</Text>
        </View>
    );

    return (
        <View>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
                {width > 0 && (
                    <>
                        {lane('NOW', from, outStart, outEnd, outTx, outResponder.panHandlers, { left: regionLeft + regionWidth, width: width })}
                        {lane('NEXT', to, inStart, inEnd, inTx, inResponder.panHandlers, { left: 0, width: regionLeft })}
                        {/* The blend window, fixed in the middle */}
                        <View
                            pointerEvents="none"
                            style={{
                                position: 'absolute', top: 0, bottom: 6,
                                left: regionLeft, width: Math.max(2, regionWidth),
                                backgroundColor: 'rgba(225,29,72,0.15)',
                                borderLeftWidth: 2, borderRightWidth: regionWidth > 2 ? 2 : 0, borderColor: ACCENT
                            }}
                        />
                    </>
                )}
            </View>

            <View className="flex-row justify-between mt-1">
                <Text className="text-gray-400 text-[11px]">
                    Out {fmt(mixStart)} → {fmt(mixEnd)}
                    <Text className="text-gray-600"> / {fmt(from.duration)}</Text>
                </Text>
                <Text className="text-gray-400 text-[11px]">In from {fmt(inPoint)}</Text>
            </View>

            <View className="flex-row flex-wrap items-center mt-2">
                <Chip small label={snap ? 'Snap to beat: on' : 'Snap to beat: off'} active={snap} disabled={!hasGrid} onPress={() => setSnap(s => !s)} />
                {ZOOMS.map(z => (
                    <Chip key={z} small label={`${z}px/s`} active={zoom === z} onPress={() => setZoom(z)} />
                ))}
                <TouchableOpacity
                    onPress={() => onChange({ outroTrim: 0, introSkip: 0 })}
                    className="flex-row items-center mb-2"
                >
                    <Ionicons name="refresh" size={12} color="#9CA3AF" />
                    <Text className="text-gray-400 text-[11px] ml-1">Reset to music bounds</Text>
                </TouchableOpacity>
            </View>
            <Text className="text-gray-600 text-[11px]">
                Drag NOW to choose where the current track mixes out, NEXT to choose where the next one comes in.
                Bright lines are bars, faint lines beats.
            </Text>
        </View>
    );
}
