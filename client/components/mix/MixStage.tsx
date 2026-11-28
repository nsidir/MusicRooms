import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Automation, Lane, Point } from '../../systems/mix/automation';
import { FullAnalysis } from '../../systems/mix/types';
import { beatTimes, snapToGrid } from '../../systems/mix/resolve';
import { PAGE_COLORS } from './ui';

export type AutomationPage = 'volume' | 'eq' | 'filter' | 'effect';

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
    outRate?: number;
    automation: Automation;
    page: AutomationPage;
    /** Curve points of `page` can be dragged / added / removed. */
    customizing: boolean;
    snap: boolean;
    zoom: number; // px per second
    onCuesChange: (cues: Cues) => void;
    onAutomationChange: (automation: Automation) => void;
    /** Preview transport. */
    previewing: boolean;
    /** Preview playhead in seconds relative to the blend start (negative = preroll), or null. */
    previewTime: number | null;
    onPreviewToggle: () => void;
    previewAvailable: boolean;
}

const LANE_HEIGHT = 112;
const LANE_GAP = 44;           // room for the play button between the lanes
const PAD = 8;                 // curve inset from the lane's top/bottom
const COL_STEP = 3;
const STRIP_SPAN = 90;
const POINT_HIT = 28;          // px radius for grabbing a curve point
const NO_WAVE_SECONDS = 24;    // timeline width used when there are no waveforms

// Bass-heavy columns lean warm, bright columns cool (like the reference design)
const columnColor = (low: number, high: number) =>
    low > 0.45 ? `rgb(${Math.round(30 + 40 * low)}, ${Math.round(60 + 60 * low)}, ${Math.round(190 + 60 * low)})`
        : high > 0.25 ? `rgb(${Math.round(200 + 50 * high)}, ${Math.round(190 + 50 * high)}, ${Math.round(170 + 60 * high)})`
            : `rgb(${Math.round(190 + 40 * (1 - low))}, ${Math.round(120 + 30 * (1 - low))}, 50)`;

/** Waveform + beat grid for [start, end] of a track, drawn once and slid with a transform. */
const WaveStrip = memo(function WaveStrip({ analysis, start, end, pxPerSec }: {
    analysis: FullAnalysis; start: number; end: number; pxPerSec: number;
}) {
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
                        position: 'absolute', top: 0, bottom: 0, width: 1, left: (t - start) * pxPerSec,
                        backgroundColor: downbeat ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'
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

/** A polyline (with optional handles) drawn with rotated Views — no SVG dependency. */
function Polyline({ points, color, opacity = 1, handles }: {
    points: { x: number; y: number }[]; color: string; opacity?: number; handles?: boolean;
}) {
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity }}>
            {points.slice(1).map((p, i) => {
                const a = points[i];
                const dx = p.x - a.x, dy = p.y - a.y;
                const len = Math.sqrt(dx * dx + dy * dy);
                if (len < 0.5) return null;
                return (
                    <View
                        key={i}
                        style={{
                            position: 'absolute', height: 3, width: len, borderRadius: 2, backgroundColor: color,
                            left: (a.x + p.x) / 2 - len / 2, top: (a.y + p.y) / 2 - 1.5,
                            transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }]
                        }}
                    />
                );
            })}
            {handles && points.map((p, i) => (
                <View
                    key={`h${i}`}
                    style={{
                        position: 'absolute', width: 18, height: 18, borderRadius: 9, left: p.x - 9, top: p.y - 9,
                        backgroundColor: '#111', borderWidth: 3, borderColor: color
                    }}
                />
            ))}
        </View>
    );
}

/** The lanes each page draws/edits: [outgoing curve, incoming curve]. */
const pageLanes = (a: Automation, page: AutomationPage): Lane | null => {
    switch (page) {
        case 'volume': return a.volume.lane;
        case 'eq': return a.eq.low;
        case 'filter': return a.filter.lane;
        default: return null;
    }
};

const withPageLanes = (a: Automation, page: AutomationPage, lane: Lane): Automation => {
    switch (page) {
        case 'volume': return { ...a, volume: { shape: 'custom', lane } };
        case 'eq': return { ...a, eq: { ...a.eq, shape: 'custom', low: lane } };
        case 'filter': return {
            ...a,
            filter: {
                shape: 'custom', lane,
                // Customizing without filters chosen: a classic low-pass in / high-pass out
                outType: a.filter.outType ?? 'highpass',
                inType: a.filter.inType ?? 'lowpass'
            }
        };
        default: return a;
    }
};

/**
 * Two waveforms lined up on the blend (outgoing on top, incoming below), like
 * the decks in DJ software, with the transition window boxed in the middle.
 *
 * - Drag a waveform sideways to move where the current track mixes out / the
 *   next one comes in (snaps to beats when on).
 * - The active page's automation is drawn over the lanes; in Customize mode
 *   drag its points, tap empty space to add one, tap a middle point to remove it.
 */
export default function MixStage(props: Props) {
    const { from, to, length, outroTrim, introSkip, automation, page, customizing, snap, zoom } = props;
    const [width, setWidth] = useState(0);
    const [liveCues, setLiveCues] = useState<Cues | null>(null);
    const [liveLane, setLiveLane] = useState<Lane | null>(null);

    const cues = liveCues ?? { outroTrim, introSkip };
    const hasWaves = !!(from && to);
    // Without waveforms, fit the blend (+ margins) to the width
    const pxPerSec = hasWaves ? zoom : width > 0 ? width / Math.max(NO_WAVE_SECONDS, length * 1.6) : zoom;

    const outRate = props.outRate && props.outRate > 0 ? props.outRate : 1;
    const outPxPerSec = pxPerSec / outRate;
    const outStripStart = from ? Math.max(0, from.audioEnd - STRIP_SPAN) : 0;
    const inStripEnd = to ? Math.min(to.duration, to.audioStart + STRIP_SPAN) : 0;
    const mixEnd = from ? from.audioEnd - cues.outroTrim : 0;
    const mixStart = mixEnd - length * outRate;
    const inPoint = to ? to.audioStart + cues.introSkip : 0;

    const regionWidth = Math.max(2, length * pxPerSec);
    const regionLeft = (width - regionWidth) / 2;
    const outTx = regionLeft - (mixStart - outStripStart) * outPxPerSec;
    const inTx = regionLeft - inPoint * pxPerSec;

    const lane = liveLane ?? pageLanes(automation, page);
    const color = PAGE_COLORS[page];

    // --- geometry helpers for curves ---
    const laneTop = (deck: 'out' | 'in') => (deck === 'out' ? 0 : LANE_HEIGHT + LANE_GAP);
    const toPx = (deck: 'out' | 'in', [x, y]: Point) => ({
        x: regionLeft + x * regionWidth,
        y: laneTop(deck) + PAD + (1 - y) * (LANE_HEIGHT - 2 * PAD)
    });
    const fromPx = (deck: 'out' | 'in', px: number, py: number): Point => [
        Math.min(1, Math.max(0, (px - regionLeft) / regionWidth)),
        Math.min(1, Math.max(0, 1 - (py - laneTop(deck) - PAD) / (LANE_HEIGHT - 2 * PAD)))
    ];

    // Latest values for gesture handlers (created once)
    const latest = useRef({ props, cues, pxPerSec, regionLeft, regionWidth, lane, width });
    useEffect(() => {
        latest.current = { props, cues, pxPerSec, regionLeft, regionWidth, lane, width };
    });

    // --- cue dragging (slide a waveform) ---
    const cueBase = useRef<Cues>(cues);
    const cuesForDrag = (deck: 'out' | 'in', dx: number): Cues => {
        const L = latest.current;
        const { from: f, to: t, length: len } = L.props;
        const base = cueBase.current;
        if (!f || !t) return base;
        if (deck === 'out') {
            // The outgoing track covers len × rate of its audio during the blend
            const rate = L.props.outRate && L.props.outRate > 0 ? L.props.outRate : 1;
            const span = len * rate;
            let end = (f.audioEnd - base.outroTrim) - (dx * rate) / L.pxPerSec;
            if (L.props.snap) end = snapToGrid({ analysis: f }, end - span) + span;
            end = Math.min(f.duration, Math.max(Math.max(0, f.audioEnd - STRIP_SPAN) + span, end));
            return { ...base, outroTrim: Math.round((f.audioEnd - end) * 100) / 100 };
        }
        let point = (t.audioStart + base.introSkip) - dx / L.pxPerSec;
        if (L.props.snap) point = snapToGrid({ analysis: t }, point);
        point = Math.min(Math.min(t.duration, t.audioStart + STRIP_SPAN) - len, Math.max(0, t.audioStart - 30, point));
        return { ...base, introSkip: Math.round((point - t.audioStart) * 100) / 100 };
    };

    // --- point editing ---
    const editRef = useRef<{ deck: 'out' | 'in'; index: number; moved: boolean; added: boolean } | null>(null);

    const editPoint = (deck: 'out' | 'in', locationX: number, locationY: number, phase: 'grant' | 'move' | 'end') => {
        const L = latest.current;
        const current = L.lane;
        if (!current) return;
        const pts = current[deck].map(p => [...p] as Point);
        const geometry = { regionLeft: L.regionLeft, regionWidth: L.regionWidth };
        const px = (p: Point) => geometry.regionLeft + p[0] * geometry.regionWidth;
        const py = (p: Point) => PAD + (1 - p[1]) * (LANE_HEIGHT - 2 * PAD);
        const toPoint = (x: number, y: number): Point => [
            Math.min(1, Math.max(0, (x - geometry.regionLeft) / geometry.regionWidth)),
            Math.min(1, Math.max(0, 1 - (y - PAD) / (LANE_HEIGHT - 2 * PAD)))
        ];

        if (phase === 'grant') {
            let best = -1, bestDist = Infinity;
            pts.forEach((p, i) => {
                const d = Math.hypot(px(p) - locationX, py(p) - locationY);
                if (d < bestDist) { best = i; bestDist = d; }
            });
            if (bestDist <= POINT_HIT) {
                editRef.current = { deck, index: best, moved: false, added: false };
                return;
            }
            // Add a point on empty space, between its neighbours
            const p = toPoint(locationX, locationY);
            const index = pts.findIndex(q => q[0] > p[0]);
            const at = index < 0 ? pts.length : index;
            if (at === 0) return; // never before the first point
            pts.splice(at, 0, p);
            editRef.current = { deck, index: at, moved: false, added: true };
            setLiveLane({ ...current, [deck]: pts });
            return;
        }

        const edit = editRef.current;
        if (!edit || edit.deck !== deck) return;
        if (phase === 'move') {
            const p = toPoint(locationX, locationY);
            const last = pts.length - 1;
            // Ends stay at x = 0 / 1; middle points stay between their neighbours
            const x = edit.index === 0 ? 0 : edit.index === last ? 1
                : Math.min(pts[edit.index + 1][0] - 0.01, Math.max(pts[edit.index - 1][0] + 0.01, p[0]));
            pts[edit.index] = [Math.round(x * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
            edit.moved = true;
            setLiveLane({ ...current, [deck]: pts });
            return;
        }
        // end: a tap on an existing middle point removes it
        if (!edit.moved && !edit.added && edit.index > 0 && edit.index < pts.length - 1) {
            pts.splice(edit.index, 1);
        }
        editRef.current = null;
        setLiveLane(null);
        L.props.onAutomationChange(withPageLanes(L.props.automation, L.props.page, { ...current, [deck]: pts }));
    };

    const makeResponder = (deck: 'out' | 'in') => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_e, g) => latest.current.props.customizing || Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
            if (latest.current.props.customizing) {
                editPoint(deck, e.nativeEvent.locationX, e.nativeEvent.locationY, 'grant');
            } else {
                cueBase.current = latest.current.cues;
            }
        },
        onPanResponderMove: (e, g) => {
            if (latest.current.props.customizing) {
                editPoint(deck, e.nativeEvent.locationX, e.nativeEvent.locationY, 'move');
            } else {
                setLiveCues(cuesForDrag(deck, g.dx));
            }
        },
        onPanResponderRelease: (e, g) => {
            if (latest.current.props.customizing) {
                editPoint(deck, e.nativeEvent.locationX, e.nativeEvent.locationY, 'end');
            } else {
                const next = cuesForDrag(deck, g.dx);
                setLiveCues(null);
                latest.current.props.onCuesChange(next);
            }
        },
        onPanResponderTerminate: () => {
            setLiveCues(null);
            setLiveLane(null);
            editRef.current = null;
        }
    });
    // Created once; they read everything through `latest` at event time.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const outResponder = useMemo(() => makeResponder('out'), []);
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/refs
    const inResponder = useMemo(() => makeResponder('in'), []);

    // --- curves to draw: active page bold, the others faint ---
    const overlays: { page: AutomationPage; lane: Lane }[] = (['volume', 'eq', 'filter'] as AutomationPage[])
        .map(p => ({ page: p, lane: p === page && lane ? lane : pageLanes(automation, p) as Lane }))
        .filter(o => o.page === page || o.page !== 'filter' || automation.filter.outType || automation.filter.inType)
        .filter(o => o.page === page || o.page !== 'eq' || automation.eq.shape !== 'none');

    const playheadX = props.previewTime == null ? null : regionLeft + props.previewTime * pxPerSec;
    const totalHeight = LANE_HEIGHT * 2 + LANE_GAP;

    const laneView = (deck: 'out' | 'in', handlers: any) => (
        <View
            {...handlers}
            style={{ position: 'absolute', left: 0, right: 0, top: laneTop(deck), height: LANE_HEIGHT, overflow: 'hidden' }}
        >
            {deck === 'out' && from && (
                <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: outTx }}>
                    <WaveStrip analysis={from} start={outStripStart} end={from.duration} pxPerSec={outPxPerSec} />
                </View>
            )}
            {deck === 'in' && to && (
                <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: inTx }}>
                    <WaveStrip analysis={to} start={0} end={inStripEnd} pxPerSec={pxPerSec} />
                </View>
            )}
            {/* Not heard: after the outgoing track mixes out / before the next comes in */}
            <View pointerEvents="none" style={{
                position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(18,18,18,0.65)',
                ...(deck === 'out' ? { left: regionLeft + regionWidth, right: 0 } : { left: 0, width: Math.max(0, regionLeft) })
            }} />
        </View>
    );

    return (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: totalHeight }}>
            {width > 0 && (
                <>
                    {/* Transition window */}
                    <View pointerEvents="none" style={{
                        position: 'absolute', top: -6, bottom: -6, left: regionLeft - 2, width: regionWidth + 4,
                        backgroundColor: '#2A2A2A', borderRadius: 10
                    }} />
                    {laneView('out', outResponder.panHandlers)}
                    {laneView('in', inResponder.panHandlers)}

                    {/* Automation curves */}
                    {overlays.map(o => (
                        <React.Fragment key={o.page}>
                            <Polyline
                                points={o.lane.out.map(p => toPx('out', p))}
                                color={PAGE_COLORS[o.page]}
                                opacity={o.page === page ? 1 : 0.3}
                                handles={customizing && o.page === page}
                            />
                            <Polyline
                                points={o.lane.in.map(p => toPx('in', p))}
                                color={PAGE_COLORS[o.page]}
                                opacity={o.page === page ? 1 : 0.3}
                                handles={customizing && o.page === page}
                            />
                        </React.Fragment>
                    ))}

                    {/* Preview playhead */}
                    {playheadX != null && (
                        <View pointerEvents="none" style={{
                            position: 'absolute', top: -6, bottom: -6, left: playheadX - 1.5, width: 3, backgroundColor: '#1ED760'
                        }} />
                    )}

                    {/* Play / stop preview, between the lanes */}
                    <TouchableOpacity
                        onPress={props.onPreviewToggle}
                        disabled={!props.previewAvailable}
                        accessibilityLabel={props.previewing ? 'Stop preview' : 'Preview transition'}
                        style={{
                            position: 'absolute', top: LANE_HEIGHT + (LANE_GAP - 36) / 2, left: width / 2 - 28,
                            width: 56, height: 36, borderRadius: 10, backgroundColor: '#3A3A3A',
                            alignItems: 'center', justifyContent: 'center', opacity: props.previewAvailable ? 1 : 0.35
                        }}
                    >
                        <Ionicons name={props.previewing ? 'stop' : 'play'} size={18} color="white" />
                    </TouchableOpacity>

                    {!hasWaves && (
                        <Text pointerEvents="none" style={{ position: 'absolute', top: LANE_HEIGHT / 2 - 8, width: '100%', textAlign: 'center', color: '#6B7280', fontSize: 11 }}>
                            Waveforms appear once both tracks are analysed
                        </Text>
                    )}
                    {customizing && (
                        <Text pointerEvents="none" style={{ position: 'absolute', bottom: -24, width: '100%', textAlign: 'center', color }}>
                            Drag points · tap to add · tap a middle point to remove
                        </Text>
                    )}
                </>
            )}
        </View>
    );
}
