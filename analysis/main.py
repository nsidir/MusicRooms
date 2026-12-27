"""Track analysis and audio delivery service for DJ mixing.

GET /analyze/{video_id} fetches a YouTube video's audio (see the cache
below), decodes it with ffmpeg and returns:

- where the music actually starts and ends (leading/trailing silence and
  fade tails trimmed), used for gapless switches
- tempo (BPM) and a beat grid (first-beat offset)
- musical key (Krumhansl-Schmuckler key profiles over a harmonic chromagram)
- a compact waveform (peaks plus low/high band energy) for the mix editor

The Node server caches results in Redis, so each video is analysed once.

GET /audio/{video_id} serves the track's audio (AAC in an m4a container, so
any browser's decodeAudioData can handle it, Safari included) with HTTP Range
support, for the client's Web Audio engine. The Node server proxies it at
/api/audio/:videoId.

Audio cache: each video is downloaded once with yt-dlp (one download per
video even under concurrent requests), transcoded to AAC m4a if YouTube had
no m4a stream, and stored as AUDIO_CACHE_DIR/<id>.m4a (default /data/audio).
Files are written under a temp name and renamed into place. Every use sets
the file's atime (mtime stays put, so Last-Modified / ETag and If-Range stay
valid); after each new file the least recently used ones are evicted until
the cache is under AUDIO_CACHE_MAX_MB (default 2048).
Videos longer than MAX_DURATION and live streams are refused. A download that
failed is not tried again for FAILURE_TTL: every listener's client keeps asking,
and repeated requests make YouTube block a server for longer.
"""

import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager

import librosa
import numpy as np
import yt_dlp
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

app = FastAPI()

SR = 22050                 # analysis sample rate (mono)
HOP = 512                  # frame hop for RMS / onsets / STFT
MAX_DURATION = 15 * 60     # refuse longer videos (mixes, live streams)
SILENCE_DB = -45.0         # quieter than this (relative to the peak) counts as silence
WAVEFORM_PPS = 10          # waveform points per second
MIN_BPM, MAX_BPM = 70.0, 180.0
KEY_EXCERPT = 30.0         # seconds per excerpt used for key detection

VIDEO_ID = re.compile(r"^[\w-]{11}$")
NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Krumhansl-Kessler key profiles (major / minor), index 0 = tonic
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

AUDIO_CACHE_DIR = os.getenv("AUDIO_CACHE_DIR", "/data/audio")
AUDIO_CACHE_MAX_BYTES = int(float(os.getenv("AUDIO_CACHE_MAX_MB", "2048")) * 1024 * 1024)
STALE_TEMP_AGE = 3600      # leftover download dirs older than this are removed
FAILURE_TTL = 600          # seconds a failed download is remembered

# Downloads, transcodes and DSP are heavy: cap concurrent jobs
_slots = threading.BoundedSemaphore(int(os.getenv("MAX_CONCURRENT", "2")))

# Per-video locks so concurrent requests for one video share a single download
_video_locks: dict[str, list] = {}   # video_id -> [lock, users]
_video_locks_guard = threading.Lock()

_failures: dict[str, tuple[float, int, str]] = {}   # video_id -> (when, status, detail)


class AnalysisError(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def download_audio(video_id: str, workdir: str) -> str:
    opts = {
        # AAC/m4a decodes everywhere (Safari's decodeAudioData has no Opus/WebM)
        "format": "bestaudio[ext=m4a]/bestaudio",
        "outtmpl": os.path.join(workdir, "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
    }
    # JS runtime for YouTube's player challenges: Deno by default (in the image);
    # e.g. YTDLP_JS_RUNTIMES=node when running outside Docker with Node installed
    runtimes = [r.strip() for r in os.getenv("YTDLP_JS_RUNTIMES", "").split(",") if r.strip()]
    if runtimes:
        opts["js_runtimes"] = {name: {} for name in runtimes}
    cookies = os.getenv("YTDLP_COOKIES")
    if cookies and os.path.isfile(cookies):
        # yt-dlp writes its cookies back when it closes. From memory, the file can be
        # mounted read-only and simultaneous downloads don't overwrite each other's.
        with open(cookies, encoding="utf-8") as f:
            opts["cookiefile"] = io.StringIO(f.read())

    url = f"https://www.youtube.com/watch?v={video_id}"
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
            if info.get("is_live"):
                raise AnalysisError(422, "Live streams can't be analysed")
            if (info.get("duration") or 0) > MAX_DURATION:
                raise AnalysisError(422, "Video is too long to analyse")
            info = ydl.process_ie_result(info, download=True)
            return info["requested_downloads"][0]["filepath"]
    except yt_dlp.utils.DownloadError as exc:
        raise AnalysisError(502, f"Download failed: {exc}") from exc


def to_m4a(src: str, dst: str) -> None:
    """Transcode any audio file to AAC in an m4a container (moov atom up front)."""
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", src, "-vn", "-c:a", "aac", "-b:a", "160k",
         "-movflags", "+faststart", "-f", "mp4", dst],
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0 or not os.path.isfile(dst):
        raise AnalysisError(502, "Could not convert audio")


# --- Audio cache -------------------------------------------------------------

def cache_path(video_id: str, cache_dir: str | None = None) -> str:
    return os.path.join(cache_dir or AUDIO_CACHE_DIR, f"{video_id}.m4a")


def touch(path: str) -> None:
    """Mark a cached file as just used: LRU order is by atime, set explicitly
    (works on noatime mounts) while keeping mtime, which the ETag is built on."""
    os.utime(path, (time.time(), os.stat(path).st_mtime))


def cache_entries(cache_dir: str) -> list[tuple[float, int, str]]:
    """(atime, size, path) of every cached track, least recently used first."""
    entries = []
    with os.scandir(cache_dir) as it:
        for entry in it:
            if entry.is_file() and entry.name.endswith(".m4a") and not entry.name.startswith("."):
                st = entry.stat()
                entries.append((st.st_atime, st.st_size, entry.path))
    entries.sort()
    return entries


def evict(cache_dir: str, max_bytes: int, keep: str | None = None) -> list[str]:
    """Delete least recently used tracks until the cache fits in max_bytes.

    `keep` (the file just added or requested) is never evicted. Returns the
    removed paths.
    """
    entries = cache_entries(cache_dir)
    total = sum(size for _, size, _ in entries)
    removed = []
    for _, size, path in entries:
        if total <= max_bytes:
            break
        if keep and os.path.abspath(path) == os.path.abspath(keep):
            continue
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        total -= size
        removed.append(path)
    return removed


def clean_stale_downloads(cache_dir: str, max_age: float = STALE_TEMP_AGE) -> None:
    """Remove temp download dirs left behind by a crash."""
    now = time.time()
    with os.scandir(cache_dir) as it:
        for entry in it:
            if entry.name.startswith(".dl-") and now - entry.stat().st_mtime > max_age:
                shutil.rmtree(entry.path, ignore_errors=True)


@contextmanager
def video_lock(video_id: str):
    with _video_locks_guard:
        entry = _video_locks.setdefault(video_id, [threading.Lock(), 0])
        entry[1] += 1
    try:
        with entry[0]:
            yield
    finally:
        with _video_locks_guard:
            entry[1] -= 1
            if entry[1] == 0:
                del _video_locks[video_id]


def remember_failure(video_id: str, exc: AnalysisError) -> None:
    now = time.monotonic()
    for other, (when, _, _) in list(_failures.items()):
        if now - when >= FAILURE_TTL:
            _failures.pop(other, None)
    _failures[video_id] = (now, exc.status, exc.detail)


def ensure_audio(video_id: str) -> str:
    """Path of the cached m4a for a video, downloading it first if needed."""
    cache_dir = AUDIO_CACHE_DIR
    path = cache_path(video_id, cache_dir)
    with video_lock(video_id):
        if os.path.isfile(path):
            touch(path)
            return path
        when, status, detail = _failures.get(video_id, (0.0, 0, ""))
        if status and time.monotonic() - when < FAILURE_TTL:
            raise AnalysisError(status, detail)
        with _slots:
            os.makedirs(cache_dir, exist_ok=True)
            clean_stale_downloads(cache_dir)
            # Temp dir inside the cache dir: same filesystem, so the rename is atomic
            with tempfile.TemporaryDirectory(dir=cache_dir, prefix=".dl-") as workdir:
                try:
                    src = download_audio(video_id, workdir)
                except AnalysisError as exc:
                    remember_failure(video_id, exc)
                    raise
                if os.path.splitext(src)[1].lower() != ".m4a":
                    converted = os.path.join(workdir, "converted.m4a")
                    to_m4a(src, converted)
                    src = converted
                os.replace(src, path)
        touch(path)
        evict(cache_dir, AUDIO_CACHE_MAX_BYTES, keep=path)
        return path


def decode(path: str) -> np.ndarray:
    """Decode any audio file to mono float32 at SR via ffmpeg."""
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout:
        raise AnalysisError(502, "Could not decode audio")
    return np.frombuffer(proc.stdout, dtype=np.float32)


def audio_bounds(rms_db: np.ndarray, duration: float) -> tuple[float, float]:
    """First and last moment the track is louder than SILENCE_DB."""
    loud = np.flatnonzero(rms_db > SILENCE_DB)
    if loud.size == 0:
        return 0.0, duration
    start = float(librosa.frames_to_time(loud[0], sr=SR, hop_length=HOP))
    end = float(librosa.frames_to_time(loud[-1] + 1, sr=SR, hop_length=HOP))
    return max(0.0, start), min(duration, end)


def beat_grid(y: np.ndarray) -> tuple[float | None, float | None]:
    """Tempo (folded into MIN_BPM..MAX_BPM) and the phase of the first beat, in seconds."""
    onset_env = librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=SR, hop_length=HOP, units="time")
    beats = np.asarray(beats, dtype=float)
    if beats.size < 8:
        return None, None

    # Fit a straight grid (beat_n = t0 + n * period) through all detected
    # beats. Beat times are quantised to analysis frames (~23 ms), so a
    # least-squares fit over the whole track is far more precise than the
    # spacing between any two beats; a small period error would otherwise
    # accumulate into a large phase error by the end of the track.
    # Seed with the mean of the regular beat gaps: quantised gaps alternate
    # between two frame counts, so their median can be a few % off.
    gaps = np.diff(beats)
    median = float(np.median(gaps))
    regular = gaps[np.abs(gaps - median) < 0.2 * median]
    period = float(regular.mean()) if regular.size else 60.0 / float(np.atleast_1d(tempo)[0])
    t0 = float(beats[0])
    keep = np.ones(beats.size, dtype=bool)
    for _ in range(3):
        # Number each beat against the current grid, refit, drop off-grid beats (fills, breaks)
        index = np.round((beats - t0) / period)
        period, t0 = np.polyfit(index[keep], beats[keep], 1)
        residual = np.abs(beats - (t0 + index * period))
        if (residual < 0.25 * period).sum() >= 8:
            keep = residual < 0.25 * period

    bpm = 60.0 / period
    while bpm < MIN_BPM:
        bpm *= 2
    while bpm > MAX_BPM:
        bpm /= 2
    period = 60.0 / bpm
    # The onset envelope peaks about one frame after a beat's attack
    offset = (t0 - HOP / SR) % period
    return round(float(bpm), 2), round(float(offset), 3)


def detect_key(y: np.ndarray) -> tuple[str | None, float]:
    # Drums smear the chroma (and pull the estimate a fifth off), so use only
    # the harmonic part, with CENS chroma to even out loud vs quiet passages.
    # Harmonic separation is slow, so on longer tracks sample three excerpts.
    n = int(KEY_EXCERPT * SR)
    if len(y) > 3 * n:
        excerpts = [y[int(c * len(y)) - n // 2:int(c * len(y)) + n // 2] for c in (0.25, 0.5, 0.75)]
    else:
        excerpts = [y]
    profile = np.zeros(12)
    for part in excerpts:
        harmonic = librosa.effects.harmonic(part, margin=2)
        profile += librosa.feature.chroma_cens(y=harmonic, sr=SR, hop_length=HOP * 4).mean(axis=1)
    if not np.any(profile):
        return None, 0.0

    best, best_score = None, -np.inf
    for tonic in range(12):
        for mode, template in (("", MAJOR_PROFILE), ("m", MINOR_PROFILE)):
            score = np.corrcoef(profile, np.roll(template, tonic))[0, 1]
            if score > best_score:
                best, best_score = f"{NOTES[tonic]}{mode}", score
    return best, round(float(best_score), 3)


def waveform(y: np.ndarray, duration: float) -> dict:
    """Peak amplitude per point plus the share of low (<200 Hz) and high (>2.5 kHz) energy."""
    points = max(1, int(np.ceil(duration * WAVEFORM_PPS)))
    per = int(np.ceil(len(y) / points))
    padded = np.pad(np.abs(y), (0, per * points - len(y)))
    peaks = padded.reshape(points, per).max(axis=1)
    peaks = peaks / (peaks.max() or 1.0)

    spec = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP)) ** 2
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    total = spec.sum(axis=0) + 1e-12
    low = spec[freqs < 200].sum(axis=0) / total
    high = spec[freqs > 2500].sum(axis=0) / total

    # Resample per-frame band shares onto the waveform points
    frame_times = librosa.frames_to_time(np.arange(spec.shape[1]), sr=SR, hop_length=HOP)
    point_times = (np.arange(points) + 0.5) / WAVEFORM_PPS
    low = np.interp(point_times, frame_times, low)
    high = np.interp(point_times, frame_times, high)

    as_ints = lambda a: np.clip(np.round(a * 100), 0, 100).astype(int).tolist()
    return {"pps": WAVEFORM_PPS, "peaks": as_ints(peaks), "low": as_ints(low), "high": as_ints(high)}


def analyse(y: np.ndarray) -> dict:
    duration = len(y) / SR
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP)[0]
    rms_db = librosa.amplitude_to_db(rms, ref=np.max)
    start, end = audio_bounds(rms_db, duration)
    bpm, beat_offset = beat_grid(y)
    key, key_confidence = detect_key(y)
    return {
        "duration": round(duration, 3),
        "audioStart": round(start, 3),
        "audioEnd": round(end, 3),
        "bpm": bpm,
        "beatOffset": beat_offset,
        "key": key,
        "keyConfidence": key_confidence,
        "waveform": waveform(y, duration),
    }


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/analyze/{video_id}")
def analyze(video_id: str):
    if not VIDEO_ID.match(video_id):
        raise HTTPException(status_code=400, detail="Invalid video id")

    try:
        path = ensure_audio(video_id)
        with _slots:
            y = decode(path)
            if y.size < SR:
                raise AnalysisError(422, "Audio is too short")
            return {"videoId": video_id, **analyse(y)}
    except AnalysisError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc


@app.get("/audio/{video_id}")
def audio(video_id: str):
    """The cached m4a; FileResponse handles Range (206 / 416) and Content-Length."""
    if not VIDEO_ID.match(video_id):
        raise HTTPException(status_code=400, detail="Invalid video id")

    try:
        path = ensure_audio(video_id)
    except AnalysisError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    return FileResponse(path, media_type="audio/mp4", stat_result=os.stat(path))
