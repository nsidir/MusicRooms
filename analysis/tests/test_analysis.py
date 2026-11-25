"""Analysis checks on synthetic audio with known tempo, key and silence.

Run from analysis/:  python -m unittest discover tests
(no network needed: these call the DSP directly, not yt-dlp)
"""

import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import main  # noqa: E402

SR = main.SR
CHORDS = {
    "Am": (220.0, 261.63, 329.63),
    "C": (261.63, 329.63, 392.0),
    "F#m": (185.0, 220.0, 277.18),
}


def synth(bpm, chord, lead=1.5, tail=3.0, first_beat=0.3, duration=40.0):
    """lead s of silence, a chord with a kick on every beat, tail s of silence."""
    t = np.arange(int(duration * SR)) / SR
    tone = sum(np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) for f in chord) * 0.12
    kick = np.zeros_like(t)
    n = int(0.12 * SR)
    hit = np.exp(-np.arange(n) / (0.03 * SR)) * np.sin(2 * np.pi * 60 * np.arange(n) / SR)
    for beat in np.arange(first_beat, duration - 0.2, 60 / bpm):
        i = int(beat * SR)
        kick[i:i + n] += 0.8 * hit
    audio = np.concatenate([np.zeros(int(lead * SR)), tone + kick, np.zeros(int(tail * SR))])
    return audio.astype(np.float32), lead + first_beat


class AnalysisTest(unittest.TestCase):
    def check(self, bpm, key):
        y, first_beat = synth(bpm, CHORDS[key])
        r = main.analyse(y)
        period = 60 / bpm
        phase_error = abs(((r["beatOffset"] - first_beat) + period / 2) % period - period / 2)

        self.assertAlmostEqual(r["bpm"], bpm, delta=0.5)
        self.assertEqual(r["key"], key)
        self.assertLess(phase_error, 0.015)
        self.assertAlmostEqual(r["audioStart"], 1.5, delta=0.1)
        self.assertAlmostEqual(r["audioEnd"], 41.5, delta=0.3)
        self.assertEqual(r["waveform"]["pps"], main.WAVEFORM_PPS)
        self.assertEqual(len(r["waveform"]["peaks"]), int(np.ceil(len(y) / SR * main.WAVEFORM_PPS)))
        self.assertIsInstance(r["bpm"], float)  # plain floats, JSON-safe

    def test_124_bpm_a_minor(self):
        self.check(124.0, "Am")

    def test_96_bpm_c_major(self):
        self.check(96.0, "C")

    def test_140_bpm_f_sharp_minor(self):
        self.check(140.0, "F#m")

    def test_invalid_video_id_is_rejected(self):
        from fastapi import HTTPException
        with self.assertRaises(HTTPException) as ctx:
            main.analyze("not-an-id")
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
