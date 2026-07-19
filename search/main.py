"""YouTube Music search sidecar.

Wraps ytmusicapi behind one endpoint, GET /search?q=..., returning a compact
result list the Node server proxies to clients. Unauthenticated ytmusicapi is
enough for public search; no YouTube API key involved.
"""

from fastapi import FastAPI, HTTPException, Query
from ytmusicapi import YTMusic

app = FastAPI()

SONG_LIMIT = 8
VIDEO_LIMIT = 4
MAX_RESULTS = 12


def _thumbnail(item):
    thumbs = item.get("thumbnails") or []
    return thumbs[-1]["url"] if thumbs else None


def _normalize(item):
    video_id = item.get("videoId")
    if not video_id:
        return None
    return {
        "videoId": video_id,
        "title": item.get("title") or video_id,
        "artists": ", ".join(a["name"] for a in item.get("artists") or [] if a.get("name")),
        "duration": item.get("duration"),
        "thumbnail": _thumbnail(item),
        "resultType": item.get("resultType"),
    }


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/search")
def search(q: str = Query(..., min_length=1, max_length=100)):
    # YTMusic per request: instantiation is cheap (no network) and sidesteps
    # sharing one requests.Session across uvicorn's worker threads.
    yt = YTMusic()
    try:
        songs = yt.search(q, filter="songs", limit=SONG_LIMIT)
        videos = yt.search(q, filter="videos", limit=VIDEO_LIMIT)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="YouTube Music search failed") from exc

    results, seen = [], set()
    for item in songs[:SONG_LIMIT] + videos[:VIDEO_LIMIT]:
        normalized = _normalize(item)
        if normalized and normalized["videoId"] not in seen:
            seen.add(normalized["videoId"])
            results.append(normalized)

    return {"results": results[:MAX_RESULTS]}
