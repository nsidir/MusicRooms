import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Platform, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Automation, DEFAULT_EFFECT_START, entryPoint, exitPoint, Lane, Point } from '../../systems/mix/automation';
import { FullAnalysis } from '../../systems/mix/types';
import { beatPeriod, beatTimes, MAX_CUE_SECONDS, snapToGrid } from '../../systems/mix/resolve';
import { effectLane, eqDb, highpassHz, lowpassHz } from '../../systems/audio/params';
import { Polyline } from './Curve';
import { PAGE_COLORS } from './ui';

export type AutomationPage = 'volume' | 'eq' | 'filter' | 'effect';
export type EqBand = 'low' | 'mid' | 'high';
/** What dragging on the lanes does: slide the tracks, or draw the page's curve. */
export type StageMode = 'move' | 'draw';

interface Cues {
    outroTrim: number;
    introSkip: number;
}

interface Props extends Cues {
    /** Full analyses (with waveforms); null while unavailable — the stage then shows curves only. */
    from: FullAnalysis | null;
    to: FullAnalysis | null;
    /** Blend length, seconds. */
    length: number;
    /**
     * Outgoing playback rate during the blend (beat-matching ramp). Its waveform
     * is drawn time-compressed by this so both beat grids line up as heard.
     */
    outRate: number;
    automation: Automation;
    page: AutomationPage;
    /** The EQ band shown bold and drawn. */
    band: EqBand;
    mode: StageMode;
    onModeChange: (mode: StageMode) => void;
    snap: boolean;
    onCuesChange: (cues: Cues) => void;
    onAutomationChange: (automation: Automation) => void;
    /** Preview transport. */
    preview: 'off' | 'loading' | 'playing';
    /** Preview playhead in seconds relative to the blend start (negative = preroll), or null. */
    previewTime: number | null;
    onPreviewToggle: () => void;
    previewAvailable: boolean;
}

const LANE_HEIGHT = 112;
const LANE_GAP = 48;           // room for the controls between the lanes
const PAD = 8;                 // curve inset from the lane's top/bottom
const COL_STEP = 3;
const CHUNK_COLS = 80;
const CHUNK_PX = CHUNK_COLS * COL_STEP;
const MIN_BEAT_PX = 6;         // closer beat lines than this are left out (bar lines stay)
const POINT_HIT = 28;          // px radius for grabbing a curve point
const TAP_PX = 4;              // a finger moving less than this is a tap
const MAX_POINTS = 32;         // as many as the server keeps
const NO_WAVE_SECONDS = 24;    // timeline width used when there are no waveforms
const ZOOMS = [2, 4, 8, 16, 32, 64, 128]; // px per second
const EQ_BANDS: EqBand[] = ['low', 'mid', 'high'];

// Bass-heavy columns lean warm, bright columns cool (like the reference design)
const columnColor = (low: number, high: number) =>
    low > 0.45 ? `rgb(${Math.round(30 + 40 * low)}, ${Math.round(60 + 60 * low)}, ${Math.round(190 + 60 * low)})`
        : high > 0.25 ? `rgb(${Math.round(200 + 50 * high)}, ${Math.round(190 + 50 * high)}, ${Math.round(170 + 60 * high)})`
            : `rgb(${Math.round(190 + 40 * (1 - low))}, ${Math.round(120 + 30 * (1 - low))}, 50)`;

/** Waveform + beat grid of the `index`-th CHUNK_PX of a track, drawn once and slid with its lane. */
const WaveChunk = memo(function WaveChunk({ analysis, index, pxPerSec }: {
    analysis: FullAnalysis; index: number; pxPerSec: number;
}) {
    const { pps, peaks, low, high } = analysis.waveform;
    const start = (index * CHUNK_PX) / pxPerSec;
    const secPerCol = COL_STEP / pxPerSec;

    const bars = useMemo(() => Array.from({ length: CHUNK_COLS }, (_, i) => {
        const a = Math.floor((start + i * secPerCol) * pps);
        const b = Math.max(a + 1, Math.floor((start + (i + 1) * secPerCol) * pps));
        let peak = 0, lo = 0, hi = 0, n = 0;
        for (let p = a; p < b && p < peaks.length; p++) {
            peak = Math.max(peak, peaks[p]);
            lo += low[p]; hi += high[p]; n++;
        }
        return { peak: peak / 100, color: columnColor(n ? lo / n / 100 : 0, n ? hi / n / 100 : 0) };
    }), [start, secPerCol, pps, peaks, low, high]);

    const beats = useMemo(() => {
        const track = { analysis };
        const everyBeat = (beatPeriod(track) ?? 0) * pxPerSec >= MIN_BEAT_PX;
        return beatTimes(track, start, start + CHUNK_PX / pxPerSec - 1e-6).filter(b => everyBeat || b.downbeat);
    }, [analysis, start, pxPerSec]);

    return (
        <View style={{ position: 'absolute', left: index * CHUNK_PX, width: CHUNK_PX, height: LANE_HEIGHT }}>
            {beats.map(({ t, downbeat }) => (
                <View
                    key={t}
                    style={{
                        position: 'absolute', top: 0, bottom: 0, width: 1, left: (t - start) * pxPerSec,
                        backgroundColor: downbeat ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.09)'
                    }}
                />
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', height: LANE_HEIGHT }}>
                {bars.map((bar, i) => (
                    <View
                        key={i}
                        style={{
                            width: COL_STEP - 1, marginRight: 1, height: Math.max(1, bar.peak * (LANE_HEIGHT - 2 * PAD)),
                            backgroundColor: bar.color, borderRadius: 1
                        }}
                    />
                ))}
            </View>
        </View>
    );
});

/** The chunks of a track in view when its start is `left` px into the lane. */
const visibleChunks = (left: number, width: number, duration: number, pxPerSec: number): number[] => {
    const first = Math.max(0, Math.floor(-left / CHUNK_PX));
    const last = Math.min(Math.ceil((duration * pxPerSec) / CHUNK_PX), Math.ceil((width - left) / CHUNK_PX)) - 1;
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
};

/** The lanes each page draws/edits: [outgoing curve, incoming curve]. */
const pageLanes = (a: Automation, page: AutomationPage, band: EqBand): Lane | null => {
    switch (page) {
        case 'volume': return a.volume.lane;
        case 'eq': return a.eq[band];
        case 'filter': return a.filter.lane;
        default: return null;
    }
};

const withPageLanes = (a: Automation, page: AutomationPage, band: EqBand, lane: Lane): Automation => {
    switch (page) {
        case 'volume': return { ...a, volume: { shape: 'custom', lane } };
        case 'eq': return { ...a, eq: { ...a.eq, shape: 'custom', [band]: lane } };
        case 'filter': {
            // Drawing without filters chosen: a classic low-pass in / high-pass out
            const none = !a.filter.outType && !a.filter.inType;
            return {
                ...a,
                filter: {
                    shape: 'custom', lane,
                    outType: none ? 'highpass' : a.filter.outType,
                    inType: none ? 'lowpass' : a.filter.inType
                }
            };
        }
        default: return a;
    }
};

const hertz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`);

/** A curve value in the page's own unit, e.g. "70%", "−6 dB", "1.2 kHz". */
const describeValue = (a: Automation, page: AutomationPage, deck: 'out' | 'in', y: number): string => {
    if (page === 'eq') return y <= 0 ? 'killed' : `${Math.round(eqDb(y))} dB`.replace('-', '−');
    if (page === 'filter') {
        const type = deck === 'out' ? a.filter.outType ?? 'highpass' : a.filter.inType ?? 'lowpass';
        return y >= 1 ? 'open' : hertz(type === 'highpass' ? highpassHz(y) : lowpassHz(y));
    }
    return `${Math.round(y * 100)}%`;
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Two waveforms lined up on the blend (outgoing on top, incoming below), like
 * the decks in DJ software, with the transition window boxed in the middle.
 *
 * - Move: drag a waveform sideways to choose where the current track mixes out
 *   and the next one comes in (snaps to beats when on).
 * - Draw: the active page's curve is drawn over the lanes; drag its points, tap
 *   empty space to add one, tap a middle point to remove it. The outgoing curve
 *   starts and the incoming one ends at the track's normal sound.
 */
export default function MixStage(props: Props) {
    const { from, to, length, outroTrim, introSkip, automation, page, band } = props;
    const mode: StageMode = page === 'effect' ? 'move' : props.mode;
    const [width, setWidth] = useState(0);
    const [liveCues, setLiveCues] = useState<Cues | null>(null);
    const [liveLane, setLiveLane] = useState<Lane | null>(null);
    const [readout, setReadout] = useState<string | null>(null);
    // null = whatever shows the whole blend
    const [zoom, setZoom] = useState<number | null>(null);

    const cues = liveCues ?? { outroTrim, introSkip };
    const hasWaves = !!(from && to);
    const fitting = ZOOMS.filter(z => z >= 4 && z <= 32 && length * z <= width * 0.65).pop() ?? 4;
    // Without waveforms, fit the blend (+ margins) to the width
    const pxPerSec = hasWaves ? zoom ?? fitting : width > 0 ? width / Math.max(NO_WAVE_SECONDS, length * 1.6) : fitting;
    const zoomBy = (step: number) => setZoom(ZOOMS[clamp(ZOOMS.indexOf(pxPerSec) + step, 0, ZOOMS.length - 1)]);

    const outRate = props.outRate;
    const outPxPerSec = pxPerSec / outRate;
    const mixStart = from ? from.audioEnd - cues.outroTrim - length * outRate : 0;
    const inPoint = to ? to.audioStart + cues.introSkip : 0;

    const regionWidth = Math.max(2, length * pxPerSec);
    const regionLeft = (width - regionWidth) / 2;
    const outLeft = regionLeft - mixStart * outPxPerSec;
    const inLeft = regionLeft - inPoint * pxPerSec;

    const lane = liveLane ?? pageLanes(automation, page, band);

    // --- geometry helpers for curves ---
    const laneTop = (deck: 'out' | 'in') => (deck === 'out' ? 0 : LANE_HEIGHT + LANE_GAP);
    const toPx = (deck: 'out' | 'in', [x, y]: Point) => ({
        x: regionLeft + x * regionWidth,
        y: laneTop(deck) + PAD + (1 - y) * (LANE_HEIGHT - 2 * PAD)
    });

    // Latest values for gesture handlers (created once)
    const latest = useRef({ props, mode, cues, pxPerSec, regionLeft, regionWidth, lane, mixStart, inPoint });
    useEffect(() => {
        latest.current = { props, mode, cues, pxPerSec, regionLeft, regionWidth, lane, mixStart, inPoint };
    });

    // --- cue dragging (slide a waveform) ---
    const cueBase = useRef<Cues>(cues);
    const cuesForDrag = (deck: 'out' | 'in', dx: number): Cues => {
        const L = latest.current;
        const { from: f, to: t, length: len, outRate: rate, automation: a } = L.props;
        const base = cueBase.current;
        if (!f || !t) return base;
        if (deck === 'out') {
            // The outgoing track covers len × rate of its audio during the blend
            const span = len * rate;
            let end = (f.audioEnd - base.outroTrim) - (dx * rate) / L.pxPerSec;
            if (L.props.snap) end = snapToGrid({ analysis: f }, end - span) + span;
            end = clamp(end, Math.min(f.duration, 1 + span), f.duration);
            return { ...base, outroTrim: clamp(f.audioEnd - end, -MAX_CUE_SECONDS, MAX_CUE_SECONDS) };
        }
        // Snaps where the track comes in, which may be some way into the blend
        const entry = entryPoint(a.volume.lane.in) * len;
        let point = (t.audioStart + base.introSkip) - dx / L.pxPerSec;
        if (L.props.snap) point = snapToGrid({ analysis: t }, point + entry) - entry;
        point = clamp(point, -len, Math.min(MAX_CUE_SECONDS, t.duration - 1 - entry));
        return { ...base, introSkip: point - t.audioStart };
    };

    // --- point editing ---
    const editRef = useRef<{ deck: 'out' | 'in'; index: number; x: number; y: number; moved: boolean; added: boolean } | null>(null);
    const locked = (deck: 'out' | 'in', index: number, count: number) => (deck === 'out' ? index === 0 : index === count - 1);

    /** A lane position → curve point; on the beat of that deck's track when snapping. */
    const toPoint = (deck: 'out' | 'in', px: number, py: number): Point => {
        const L = latest.current;
        const { from: f, to: t, length: len, outRate: rate } = L.props;
        let x = (px - L.regionLeft) / L.regionWidth;
        const analysis = deck === 'out' ? f : t;
        if (L.props.snap && analysis && len > 0) {
            const [origin, span] = deck === 'out' ? [L.mixStart, len * rate] : [L.inPoint, len];
            x = (snapToGrid({ analysis }, origin + x * span) - origin) / span;
        }
        const y = 1 - (py - PAD) / (LANE_HEIGHT - 2 * PAD);
        return [clamp(x, 0, 1), clamp(y, 0, 1)];
    };

    const showReadout = (deck: 'out' | 'in', [x, y]: Point) => {
        const { automation: a, page: p, length: len } = latest.current.props;
        setReadout(`${describeValue(a, p, deck, y)} at ${(x * len).toFixed(2)}s`);
    };

    const grabPoint = (deck: 'out' | 'in', x: number, y: number) => {
        const L = latest.current;
        const current = L.lane;
        if (!current) return;
        const pts = current[deck].map(p => [...p] as Point);
        let best = -1, bestDist = Infinity;
        pts.forEach((p, i) => {
            if (locked(deck, i, pts.length)) return;
            const d = Math.hypot(L.regionLeft + p[0] * L.regionWidth - x, PAD + (1 - p[1]) * (LANE_HEIGHT - 2 * PAD) - y);
            if (d < bestDist) { best = i; bestDist = d; }
        });
        if (bestDist <= POINT_HIT) {
            editRef.current = { deck, index: best, x, y, moved: false, added: false };
            showReadout(deck, pts[best]);
            return;
        }
        // Add a point on empty space, between its neighbours
        const p = toPoint(deck, x, y);
        const next = pts.findIndex(q => q[0] > p[0]);
        if (pts.length >= MAX_POINTS || next === 0 || p[0] <= 0 || p[0] >= 1) return;
        const index = next < 0 ? pts.length - 1 : next;
        pts.splice(index, 0, p);
        editRef.current = { deck, index, x, y, moved: false, added: true };
        setLiveLane({ ...current, [deck]: pts });
        showReadout(deck, p);
    };

    const dragPoint = (dx: number, dy: number) => {
        const edit = editRef.current;
        const current = latest.current.lane;
        if (!edit || !current || (!edit.moved && Math.hypot(dx, dy) < TAP_PX)) return;
        const pts = current[edit.deck].map(p => [...p] as Point);
        const last = pts.length - 1;
        const p = toPoint(edit.deck, edit.x + dx, edit.y + dy);
        // Ends stay at x = 0 / 1; middle points stay between their neighbours
        const x = edit.index === 0 ? 0 : edit.index === last ? 1
            : clamp(p[0], pts[edit.index - 1][0] + 0.002, pts[edit.index + 1][0] - 0.002);
        pts[edit.index] = [Math.round(x * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
        edit.moved = true;
        setLiveLane({ ...current, [edit.deck]: pts });
        showReadout(edit.deck, pts[edit.index]);
    };

    const dropPoint = () => {
        const edit = editRef.current;
        const { lane: current, props: p } = latest.current;
        editRef.current = null;
        setLiveLane(null);
        setReadout(null);
        if (!edit || !current) return;
        const pts = current[edit.deck].map(q => [...q] as Point);
        // A tap on an existing middle point removes it
        const tapped = !edit.moved && !edit.added;
        if (tapped && (edit.index === 0 || edit.index === pts.length - 1)) return;
        if (tapped) pts.splice(edit.index, 1);
        p.onAutomationChange(withPageLanes(p.automation, p.page, p.band, { ...current, [edit.deck]: pts }));
    };

    const makeResponder = (deck: 'out' | 'in') => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_e, g) => latest.current.mode === 'draw' || Math.abs(g.dx) > Math.abs(g.dy),
        // The page takes over a vertical swipe across the waveforms
        onPanResponderTerminationRequest: (_e, g) => latest.current.mode === 'move' && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: (e) => {
            if (latest.current.mode === 'draw') grabPoint(deck, e.nativeEvent.locationX, e.nativeEvent.locationY);
            else cueBase.current = latest.current.cues;
        },
        onPanResponderMove: (_e, g) => {
            if (latest.current.mode === 'draw') dragPoint(g.dx, g.dy);
            else if (Math.abs(g.dx) >= TAP_PX) setLiveCues(cuesForDrag(deck, g.dx));
        },
        onPanResponderRelease: (_e, g) => {
            if (latest.current.mode === 'draw') return dropPoint();
            setLiveCues(null);
            if (Math.abs(g.dx) >= TAP_PX) latest.current.props.onCuesChange(cuesForDrag(deck, g.dx));
        },
        onPanResponderTerminate: () => {
            setLiveCues(null);
            setLiveLane(null);
            setReadout(null);
            editRef.current = null;
        }
    });
    // Created once; they read everything through `latest` at event time.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const outResponder = useMemo(() => makeResponder('out'), []);
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const inResponder = useMemo(() => makeResponder('in'), []);

    // How far the effect on the outgoing track has built up
    const { effect } = automation;
    const effectCurve: Lane | null = effect.shape === 'none' ? null
        : { out: effectLane(effect.start ?? DEFAULT_EFFECT_START, exitPoint(automation.volume.lane.out)), in: [] };

    // --- curves to draw: active one bold, the others faint ---
    const curves: { key: string; color: string; lane: Lane; active: boolean }[] = [
        ...(page === 'volume' ? [] : [{ key: 'volume', color: PAGE_COLORS.volume, lane: automation.volume.lane, active: false }]),
        ...(page === 'eq' ? EQ_BANDS.filter(b => b !== band).map(b => ({ key: b, color: PAGE_COLORS.eq, lane: automation.eq[b], active: false }))
            : automation.eq.shape === 'none' ? [] : [{ key: 'eq', color: PAGE_COLORS.eq, lane: automation.eq.low, active: false }]),
        ...(page === 'filter' || !(automation.filter.outType || automation.filter.inType) ? []
            : [{ key: 'filter', color: PAGE_COLORS.filter, lane: automation.filter.lane, active: false }]),
        ...(effectCurve ? [{ key: 'effect', color: PAGE_COLORS.effect, lane: effectCurve, active: page === 'effect' }] : []),
        ...(lane ? [{ key: 'active', color: PAGE_COLORS[page], lane, active: true }] : [])
    ];
    const drawing = mode === 'draw';

    const playheadX = props.previewTime == null ? null : regionLeft + props.previewTime * pxPerSec;

    const laneView = (deck: 'out' | 'in', handlers: any) => {
        const analysis = deck === 'out' ? from : to;
        const left = deck === 'out' ? outLeft : inLeft;
        const scale = deck === 'out' ? outPxPerSec : pxPerSec;
        return (
            <View
                {...handlers}
                accessibilityLabel={deck === 'out' ? 'Track mixing out' : 'Track mixing in'}
                style={[
                    { position: 'absolute', left: 0, right: 0, top: laneTop(deck), height: LANE_HEIGHT, overflow: 'hidden' },
                    Platform.OS === 'web' ? ({ touchAction: drawing ? 'none' : 'pan-y', cursor: drawing ? 'crosshair' : 'ew-resize', userSelect: 'none' } as any) : null
                ]}
            >
                {analysis && (
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, transform: [{ translateX: left }] }}>
                        {visibleChunks(left, width, analysis.duration, scale).map(i => (
                            <WaveChunk key={i} analysis={analysis} index={i} pxPerSec={scale} />
                        ))}
                    </View>
                )}
                {/* Not heard: after the outgoing track mixes out / before the next comes in */}
                <View pointerEvents="none" style={{
                    position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(18,18,18,0.65)',
                    ...(deck === 'out' ? { left: regionLeft + regionWidth, right: 0 } : { left: 0, width: Math.max(0, regionLeft) })
                }} />
            </View>
        );
    };

    const zoomButton = (step: number, icon: 'remove' | 'add', label: string) => {
        const disabled = !hasWaves || (step < 0 ? pxPerSec <= ZOOMS[0] : pxPerSec >= ZOOMS[ZOOMS.length - 1]);
        return (
            <TouchableOpacity
                onPress={() => zoomBy(step)}
                disabled={disabled}
                accessibilityLabel={label}
                className="bg-[#3A3A3A] items-center justify-center"
                style={{ width: 34, height: 32, borderRadius: 8, marginRight: 4, opacity: disabled ? 0.35 : 1 }}
            >
                <Ionicons name={icon} size={16} color="white" />
            </TouchableOpacity>
        );
    };

    const modeButton = (value: StageMode, label: string) => (
        <TouchableOpacity
            onPress={() => props.onModeChange(value)}
            disabled={value === 'draw' && page === 'effect'}
            accessibilityState={{ selected: mode === value }}
            className={`items-center justify-center ${mode === value ? 'bg-white' : ''}`}
            style={{ paddingHorizontal: 10, height: 28, borderRadius: 7, opacity: value === 'draw' && page === 'effect' ? 0.35 : 1 }}
        >
            <Text className={`text-xs font-bold ${mode === value ? 'text-black' : 'text-gray-300'}`}>{label}</Text>
        </TouchableOpacity>
    );

    return (
        <View>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: LANE_HEIGHT * 2 + LANE_GAP, overflow: 'hidden' }}>
                {width > 0 && (
                    <>
                        {/* Transition window */}
                        <View pointerEvents="none" style={{
                            position: 'absolute', top: 0, bottom: 0, left: regionLeft - 2, width: regionWidth + 4,
                            backgroundColor: '#2A2A2A', borderRadius: 10
                        }} />
                        {laneView('out', outResponder.panHandlers)}
                        {laneView('in', inResponder.panHandlers)}

                        {/* Automation curves */}
                        {curves.map(({ key, color, lane: l, active }) => (['out', 'in'] as const).map(deck => (
                            <Polyline
                                key={key + deck}
                                points={l[deck].map(p => toPx(deck, p))}
                                color={color}
                                opacity={active ? 1 : 0.3}
                                handles={active && drawing}
                                lockedHandle={deck === 'out' ? 0 : l.in.length - 1}
                            />
                        )))}

                        {/* Preview playhead */}
                        {playheadX != null && (
                            <View pointerEvents="none" style={{
                                position: 'absolute', top: 0, bottom: 0, left: playheadX - 1.5, width: 3, backgroundColor: '#1ED760'
                            }} />
                        )}

                        {/* Controls between the lanes: zoom, preview, what dragging does */}
                        <View pointerEvents="box-none" style={{
                            position: 'absolute', top: LANE_HEIGHT, height: LANE_GAP, left: 0, right: 0,
                            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <View className="flex-row" style={{ flex: 1 }}>
                                {zoomButton(-1, 'remove', 'Zoom out')}
                                {zoomButton(1, 'add', 'Zoom in')}
                            </View>
                            <TouchableOpacity
                                onPress={props.onPreviewToggle}
                                disabled={!props.previewAvailable}
                                accessibilityLabel={props.preview === 'off' ? 'Preview transition' : 'Stop preview'}
                                className="bg-[#3A3A3A] items-center justify-center"
                                style={{ width: 64, height: 36, borderRadius: 10, opacity: props.previewAvailable ? 1 : 0.35 }}
                            >
                                {props.preview === 'loading'
                                    ? <ActivityIndicator size="small" color="white" />
                                    : <Ionicons name={props.preview === 'playing' ? 'stop' : 'play'} size={18} color="white" />}
                            </TouchableOpacity>
                            <View style={{ flex: 1, alignItems: 'flex-end' }}>
                                <View className="flex-row bg-[#3A3A3A]" style={{ borderRadius: 9, padding: 2 }}>
                                    {modeButton('move', 'Move')}
                                    {modeButton('draw', 'Draw')}
                                </View>
                            </View>
                        </View>

                        {!hasWaves && (
                            <Text pointerEvents="none" style={{ position: 'absolute', top: LANE_HEIGHT / 2 - 8, width: '100%', textAlign: 'center', color: '#6B7280', fontSize: 11 }}>
                                Waveforms appear once both tracks are analysed
                            </Text>
                        )}
                    </>
                )}
            </View>
            {drawing && (
                <Text style={{ textAlign: 'center', color: PAGE_COLORS[page], fontSize: 12, marginTop: 6 }}>
                    {readout ?? 'Drag a point · tap to add one · tap a point to remove it'}
                </Text>
            )}
        </View>
    );
}
