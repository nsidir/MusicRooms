"""Analysis checks on synthetic audio with known tempo, key and silence.

Plus the audio cache (LRU eviction, one download per video) and the /audio
endpoint's Range handling, with yt-dlp stubbed out.

Run from analysis/:  python -m unittest discover tests
(no network needed: these call the DSP directly, not yt-dlp)
"""

import asyncio
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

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


def asgi_get(path, headers=()):
    """Run one GET through the ASGI app (no httpx needed); returns (status, headers, body)."""
    scope = {
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"}, "http_version": "1.1",
        "method": "GET", "scheme": "http", "path": path, "raw_path": path.encode(),
        "query_string": b"", "root_path": "", "client": ("127.0.0.1", 1), "server": ("test", 80),
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers],
    }
    messages = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        messages.append(message)

    asyncio.run(main.app(scope, receive, send))
    start = messages[0]
    hdrs = {k.decode(): v.decode() for k, v in start["headers"]}
    body = b"".join(m.get("body", b"") for m in messages[1:])
    return start["status"], hdrs, body


class CacheTestCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir, True)
        self._saved = (main.AUDIO_CACHE_DIR, main.AUDIO_CACHE_MAX_BYTES, main.download_audio)
        main.AUDIO_CACHE_DIR = self.dir
        main._failures.clear()
        self.downloads = []

    def tearDown(self):
        main.AUDIO_CACHE_DIR, main.AUDIO_CACHE_MAX_BYTES, main.download_audio = self._saved

    def put(self, name, size, age):
        path = os.path.join(self.dir, name)
        with open(path, "wb") as f:
            f.write(b"x" * size)
        t = time.time() - age
        os.utime(path, (t, t))
        return path

    def fake_download(self, payload=b"m4a-bytes", ext="m4a", delay=0.0, error=None):
        def download(video_id, workdir):
            self.downloads.append(video_id)
            time.sleep(delay)
            if error:
                raise error
            path = os.path.join(workdir, f"{video_id}.{ext}")
            with open(path, "wb") as f:
                f.write(payload)
            return path
        main.download_audio = download


class EvictionTest(CacheTestCase):
    def test_evicts_least_recently_used_until_under_cap(self):
        old = self.put("aaaaaaaaaaa.m4a", 400, age=300)
        mid = self.put("bbbbbbbbbbb.m4a", 400, age=200)
        new = self.put("ccccccccccc.m4a", 400, age=100)
        removed = main.evict(self.dir, 900)
        self.assertEqual(removed, [old])
        self.assertTrue(os.path.exists(mid) and os.path.exists(new))

    def test_touch_moves_a_file_to_the_back_of_the_queue(self):
        old = self.put("aaaaaaaaaaa.m4a", 400, age=300)
        mid = self.put("bbbbbbbbbbb.m4a", 400, age=200)
        self.put("ccccccccccc.m4a", 400, age=100)
        mtime = os.stat(old).st_mtime
        main.touch(old)
        self.assertEqual(os.stat(old).st_mtime, mtime)  # ETag / Last-Modified unchanged
        self.assertEqual(main.evict(self.dir, 900), [mid])

    def test_keep_is_never_evicted_and_other_files_are_ignored(self):
        big = self.put("aaaaaaaaaaa.m4a", 1000, age=10)
        other = self.put("bbbbbbbbbbb.m4a", 100, age=300)
        self.put(".tmp-partial.m4a", 5000, age=500)
        self.put("notes.txt", 5000, age=500)
        self.assertEqual(main.evict(self.dir, 500, keep=big), [other])
        self.assertTrue(os.path.exists(big))

    def test_under_cap_removes_nothing(self):
        self.put("aaaaaaaaaaa.m4a", 100, age=10)
        self.assertEqual(main.evict(self.dir, 100), [])


class EnsureAudioTest(CacheTestCase):
    def test_downloads_once_then_serves_from_cache(self):
        self.fake_download()
        path = main.ensure_audio("aaaaaaaaaaa")
        self.assertEqual(path, os.path.join(self.dir, "aaaaaaaaaaa.m4a"))
        self.assertEqual(main.ensure_audio("aaaaaaaaaaa"), path)
        self.assertEqual(self.downloads, ["aaaaaaaaaaa"])
        # nothing but the cached file is left behind
        self.assertEqual(os.listdir(self.dir), ["aaaaaaaaaaa.m4a"])

    def test_concurrent_requests_share_one_download(self):
        self.fake_download(delay=0.2)
        results = []
        threads = [threading.Thread(target=lambda: results.append(main.ensure_audio("aaaaaaaaaaa")))
                   for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(self.downloads, ["aaaaaaaaaaa"])
        self.assertEqual(len(set(results)), 1)

    def test_new_file_evicts_older_ones(self):
        old = self.put("bbbbbbbbbbb.m4a", 600, age=300)
        main.AUDIO_CACHE_MAX_BYTES = 1000
        self.fake_download(payload=b"x" * 600)
        path = main.ensure_audio("aaaaaaaaaaa")
        self.assertTrue(os.path.exists(path))
        self.assertFalse(os.path.exists(old))

    def test_non_m4a_downloads_are_transcoded(self):
        if not shutil.which("ffmpeg"):
            self.skipTest("ffmpeg not installed")
        wav = os.path.join(self.dir, "src.wav")
        import subprocess
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                        wav], check=True)
        with open(wav, "rb") as f:
            payload = f.read()
        os.remove(wav)
        self.fake_download(payload=payload, ext="webm")
        path = main.ensure_audio("aaaaaaaaaaa")
        with open(path, "rb") as f:
            self.assertEqual(f.read(12)[4:8], b"ftyp")  # an MP4 container
        self.assertEqual(main.decode(path).size > main.SR // 2, True)

    def test_download_errors_leave_no_file(self):
        self.fake_download(error=main.AnalysisError(502, "Download failed: nope"))
        with self.assertRaises(main.AnalysisError):
            main.ensure_audio("aaaaaaaaaaa")
        self.assertFalse(os.path.exists(main.cache_path("aaaaaaaaaaa")))

    def test_a_failed_download_is_not_repeated_for_a_while(self):
        self.fake_download(error=main.AnalysisError(502, "Download failed: nope"))
        for _ in range(3):
            with self.assertRaises(main.AnalysisError) as failed:
                main.ensure_audio("aaaaaaaaaaa")
            self.assertEqual((failed.exception.status, failed.exception.detail), (502, "Download failed: nope"))
        self.assertEqual(self.downloads, ["aaaaaaaaaaa"])
        # Another video is not affected, and this one gets another chance later
        self.fake_download()
        main.ensure_audio("bbbbbbbbbbb")
        when, status, detail = main._failures["aaaaaaaaaaa"]
        main._failures["aaaaaaaaaaa"] = (when - main.FAILURE_TTL, status, detail)
        self.assertTrue(os.path.exists(main.ensure_audio("aaaaaaaaaaa")))


class CookiesTest(CacheTestCase):
    def test_cookies_are_sent_and_their_file_is_left_alone(self):
        path = os.path.join(self.dir, "cookies.txt")
        text = "# Netscape HTTP Cookie File\n\n.youtube.com\tTRUE\t/\tTRUE\t4102444800\tSID\tabc\n"
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        sent = []

        def extract(ydl, url, download=True):
            sent.append(ydl.cookiejar.get_cookie_header(url))
            return {"duration": 10}

        def process(ydl, info, download=True):
            return {"requested_downloads": [{"filepath": "song.m4a"}]}

        with mock.patch.dict(os.environ, YTDLP_COOKIES=path), \
                mock.patch.object(main.yt_dlp.YoutubeDL, "extract_info", extract), \
                mock.patch.object(main.yt_dlp.YoutubeDL, "process_ie_result", process):
            self.assertEqual(main.download_audio("aaaaaaaaaaa", self.dir), "song.m4a")
        self.assertEqual(sent, ["SID=abc"])
        with open(path, encoding="utf-8") as f:
            self.assertEqual(f.read(), text)


class AudioEndpointTest(CacheTestCase):
    def setUp(self):
        super().setUp()
        self.payload = bytes(range(256)) * 4
        self.fake_download(payload=self.payload)

    def test_full_response(self):
        status, headers, body = asgi_get("/audio/aaaaaaaaaaa")
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "audio/mp4")
        self.assertEqual(headers["content-length"], str(len(self.payload)))
        self.assertEqual(headers["accept-ranges"], "bytes")
        self.assertEqual(body, self.payload)

    def test_validators_are_stable_across_requests(self):
        _, first, _ = asgi_get("/audio/aaaaaaaaaaa")
        time.sleep(0.01)
        status, again, body = asgi_get("/audio/aaaaaaaaaaa",
                                       [("Range", "bytes=0-9"), ("If-Range", first["etag"])])
        self.assertEqual(again["etag"], first["etag"])
        self.assertEqual((status, body), (206, self.payload[:10]))

    def test_range_request_gets_206(self):
        status, headers, body = asgi_get("/audio/aaaaaaaaaaa", [("Range", "bytes=100-199")])
        self.assertEqual(status, 206)
        self.assertEqual(headers["content-range"], f"bytes 100-199/{len(self.payload)}")
        self.assertEqual(headers["content-length"], "100")
        self.assertEqual(headers["content-type"], "audio/mp4")
        self.assertEqual(body, self.payload[100:200])

    def test_open_ended_and_suffix_ranges(self):
        status, _, body = asgi_get("/audio/aaaaaaaaaaa", [("Range", "bytes=1000-")])
        self.assertEqual((status, body), (206, self.payload[1000:]))
        status, _, body = asgi_get("/audio/aaaaaaaaaaa", [("Range", "bytes=-24")])
        self.assertEqual((status, body), (206, self.payload[-24:]))

    def test_unsatisfiable_range_gets_416(self):
        status, headers, _ = asgi_get("/audio/aaaaaaaaaaa", [("Range", "bytes=5000-6000")])
        self.assertEqual(status, 416)
        self.assertEqual(headers["content-range"], f"bytes */{len(self.payload)}")

    def test_invalid_id_is_rejected(self):
        status, _, _ = asgi_get("/audio/not-an-id")
        self.assertEqual(status, 400)
        self.assertEqual(self.downloads, [])

    def test_download_errors_are_mapped(self):
        self.fake_download(error=main.AnalysisError(422, "Video is too long to analyse"))
        self.assertEqual(asgi_get("/audio/bbbbbbbbbbb")[0], 422)
        self.fake_download(error=main.AnalysisError(502, "Download failed"))
        self.assertEqual(asgi_get("/audio/ccccccccccc")[0], 502)

    def test_analyze_reuses_the_cached_audio(self):
        asgi_get("/audio/aaaaaaaaaaa")
        main.decode, saved = (lambda path: np.zeros(10, dtype=np.float32)), main.decode
        try:
            with self.assertRaises(Exception) as ctx:
                main.analyze("aaaaaaaaaaa")  # too short, but proves no second download
            self.assertEqual(ctx.exception.status_code, 422)
        finally:
            main.decode = saved
        self.assertEqual(self.downloads, ["aaaaaaaaaaa"])
        self.assertTrue(os.path.exists(main.cache_path("aaaaaaaaaaa")))


if __name__ == "__main__":
    unittest.main()
