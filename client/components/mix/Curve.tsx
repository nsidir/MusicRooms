import React from 'react';
import { View } from 'react-native';

export interface Px { x: number; y: number }

/** A polyline (with optional handles) drawn with rotated Views — no SVG dependency. */
export function Polyline({ points, color, opacity = 1, thickness = 3, handles, lockedHandle }: {
    points: Px[];
    color: string;
    opacity?: number;
    thickness?: number;
    handles?: boolean;
    /** The handle that can't be moved, drawn as a plain dot. */
    lockedHandle?: number;
}) {
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity }}>
            {points.slice(1).map((p, i) => {
                const a = points[i];
                const dx = p.x - a.x, dy = p.y - a.y;
                const span = Math.sqrt(dx * dx + dy * dy);
                if (span < 0.5) return null;
                const len = span + thickness / 2; // overlaps the next one, so bends show no gap
                return (
                    <View
                        key={i}
                        style={{
                            position: 'absolute', height: thickness, width: len, borderRadius: 2, backgroundColor: color,
                            left: (a.x + p.x) / 2 - len / 2, top: (a.y + p.y) / 2 - thickness / 2,
                            transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }]
                        }}
                    />
                );
            })}
            {handles && points.map((p, i) => {
                const size = i === lockedHandle ? 8 : 18;
                return (
                    <View
                        key={`h${i}`}
                        style={{
                            position: 'absolute', width: size, height: size, borderRadius: size / 2,
                            left: p.x - size / 2, top: p.y - size / 2,
                            ...(i === lockedHandle ? { backgroundColor: color } : { backgroundColor: '#111', borderWidth: 3, borderColor: color })
                        }}
                    />
                );
            })}
        </View>
    );
}
