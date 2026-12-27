<div align="center">

<img src="client/assets/images/logo.png" alt="MusicRooms logo" width="160" />

# MusicRooms

**Listen to YouTube together, in perfect sync.**

[![Expo](https://img.shields.io/badge/Expo-57-000020?logo=expo&logoColor=white)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React_Native-0.86-61DAFB?logo=react&logoColor=black)](https://reactnative.dev)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white)](https://socket.io)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Drizzle-4169E1?logo=postgresql&logoColor=white)](https://orm.drizzle.team)
[![Redis](https://img.shields.io/badge/Redis-ioredis-DC382D?logo=redis&logoColor=white)](https://redis.io)
[![Platforms](https://img.shields.io/badge/platforms-web%20%7C%20iOS%20%7C%20Android-FF3366)](#-getting-started)
[![License: ISC](https://img.shields.io/badge/license-ISC-blue)](#-license)

[Features](#-features) · [Architecture](#-architecture) · [Getting Started](#-getting-started) · [Socket API](#-socket-api) · [Deployment](#-deployment)

</div>

---

MusicRooms is a real-time social listening app. Anyone can create a room, share the link, and listen to YouTube tracks with friends — everyone hears the same thing at the same moment. One person holds the **DJ seat** and controls playback; everyone else stays in sync automatically and can chat and add tracks to the shared queue.

Built with **React Native (Expo)** on the client — so it runs on **web, iOS, and Android** from one codebase — and a **Node.js + Socket.IO + Redis** backend.

---

## ✨ Features

- **Rooms** — create rooms, browse the live room list with listener counts (filter by content and genre), join with one tap.
- **Room options** — chosen when creating a room (the ⚙ button next to *Create*) and changeable later by the owner. The defaults give the original room, so the quick *+* button still creates one:
  - **Public or private:** private rooms are left out of the list and joined with a 6-character invite code or link.
  - **Style:** *Classic* (the original room), *Cozy den* (a wooden radio and a notebook for the queue and chat, with 41 decorations to pick from: pets, plants, lights, garlands, falling leaves, and a window that shows the season outside; the cat wakes up when music plays), *Christmas* (the original room with string lights, a garland and falling snow) or *Group chat* (the conversation gets the space, songs show up in it, and phones keep the player on top). Every control stays in every style. Six more are worlds, each with a living scene over the player and its own 29–40 decorations: *Under the sea*, *Space station*, *Neon arcade*, *Garden*, *Live stage* and *Black Lodge*. The scenes have no buttons and no text; there are things to find by tapping what is in them, and everyone in the room sees them happen, inside the scene.
  - **Look:** 8 colour palettes, plus a background image (uploaded or an https URL).
  - **Content:** *Everything*, *Music* (no Cinema), *YouTube* (any video; no DJ mix or Cinema) or *Movies* (Cinema only).
  - **Hide video** (*Music* rooms): the video is covered by the cover art and title, so the room only hears the audio. The DJ drives play, pause, seek and skip from the bar under it.
  - **Genre:** a label on the room.
  - **Personal lists:** everyone builds their own list (nobody else sees it, saveable to your account and reusable in any room). The DJs, **1 to 5 at a time**, take turns playing one song each from their own list; a DJ with an empty list is skipped, and only the DJ whose song is playing has the controls. A DJ who gives up their seat gives up the controls with it. With one DJ, only that DJ's list plays.
  - **Getting the seat:** *Request* (ask the DJ, the original way), *Steal* or *Both*. With stealing, anyone without a seat can hit *Steal* during a song; others have 5 s to join in, the server draws a winner (earlier presses have better odds), and the winner takes over the seat whose turn is next when the next song starts. The DJ who lost it can't steal it back for 2 songs.
- **Synchronized playback** — everyone's player follows the DJ within ~1 second, with automatic drift correction.
- **The DJ seat** — one DJ at a time controls play, pause, seek, and skip. Listeners can request the seat; the current DJ approves or denies. If the DJ leaves, the seat automatically passes to another member.
- **Shared queue** — anyone in the room can queue tracks (resolved to real YouTube titles); the DJ can skip, remove and reorder (drag a row by its ≡ grip to any position, or *Move to top / bottom* from its menu). When a track ends, the next one auto-plays for everyone. Everyone also has their own volume slider under the player, which only changes what they hear (a level on top of the mix, shared with Cinema mode).
- **Spotify playlists** — paste a public Spotify playlist or album link into the song box: each song (the first 100) is looked up on YouTube Music by artist, title and length, and queued in order. Songs without a match are left out, and you are told how many. It reads Spotify's public embed page, so it needs no account or key; it stops working if Spotify changes that page.
- **DJ mix transitions** — Spotify-style track transitions for the whole room: *Gapless*, *Crossfade* (1–12 s), and *Automix*, plus per-track custom transitions: eleven presets (fade, blend, bass swap, filter sweep, echo out, reverb wash, vinyl stop, …), hand-drawn volume, EQ and filter curves, lengths to the beat, cue points to 10 ms, and a preview that sounds like the real mix. The DJ sees when the next mix is due and can start it right away or cancel it. An optional analysis service detects BPM, key (Camelot), beat grid and where the music actually starts/ends, and draws waveforms you can slide against each other DJ-software style to place each blend. BPM/key can also be tagged by hand (tap tempo), and the whole queue can be auto-mixed in one tap.
- **Track search** — type a song name to search YouTube Music (via [ytmusic-api](https://github.com/zS1L3NT/ts-npm-ytmusic-api), in-process on the server) and add results to the queue with one tap — no need to leave the app to find a link.
- **Live chat** — per-room chat with join/leave and now-playing notices, Discord-style emoji reactions (long-press a message on mobile, hover button on web), an emoji picker, a GIF picker powered by [KLIPY](https://klipy.com) and image uploads. Recent messages (with reactions) are kept for late joiners.
- **Cinema mode** — Stremio-style movie nights: the DJ searches movies and series (Cinemeta, or TMDB with a key), picks an episode and a torrent stream from [torrentio](https://torrentio.strem.fun), and the whole room watches it in sync. The server streams the torrent over HTTP, so nobody needs a torrent client. Films and episodes can be queued alongside songs. Each viewer sets their own volume and subtitles (from the torrent or OpenSubtitles). Opt-in (`CINEMA_ENABLED=true`).
- **Accounts & guests** — sign up with a password or jump in as a guest with an automatic name. Sessions persist across restarts.
- **Profiles & playlists** — registered users customize their profile (bio, avatar, banner image, colour palette) and build playlists from their profile, outside any room: the same saved lists a room's *My list* saves and loads. Each playlist is private (only you see it) or public (shown to anyone visiting your profile).
- **Ownership** — the room's creator is its owner: they can change the room's options and invite code, and close the room for everyone.

---

## 🏗 Architecture

```
┌─────────────────────┐        Socket.IO         ┌──────────────────┐
│  Expo Client        │ ⟷ room state, chat,     │  Node.js Server  │
│  (web / iOS /       │    playback commands,    │  Express +       │
│   Android)          │    time sync             │  Socket.IO +     │
│                     │                          │  ytmusic-api     │
│  YouTube IFrame     │  HTTP: /api/*            │     │      │     │
│  player             │ ───────────────────────▶ │     ▼      ▼     │
└─────────────────────┘                          │  Redis  Postgres │
                                                 └──────────────────┘
```

The **server is the single source of truth**. All room state — members, roles, current video, playhead, queue — lives in Redis and is mutated only by validated Socket.IO events. Clients render whatever the latest `room_state` broadcast says.

### How playback sync works

Audio/video is never streamed between users — every client runs its own YouTube IFrame player. What's synchronized is the *playhead*, using three pieces:

1. **Clock sync.** Each client estimates the server clock with NTP-style round trips (`sync_time`), keeping the lowest-RTT sample. This removes device clock differences from the equation.

2. **A timestamped video state.** The room stores:

   ```js
   currentVideo: {
     videoId,     // YouTube video ID
     title,       // resolved via YouTube oEmbed
     position,    // seconds into the video at the moment `startedAt` was stamped
     startedAt,   // server time (ms) when `position` was measured
     paused
   }
   ```

   Any client can compute the expected playhead at any moment:
   `expected = paused ? position : position + (serverNow − startedAt) / 1000`

3. **Two sync roles.**
   - The **DJ's player is the truth**: pausing, resuming, or scrubbing the player emits `pause_video` / `resume_video` / `seek_video` to the server, which re-stamps the state and broadcasts it.
   - **Listeners follow**: a once-per-second loop compares the local playhead against the expected one and seeks when drift exceeds ~1.25 s. Play/pause is enforced from room state.

Every playback command is validated server-side — only the current DJ's socket can control the room.

### How DJ mixing works

Every client renders **two player decks** stacked in the same frame. Each track carries a `deck` index (0/1); a transition puts the incoming track on the *other* deck:

```js
transition: {
  from,       // the outgoing track's video state (its timeline keeps running)
  toUid,      // the incoming track (now `currentVideo`, on the other deck)
  startAt,    // server time (ms) the blend begins
  endsAt,     // server time (ms) the blend ends
  spec        // { preset, automation, length (s), introSkip (s) }
}
```

1. **Scheduling.** Only the DJ's client knows the track's duration, so it lays out the mix as soon as both tracks are known and arms it on the server with `plan_mix`. The server checks it (DJ only, the current and next track, nothing already blending) and starts the tempo ramp and the blend itself, each ~2 s ahead, so the mix happens even if the DJ's tab is asleep or gone by then. Changing the queue, the mix settings or the next transition voids the plan, and the DJ's client sends another. `room_state` carries a summary of it as `mixPlan`.
2. **Blending.** Each client ramps both decks' volume from the transition's gain curves against the shared clock, so everyone hears the same blend; with the audio engine the EQ, filter and effect follow the same clock. The incoming deck is held at its cue point until `startAt`.
3. **Preloading.** When transitions are enabled, the idle deck silently loads the next queued track and parks on it, so gapless and mixed starts are instant.

Pausing, seeking, skipping, or playing a new track mid-blend cancels it. In the ~2 s between scheduling and `startAt` the outgoing track is still the one playing, so those commands take the mix back and apply to it.

#### Beat-matching (tempo ramps)

A transition can **match tempo**: before the blend, the outgoing track speeds up or slows down to the incoming track's BPM (half/double time when that's closer, up to ±16%), so the two play beat-for-beat while they overlap. In the editor's *Tempo* section you choose how long the ramp takes (1–16 bars of the outgoing track) and when the target tempo is reached (as the mix starts, or 1–4 bars before). Automix turns it on whenever both BPMs are known and within 12%. Without a known BPM for both tracks there's nothing to match.

- **Timeline.** The ramp lives on the playing track as `currentVideo.tempo = { at, length, rate }`: normal speed until `at` (server ms), linear to `rate` over `length` s, then held. Every client derives the playhead from the same closed form (`client/systems/sync/tempo.ts`), so a ramping track stays in sync like any other. A mix copies it into `transition.from`; pause, resume and seek drop it.
- **Scheduling.** The DJ client lays out the end of the track (`planMixOut`): the blend ends at the mix-out cue, starts on a bar line, and covers `length × rate` of the outgoing audio; the ramp ends `hold` before it. Both go to the server in one `plan_mix`, with the blend timed against the ramped clock. If the DJ scrubs late, the ramp is squeezed into what's left, or skipped.
- **Playback.** The audio engine drives each source's `playbackRate` AudioParam with the same ramp: sample-accurate and identical on every client. It is a resampling rate, so **pitch follows tempo** like a turntable (+11% ≈ +1.8 semitones); the editor shows the pitch shift and the key as heard, and Automix judges harmonic compatibility on that shifted key.
- **YouTube fallback.** YouTube embeds only offer coarse playback rates and can't ramp, so ramps are only scheduled while the DJ's engine plays the track. Muted YouTube decks (and listeners without the engine) follow the room's rate in 0.05 steps, with the usual drift correction.

#### Audio engine (web)

YouTube's IFrame players don't expose their audio, so while **DJ Mix is on** (a transition mode, or honored custom transitions in the queue) and the server reports `audioAvailable`, the web client plays the room through a Web Audio engine (`client/systems/audio/`) fed by `GET /api/audio/:videoId`. With DJ Mix off, playback is the plain YouTube embeds. Switching it on mid-track cross-fades from the YouTube audio to the engine (~150 ms) at the room's playhead; once the engine plays a track it keeps it until the track is over, whatever the settings change to.

- Each deck is `source → track level → highpass → lowpass → low/mid/high EQ → gain`, plus sends for *Echo out* and *Reverb wash*; *Vinyl stop* slows the source itself down. Both decks share a limiter, so two loud tracks don't clip. A transition's volume, EQ and filter lanes are sampled onto the AudioParams against the shared clock, so the blend is identical on every client; gapless starts are sample-accurate.
- YouTube's player turns tracks louder than −14 LUFS down (and never boosts quiet ones), but the downloaded audio is not adjusted. Each track's loudness is measured once when it is decoded (`systems/audio/loudness.ts`, ITU-R BS.1770) and the *track level* applies the same cut, so the volume doesn't jump when the engine takes over from YouTube.
- The engine follows the room exactly like the YouTube followers (scheduled starts, the outgoing deck playing until `endsAt`, a drift check with 60 ms tolerance). Both decks are scheduled on one smoothed mapping from server time to the sound card's clock (`systems/audio/steadyClock.ts`), so jitter in clock readings can't pull their beats apart. The YouTube players stay on screen, muted, as followers; the DJ drives the room from the transport bar under the player.
- Per track fallback: if the audio can't be loaded (endpoint disabled, error, decode failure — or on native), that deck plays YouTube audio as before, with volume-only mixing and the DJ leading through the YouTube controls.
- The transition editor can preview a blend locally (`systems/audio/preview.ts`) without touching the room, through the same graph and limiter as the live mix.

#### Track analysis (optional)

The `analysis/` service (FastAPI) downloads a track's audio with **yt-dlp**, decodes it with ffmpeg and analyses it with librosa:

| Result | Used for |
|---|---|
| `audioStart` / `audioEnd` — first/last moment above −45 dB (relative to the peak) | Gapless and crossfades skip leading silence and fade tails; custom cue points are relative to these |
| `bpm` + `beatOffset` — beat tracking, folded into 70–180 BPM | Bar-length transitions, beat grid in the editor, Automix mixing out on a bar line and in on a beat |
| `key` — Krumhansl–Schmuckler profiles over a chromagram | Camelot display, harmonic-match hints, Automix choices |
| `waveform` — peaks + low/high band energy at 10 points/s | The waveform cue editor |

The server analyses the current track and the next 3 queued ones in the background, caches results in Redis (30 days; failures for 1 h), attaches a compact summary to each track in `room_state`, and serves the full result (with waveform) at `GET /api/analysis/:videoId` (`202` while pending). Detected BPM/key never overwrite values the DJ tagged by hand.

**Audio delivery.** The downloaded audio is kept (AAC in an `.m4a` container, transcoded with ffmpeg if YouTube has no m4a stream) in a cache at `AUDIO_CACHE_DIR` (default `/data/audio`, the `analysis_audio` volume in Compose), capped at `AUDIO_CACHE_MAX_MB` (default 2048) with least-recently-used eviction. Each video is downloaded once, for both analysis and playback; a failed download isn't tried again for 10 minutes. The server streams it to the client's Web Audio engine at `GET /api/audio/:videoId` with HTTP Range support (`206`), and every `room_state` carries `audioAvailable` so clients know whether they can use it.

Without `ANALYSIS_SERVICE_URL` the server skips all of this (`/api/audio` answers `503`, `audioAvailable` is `false`) and the app falls back to manual BPM/key tags, chip-based cue points and the YouTube players.

> **Heads-up:** downloading audio from YouTube is against YouTube's Terms of Service, and YouTube often asks datacenter IPs to sign in. Keep `yt-dlp` up to date (rebuild the image), and if downloads fail with a sign-in prompt, save the cookies of a signed-in YouTube account (a spare one: it can get restricted) in Netscape format as `analysis/cookies/cookies.txt`. The next download uses them, with no restart. Treat that file like a password. The Render blueprint doesn't include this service.

| Mode | Behaviour |
|---|---|
| Standard | Next track starts when the current one ends (default) |
| Gapless | Next track is preloaded and switched in with no pause — from the last audible moment of one track straight into the first of the next |
| Crossfade | Equal-power fade over N seconds |
| Automix | Per pair: beat-matches tempos within 12 % (a tempo ramp before the blend), then a long 8-bar blend when the keys (as heard after the ramp) are harmonic, a short 2-bar fade on a key clash or a tempo gap over 12 %, a 4-bar fade otherwise; mixes out on a bar line and in on a beat |

With **Custom transitions** on, a transition set on a queued track overrides the mode for that handoff.

### Roles

| Role   | How it's assigned                          | Powers                                        |
|--------|--------------------------------------------|-----------------------------------------------|
| Owner  | Created the room (permanent)               | Close (delete) the room                       |
| Host   | Owner, else oldest member; auto-reassigned | Fallback recipient of the DJ seat             |
| DJ     | Starts as creator; transferable            | Play / pause / seek / skip, approve DJ requests, curate queue |

Membership is *sanitized* against the actually-connected sockets on every join/leave/disconnect, so ghost users can't hold seats.

---

## 🚀 Getting Started

### Prerequisites

- **Docker** with **Docker Compose**

### Run it

From the project root:

```bash
docker compose up -d --build     # or: make up
```

This builds and starts the whole stack — Redis, Postgres, the track-analysis service, the Node server, and the web client behind nginx. Then open [http://localhost:4021](http://localhost:4021) in your browser.

```bash
make logs          # follow logs        (docker compose logs -f)
make down          # stop everything    (docker compose down)
make ps            # container status   (docker compose ps)
make db-studio     # browse the database in Drizzle Studio (https://local.drizzle.studio)
```

#### Other devices on your LAN

Open **http://musicrooms.local:4021**, not `http://<lan-ip>:4021`. YouTube refuses to play embeds on a page opened by a bare IP address (every video fails with error 150 and gets skipped). The `mdns` service announces `musicrooms.local` on the LAN when the stack boots. `docker compose logs mdns` prints the URL.

- The host firewall must let mDNS in (multicast UDP 5353 to 224.0.0.251). UFW's default rules already allow this; with other firewalls, open it explicitly.
- If a client can't resolve `.local` names (some Android versions), use `http://<lan-ip>.nip.io:4021` instead.
- Change the name with `MDNS_HOSTNAME` in `docker-compose.yml`, or pin the address with `LAN_IP` if the wrong interface is picked.

#### Public access (Cloudflare Tunnel)

To reach your local stack from anywhere over HTTPS, without port forwarding and with a dynamic home IP, use the optional `cloudflared` service. You need a domain on Cloudflare.

1. In the Cloudflare dashboard, go to **Zero Trust → Networks → Tunnels → Create a tunnel** (type *Cloudflared*), and copy the token from the install command.
2. Put it in `./.env` (gitignored): `CLOUDFLARE_TUNNEL_TOKEN=eyJ...`
3. In the tunnel's **Public hostname** tab, add e.g. `musicrooms.example.com` with service **HTTP** → `web:80`.
4. Run `make tunnel` and open `https://musicrooms.example.com`.

nginx in `web` already proxies `/api` and `/socket.io`, so one hostname covers everything. To limit who can open it, add a Cloudflare Access application for that hostname.

### Native mobile apps

The Android/iOS clients are built with Expo from `client/`:

```bash
cd client && npm install
npm run android    # Android emulator/device
npm run ios        # iOS simulator/device
```

> **Connecting from a phone:** on web the client auto-derives the server address from the page URL. For native builds, set `NATIVE_SERVER_IP` in `client/services/socket.ts` to your machine's LAN IP.

### Try it

Open two browser tabs → create a room in one, join it from the other → search for a song (or paste a YouTube link, or a Spotify playlist) → pause, seek, and skip as the DJ and watch the other tab follow.

---

## 📁 Project Structure

```
MusicRooms/
├── analysis/
│   └── main.py                   # FastAPI + yt-dlp + librosa track analysis (BPM, key, silence, waveform) + audio cache
├── server/
│   ├── index.js                  # Express app + Socket.IO bootstrap
│   ├── socket.js                 # Connection auth + event wiring
│   ├── redisClient.js            # Redis (or mock) connection
│   ├── controllers/
│   │   ├── authController.js     # /api/signup, /api/login, /api/me
│   │   └── roomController.js     # Socket event handlers (rooms, DJ, playback, chat)
│   ├── db/                       # Drizzle schema + PostgreSQL pool
│   └── services/
│       ├── analysisService.js    # Analysis service client + Redis cache
│       ├── cinema/               # Cinema mode: Stremio addon client, catalog (Cinemeta/TMDB + torrentio), torrent → HTTP engine
│       ├── mixService.js         # DJ mix settings, transition and mix plan validation
│       ├── roomService.js        # Room state model + Redis persistence
│       ├── searchService.js      # YouTube Music search (ytmusic-api)
│       └── userService.js        # Users, sessions, guest accounts
└── client/
    ├── app/
    │   ├── index.tsx             # Home: auth, room list, create/join
    │   ├── room/[id].tsx         # Room: player, queue, chat, DJ controls
    │   └── auth/                 # Login / signup screens
    ├── components/
    │   ├── DeckStage.tsx         # Two stacked player decks + mix planning
    │   ├── DeckPlayer.tsx        # One deck: sync role + volume ramp
    │   ├── TransportBar.tsx      # Progress bar; DJ play/pause/seek/skip
    │   ├── mix/                  # Mix panel, transition + BPM/key editors
    │   ├── MusicPlayer.tsx       # Platform switch (native ⟷ web player)
    │   └── WebMusicPlayer.tsx    # Web IFrame player + autoplay fallback
    ├── systems/
    │   ├── audio/                # Web Audio engine: decks, automation, buffer cache, preview
    │   ├── cinema/               # Cinema sync (drift nudging, DJ-led play/pause/seek, buffering pauses)
    │   ├── mix/                  # Automation curves, Camelot keys, transition resolver, mix planner
    │   ├── sync/                 # Clock, SyncManager, useSyncPlayer hook
    │   └── registry/             # Live room list manager
    └── services/
        ├── socket.ts             # Shared Socket.IO client + identity
        └── api.ts                # HTTP helper
```

---

## 🔌 Socket API

| Event (client → server) | Payload | Who | Effect |
|---|---|---|---|
| `register_room` | `{ roomId, name, style, settings? }` | anyone | Create a room (creator becomes owner/DJ); `settings` as in `server/services/roomSettings.js`, omitted = the original room |
| `join_room` / `leave_room` | `{ roomId, code? }` | anyone | Enter / exit a room; private rooms need their invite `code` (else `join_denied`) |
| `update_room_settings` | `{ roomId, name?, settings }` | owner | Change the room's name / options |
| `regenerate_invite_code` | `{ roomId }` | owner | New invite code (the old one stops working) |
| `request_dj` | `{ roomId }` | listener | Take a free seat, or ask the current DJ (rooms that allow requests) |
| `approve_dj` / `deny_dj` | `{ roomId, targetUserId }` | DJ | Resolve a seat request (approving gives away your seat) |
| `leave_dj_seat` | `{ roomId }` | DJ | Personal lists: leave the rotation (not as the last DJ) |
| `steal_dj` | `{ roomId }` | listener | Rooms with stealing: try to steal a seat during the current song |
| `list_add` / `list_add_playlist` | `{ roomId, videoId }` / `{ roomId, playlistId }` | room member | Personal lists: add to your own list |
| `list_import` | `{ roomId, listId }` | registered user | Append one of your saved lists |
| `list_remove` / `list_move` / `list_clear` / `list_get` | `{ roomId, uid?, toIndex? }` | room member | Edit / fetch your own list |
| `play_video` | `{ roomId, videoId }` | DJ | Start a track for the room |
| `pause_video` / `resume_video` / `seek_video` | `{ roomId, position, uid? }` | DJ | Control the shared playhead; `uid` (pause and seek) is the track it was meant for, which takes back a mix that is scheduled but not yet audible |
| `video_ended` / `play_next` | `{ roomId }` | DJ | Advance to the next queued track |
| `add_to_queue` | `{ roomId, videoId }` | anyone | Append a track (title auto-resolved) |
| `add_playlist_to_queue` | `{ roomId, playlistId }` | room member | Append up to 100 songs; `playlistId` is a YouTube playlist ID, or `spotify:playlist:<id>` / `spotify:album:<id>` (also in `list_add_playlist`) |
| `remove_from_queue` | `{ roomId, index }` | DJ | Curate the queue |
| `move_in_queue` | `{ roomId, uid, toIndex }` | DJ | Move a queued item (clamped to the queue) |
| `clear_queue` | `{ roomId }` | DJ | Remove every queued item (not the song on deck from a DJ's list) |
| `update_mix_settings` | `{ roomId, settings: { mode, crossfadeSeconds, mixEnabled } }` | DJ | Room-wide transition mode |
| `set_transitions` | `{ roomId, transitions: { [queueUid]: spec or null } }` | DJ | Set / clear custom transitions into queued tracks |
| `set_track_meta` | `{ roomId, uid, bpm?, key? }` | DJ | Tag a queued or current track with BPM / key |
| `plan_mix` | `{ roomId, plan }`, `plan`: `{ id, fromUid, toUid, startedAt, startAt, transition, tempo?, now? }` or null | DJ | Arm the mix into the next queued track; the server starts its tempo ramp and blend (null disarms) |
| `start_transition` | `{ roomId, fromVideoId, startAt, transition }` | DJ | Start a blend right away (installed mobile apps) |
| `message` | `{ roomId, text?, gif?, gifQuery?, image? }` | room member | Room chat; `gif` is a KLIPY result from the picker (only `static.klipy.com` media is accepted); `image` is `{ url, width, height }` from `POST /api/uploads` |
| `react` | `{ roomId, messageId, emoji }` | room member | Toggle your emoji reaction on a message |
| `room_play` | `{ roomId, act, …fields }` | room member | Do something in the room's world style: `feed {x}`, `link {a, b}`, `launch`, `coins`, `plant {plot, seed}`, `water {plot}`, `harvest {plot}`, `confetti`, `flames`, `phones`, `wave`, `light {color}`, `candle {candle, spark}`, `owl`. Never touches playback; see `server/services/roomPlay.js` |
| `set_tempo` | `{ roomId, uid, at, length, rate }` | DJ | Tempo ramp on the current track (installed mobile apps) |
| `cinema_play` | `{ roomId, title, type, imdbId, season?, episode?, poster?, background?, stream: { infoHash, fileIdx?, sources?, filename?, quality? } }` | DJ | Resolve a torrent and put it on screen for the room (paused) |
| `cinema_queue` | same as `cinema_play` | room member | Queue a film / episode (plays at once if the DJ queues into an idle room) |
| `cinema_stop` | `{ roomId }` | DJ | Leave cinema mode |
| `sync_time` | `{}` + ack | anyone | Clock calibration |
| `delete_room` | `{ roomId }` | owner | Close the room for everyone |

Server broadcasts: `room_state` (full room snapshot, incl. `cinemaAvailable`, `settings`, `inviteCode`, `djSeats`, `steal`; never anyone's personal list), `room_play` (`{ act, …fields, userId, username }`, one act in the room's world), `my_list` (`{ roomId, items }`, only to the list's owner), `join_denied` (`{ roomId, reason: 'code_required' | 'bad_code' }`), `cinema_loading` (`{ title, poster }` while a torrent is resolved, then `null`), `room_list_update`, `message` (with an `id` and `reactions`), `message_reactions` (`{ messageId, reactions }`), `chat_history` (to a joiner: the last 100 messages), `dj_request`, `dj_denied`, `room_closed`, `auth_success`.

HTTP endpoints added with room options:
- `POST /api/uploads`: raw image bytes, signed in. PNG, JPEG, GIF or WebP up to 5 MB, recognised by content. Returns `{ url }`, served at `GET /api/uploads/:name`, stored under `UPLOAD_DIR` (a named volume in Docker Compose).
- `GET /api/rooms/code/:code`: resolves an invite code to `{ roomId, name }` (rate limited).
- `GET | POST /api/lists`, `PUT | DELETE /api/lists/:id`: saved song lists (registered accounts).

After pulling this change, run `make db-push` once: it adds the rooms' `settings` and `invite_code` columns and the `saved_lists` table.

Profiles and playlists:
- `PUT /api/me/profile`: `{ bio?, avatarUrl?, bannerUrl?, palette? }` (registered accounts; `null` clears a field). Profiles now also return `bannerUrl` and `palette`.
- `GET /api/users/:id/lists`: a user's saved lists, all of them for the owner and only public ones for anyone else. `POST /api/lists` and `PUT /api/lists/:id` accept `isPublic` (default `false`).

Run `make db-push` once more for `users.banner_url`, `users.profile_palette` and `saved_lists.is_public`.

#### GIFs (KLIPY)

The GIF picker goes through the server (`GET /api/gifs/trending | search | categories`), which holds the KLIPY app key, so set `KLIPY_API_KEY` on the server: in `./.env` for Docker Compose, `server/.env` otherwise (get a key at [partner.klipy.com](https://partner.klipy.com)). Without it the picker says GIFs aren't set up. A key in testing mode allows 100 requests an hour; trending and categories are cached for 10 minutes and searches for an hour to stay well inside that. Sending a GIF reports a share to KLIPY with an anonymous, hashed user id.

### 🎬 Cinema mode

Watch movies and series together, Stremio-style. It is **off by default**: set `CINEMA_ENABLED=true` on the server (`./.env` for Docker Compose, `server/.env` otherwise). Rooms then show a **Cinema** button to the DJ.

**Finding something to watch.** The picker talks to the server, which speaks the [Stremio addon protocol](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md) (`server/services/cinema/stremio.js`):

| Step | Source |
|---|---|
| Search / popular shelf | [Cinemeta](https://v3-cinemeta.strem.io) by default (no key). With `TMDB_API_KEY` (a v3 key or v4 read token from [themoviedb.org](https://www.themoviedb.org/settings/api)), TMDB search and trending, mapped to IMDb ids |
| Details, seasons, episodes | Cinemeta, by IMDb id |
| Streams | torrentio (`CINEMA_STREAM_ADDON`; paste a *configured* torrentio URL to bake in providers, quality filters, etc.) |

Each stream shows its quality, seeders, size, source and a browser-compatibility hint: MP4/WebM play everywhere, H.264 MKV plays in Chrome, Firefox and Android, and HEVC/x265 mostly doesn't play in browsers. On web, the picker shows only browser-friendly streams by default.

**Streaming.** When the DJ picks a stream, the server adds the magnet to an in-process [WebTorrent](https://webtorrent.io) client, waits for the torrent's metadata (up to 60 s), chooses the file (the addon's `fileIdx`, then an `SxxEyy` match, then the largest video), and serves it at `GET /api/cinema/stream/:infoHash/:fileIdx/:name` with Range support. Only the pieces players ask for are downloaded, with the next 16 MiB from each read position prioritised. Every member's `<video>` element streams from the server (a WebView on native). Torrents nobody has read for `CINEMA_IDLE_MINUTES` (30) are dropped and their data deleted, and at most `CINEMA_MAX_TORRENTS` (3) stay active. The magnet is kept in Redis for 24 h, so a dropped torrent is re-added when someone presses play again.

**Sound browsers can't decode.** Many releases carry Dolby (AC-3, E-AC-3, TrueHD) or DTS audio, which browsers drop silently: the picture plays without sound. While a film loads, the server looks at its main soundtrack with `ffprobe`. If browsers can't decode it, web players use `GET /api/cinema/stream/:infoHash/:fileIdx/:name/converted/:audioIdx?t=<seconds>` instead: `ffmpeg` copies the picture untouched and converts only the sound to stereo AAC (`server/services/cinema/audioConverter.js`), and the player feeds it to a `MediaSource` (`client/systems/cinema/convertedStream.ts`). Each viewer has their own conversion, stopped when they leave or jump. The Docker images include ffmpeg; elsewhere install it, or such films stay silent. The mobile app plays the original file.

**Sync.** A film is the room's `currentVideo` with `kind: 'cinema'` and the same timeline fields as a track, so `pause_video` / `resume_video` / `seek_video` and the shared clock work unchanged (`client/systems/cinema/`):

- It arrives **paused**, so everyone can buffer. The DJ presses play on the video when the room is ready.
- The **DJ's player leads.** Play, pause and scrubbing on its controls go to the room. If the DJ's player stalls to buffer for more than 1.5 s, the room pauses for everyone and resumes when the DJ's player plays again.
- **Listeners follow.** Drift under 3 s is absorbed by playing 6 % faster or slower, so you don't see a seek. Beyond that they seek, but never while buffering, because torrent seeks are slow. If the browser blocks autoplay, a *Tap to watch* button rejoins at the room's position.
- When the film ends or the DJ skips, the next queue item plays. *End* leaves cinema mode without advancing.

**Volume and subtitles** are each viewer's own, next to the time readout under the player. The volume is the same personal level as in music rooms, remembered in the browser on web. The subtitle button lists `.srt` / `.vtt` files shipped in the torrent, matched to the file being played, then [OpenSubtitles](https://www.opensubtitles.org) results from its Stremio addon (`CINEMA_SUBTITLES_ADDON`, empty = off), grouped by language with the release closest to the playing file first. The server converts them to WebVTT (`GET /api/cinema/subtitles`, `GET /api/cinema/subtitle/...`). A timing offset fixes out-of-sync files, and the chosen language is picked again automatically for the next film or episode.

**My list.** The bookmark on a stream keeps it on a personal watchlist: that exact release, or that episode of it. The picker's *My list* tab plays or queues it in any room. It is saved to the account (`GET` / `POST` / `DELETE /api/cinema/watchlist`, table `cinema_watchlist`), so guests don't have one.

**Queueing.** Anyone can open the picker and **+ Queue** a film or episode; the DJ also gets **▶ Play now**. Films and songs share one queue. A queued film's torrent is resolved when it comes up, while the room shows the loading banner, so consecutive episodes play back to back. A film that won't load (no peers within 60 s) is skipped with a notice in the chat. DJ mix transitions and preloading stop at a film: there is nothing to crossfade into.

> **Heads-up:** BitTorrent uploads while it downloads, and what you stream may be copyrighted where you live. You are responsible for what your server fetches. Keep `CINEMA_ENABLED` off on public deployments unless you mean it. All the `CINEMA_*` settings are listed in `server/.env.example`.

---

## 🚢 Deployment

The production setup runs entirely on free tiers:

| Piece | Where | Notes |
|---|---|---|
| Web client | **Cloudflare Pages** | Static Expo export, unlimited bandwidth |
| Node server | **Render** (or Koyeb / an Oracle Cloud VM) | One Docker service from `server/Dockerfile` |
| Postgres | **Neon** | 0.5 GB, scales to zero when idle |
| Redis | **Upstash** | 10k commands/day, TLS (`rediss://`) |

Pick the same region for all three backends (e.g. Frankfurt / `eu-central-1`).

### 1. Neon (Postgres)

1. Create a project and copy the **pooled** connection string (host contains `-pooler`, keep `?sslmode=require`).
2. Create the schema from your machine:
   ```bash
   cd server && npm install
   DATABASE_URL='postgresql://...neon.tech/neondb?sslmode=require' npm run db:push
   ```

### 2. Upstash (Redis)

Create a Redis database and copy its TLS URL: `rediss://default:<password>@<host>.upstash.io:6379`.

### 3. Backend

**Render:** New → Blueprint → select this repo. [`render.yaml`](render.yaml) defines the service; fill in `DATABASE_URL`, `REDIS_URL` and `CORS_ORIGIN` (your Pages URL, e.g. `https://musicrooms.pages.dev`) when prompted. Free instances sleep after 15 min without traffic, so the first request afterwards takes ~1 min.

**Koyeb:** create a Web Service from this repo with builder *Dockerfile*, work directory `server`, port `3000`, health check `/api/health`, and the same three env vars plus `NODE_ENV=production`. The free instance doesn't sleep.

**Oracle Cloud / any VM:** clone the repo, copy `server/.env.example` to `server/.env`, fill in the URLs, then:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
Put TLS in front of port 3000 (Caddy, nginx, or a Cloudflare Tunnel) — the Pages site is HTTPS, so the API must be too.

Keep a **single** backend instance: Socket.IO broadcasts are in-memory, so scaling out would need `@socket.io/redis-adapter`.

### 4. Cloudflare Pages (web client)

Connect the repo in Cloudflare Pages with:

| Setting | Value |
|---|---|
| Root directory | `client` |
| Build command | `npx expo export -p web` |
| Output directory | `dist` |
| Env vars | `EXPO_PUBLIC_SERVER_URL=https://<your-backend-host>`, `NODE_VERSION=20` |

`EXPO_PUBLIC_SERVER_URL` is baked in at build time, so redeploy Pages if the backend URL changes. [`client/public/_redirects`](client/public/_redirects) maps deep links like `/room/<id>` to their pre-rendered pages.

### Self-contained alternative

`docker compose up -d --build` still runs everything (Redis, Postgres, server, nginx web client) on one host, with the web client on port `4021`.

---

## 🛠 Tech Stack

**Client:** Expo / React Native, expo-router, NativeWind (Tailwind), socket.io-client, react-native-youtube-iframe (native), react-youtube (web)

**Server:** Node.js, Express, Socket.IO, Redis (ioredis), PostgreSQL (Drizzle ORM), bcryptjs, [ytmusic-api](https://github.com/zS1L3NT/ts-npm-ytmusic-api), [WebTorrent](https://webtorrent.io) (Cinema mode)

**Analysis (optional):** Python, FastAPI, [yt-dlp](https://github.com/yt-dlp/yt-dlp), ffmpeg, [librosa](https://librosa.org)

---

## 📄 License

ISC
