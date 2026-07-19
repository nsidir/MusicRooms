# 🎧 MusicRooms

**Listen to YouTube together, in perfect sync.**

MusicRooms is a real-time social listening app. Anyone can create a room, share the link, and listen to YouTube tracks with friends — everyone hears the same thing at the same moment. One person holds the **DJ seat** and controls playback; everyone else stays in sync automatically and can chat and add tracks to the shared queue.

Built with **React Native (Expo)** on the client — so it runs on **web, iOS, and Android** from one codebase — and a **Node.js + Socket.IO + Redis** backend.

---

## ✨ Features

- **Rooms** — create public rooms, browse the live room list with listener counts, join with one tap.
- **Synchronized playback** — everyone's player follows the DJ within ~1 second, with automatic drift correction.
- **The DJ seat** — one DJ at a time controls play, pause, seek, and skip. Listeners can request the seat; the current DJ approves or denies. If the DJ leaves, the seat automatically passes to another member.
- **Shared queue** — anyone in the room can queue tracks (resolved to real YouTube titles); the DJ can skip and remove. When a track ends, the next one auto-plays for everyone.
- **Track search** — type a song name to search YouTube Music (via [ytmusicapi](https://github.com/sigma67/ytmusicapi)) and add results to the queue with one tap — no need to leave the app to find a link.
- **Live chat** — per-room chat with join/leave and now-playing notices.
- **Accounts & guests** — sign up with a password or jump in as a guest with just a nickname. Sessions persist across restarts.
- **Ownership** — the room's creator is its owner and can close the room for everyone.

---

## 🏗 Architecture

```
┌─────────────────────┐        Socket.IO         ┌──────────────────┐
│  Expo Client        │ ⟷ room state, chat,     │  Node.js Server  │
│  (web / iOS /       │    playback commands,    │  Express +       │
│   Android)          │    time sync             │  Socket.IO       │
│                     │                          │        │         │
│  YouTube IFrame     │  HTTP: /api/*            │        ▼         │
│  player             │ ───────────────────────▶ │      Redis       │
└─────────────────────┘                          └────────┬─────────┘
                                                          │ /api/search
                                                          ▼
                                                 ┌──────────────────┐
                                                 │  Python sidecar  │
                                                 │  ytmusicapi      │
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

- **Node.js** ≥ 18 (uses built-in `fetch`)
- **Python** ≥ 3.9 with `venv` (for the YouTube Music search service)
- **Redis** running locally (or set `USE_MOCK_REDIS=true` to use an in-memory mock)
- **npm**

### Quick start (Makefile)

```bash
make install       # install server + client dependencies and the search service venv
make dev           # run server, search service, and web client together (Ctrl+C stops all)
```

Configure `server/.env` first:

```
PORT=3000
REDIS_URL=redis://localhost:6379
```

### Quick start (Docker)

If you have Docker and Docker Compose installed, you can spin up the entire stack (Redis, Node Server, and Web Client in Nginx) with a single command from the project root:

```bash
docker compose up --build
```

Once the containers are built and running, open [http://localhost](http://localhost) in your browser.

- **To run in the background (detached mode):**
  ```bash
  docker compose up -d --build
  ```
- **To stop the containers:**
  ```bash
  docker compose down
  ```
- **To view logs:**
  ```bash
  docker compose logs -f
  ```

### Running the pieces individually

```bash
make server        # server only  (cd server && npm run dev)
make search        # search service only (uvicorn on :8001)
make client        # web client only (cd client && npm run web)

cd client
npm run android    # Android emulator/device
npm run ios        # iOS simulator/device
```

> **Connecting from a phone:** on web the client auto-derives the server address from the page URL. For native builds, set `NATIVE_SERVER_IP` in `client/services/socket.ts` to your machine's LAN IP.

### Try it

Open two browser tabs → create a room in one, join it from the other → paste any YouTube link → pause, seek, and skip as the DJ and watch the other tab follow.

---

## 📁 Project Structure

```
MusicRooms/
├── server/
│   ├── index.js                  # Express app + Socket.IO bootstrap
│   ├── socket.js                 # Connection auth + event wiring
│   ├── redisClient.js            # Redis (or mock) connection
│   ├── controllers/
│   │   ├── authController.js     # /api/signup, /api/login, /api/me
│   │   └── roomController.js     # Socket event handlers (rooms, DJ, playback, chat)
│   └── services/
│       ├── roomService.js        # Room state model + Redis persistence
│       └── userService.js        # Users, sessions, guest accounts
└── client/
    ├── app/
    │   ├── index.tsx             # Home: auth, room list, create/join
    │   ├── room/[id].tsx         # Room: player, queue, chat, DJ controls
    │   └── auth/                 # Login / signup screens
    ├── components/
    │   ├── MusicPlayer.tsx       # Platform switch (native ⟷ web player)
    │   └── WebMusicPlayer.tsx    # Web IFrame player + autoplay fallback
    ├── systems/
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
| `register_room` | `{ roomId, name, style }` | anyone | Create a room (creator becomes owner/DJ) |
| `join_room` / `leave_room` | `{ roomId }` | anyone | Enter / exit a room |
| `request_dj` | `{ roomId }` | listener | Ask the current DJ for the seat |
| `approve_dj` / `deny_dj` | `{ roomId, targetUserId }` | DJ | Resolve a seat request |
| `play_video` | `{ roomId, videoId }` | DJ | Start a track for the room |
| `pause_video` / `resume_video` / `seek_video` | `{ roomId, position }` | DJ | Control the shared playhead |
| `video_ended` / `play_next` | `{ roomId }` | DJ | Advance to the next queued track |
| `add_to_queue` | `{ roomId, videoId }` | anyone | Append a track (title auto-resolved) |
| `remove_from_queue` | `{ roomId, index }` | DJ | Curate the queue |
| `message` | `{ roomId, text }` | anyone | Room chat |
| `sync_time` | `{}` + ack | anyone | Clock calibration |
| `delete_room` | `{ roomId }` | owner | Close the room for everyone |

Server broadcasts: `room_state` (full room snapshot), `room_list_update`, `message`, `dj_request`, `dj_denied`, `room_closed`, `auth_success`.

---

## 🚢 Deployment

- **Deployment (Manual):** See **[DEPLOY.md](DEPLOY.md)** for a complete guide (nginx + systemd + Redis, HTTP on a bare IP now, two-command HTTPS upgrade once you have a domain). Ready-made configs live in [`deploy/`](deploy/).
- **Docker Compose Deployment:** For a containerized deployment, run:
  ```bash
  docker compose up -d --build
  ```
  This will build and run all services (Redis, Node Server, Nginx Web Client). Ensure port `80` is open on your host to route web traffic.

---

## 🛠 Tech Stack

**Client:** Expo / React Native, expo-router, NativeWind (Tailwind), socket.io-client, react-native-youtube-iframe (native), react-youtube (web)

**Server:** Node.js, Express, Socket.IO, Redis (ioredis), bcryptjs

---

## 📄 License

ISC
