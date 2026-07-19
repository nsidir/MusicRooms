# Deploying MusicRooms to a VPS

This guide targets a fresh Ubuntu/Debian VPS reachable at a **static IP** over plain HTTP.
When you later buy a domain, the [HTTPS section](#switching-to-https-later) upgrades the same setup with two commands — no code changes.

Architecture on the VPS:

```
Browser ──► nginx :80 ──┬── static files  (client/dist → /var/www/musicrooms)
                        ├── /api/*       ──► Node :3000 (localhost only)
                        └── /socket.io/* ──► Node :3000 (websockets)
Node ──► Redis :6379 (localhost only)
Node ──► Python search sidecar :8001 (localhost only, ytmusicapi)
```

Everything is same-origin, so no CORS or mixed-content issues now or after HTTPS.

---

## 1. Install system packages

```bash
sudo apt update
sudo apt install -y nginx redis-server git curl python3-venv

# Node.js 20 LTS (or newer)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

## 2. Harden Redis

Edit `/etc/redis/redis.conf`:

```
bind 127.0.0.1 -::1        # never expose Redis publicly (usually the default)
appendonly yes             # persist rooms/accounts across restarts
```

```bash
sudo systemctl restart redis-server
```

## 3. Get the code and build

```bash
sudo git clone <your-repo-url> /opt/musicrooms
cd /opt/musicrooms
make install

# Server config
cp server/.env.example server/.env
# defaults are fine: PORT=3000, REDIS_URL=redis://localhost:6379

# Build the static web client
make build

# Publish it to the web root
sudo mkdir -p /var/www/musicrooms
sudo cp -r client/dist/* /var/www/musicrooms/
```

## 4. Run the server under systemd

```bash
sudo useradd -r -s /usr/sbin/nologin musicrooms
sudo chown -R musicrooms:musicrooms /opt/musicrooms

sudo cp deploy/musicrooms.service /etc/systemd/system/
sudo cp deploy/musicrooms-search.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now musicrooms-search musicrooms

# Verify
systemctl status musicrooms musicrooms-search
curl http://127.0.0.1:3000/api/health                # → {"ok":true}
curl "http://127.0.0.1:3000/api/search?q=daft+punk"  # → {"results":[...]}
```

Logs: `journalctl -u musicrooms -f` (and `-u musicrooms-search` for the search sidecar)

## 5. Configure nginx

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/musicrooms
sudo ln -s /etc/nginx/sites-available/musicrooms /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

## 6. Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'   # 80 now, 443 later
sudo ufw enable
```

**Done.** Open `http://YOUR_STATIC_IP` in a browser — create a room in one tab, join from another device, and playback should sync.

---

## Updating a running deployment

```bash
cd /opt/musicrooms
sudo -u musicrooms git pull
make install                       # only needed if dependencies changed
make build
sudo cp -r client/dist/* /var/www/musicrooms/
sudo systemctl restart musicrooms musicrooms-search
```

---

## Switching to HTTPS later

Once you point a domain at your IP:

```bash
sudo sed -i 's/server_name _;/server_name yourdomain.com;/' /etc/nginx/sites-available/musicrooms
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

certbot rewrites the nginx config for TLS and sets up auto-renewal. Because the client uses same-origin URLs, nothing in the app needs to change — `wss://` and `https://` just work.

---

## Native mobile apps against the VPS

Web clients auto-detect the server. For Android/iOS builds, bake the server URL in at build time:

```bash
cd client
EXPO_PUBLIC_SERVER_URL=http://YOUR_STATIC_IP npx expo run:android
```

(Use `https://yourdomain.com` once you have TLS. Note that production Android builds block cleartext HTTP by default — for serious mobile distribution, get the domain + HTTPS first.)

---

## Notes & current limitations

- **Auth tokens don't expire** for registered accounts; guests (and their usernames) expire after 7 days.
- **Rate limits**: 30 auth attempts per IP per 15 minutes (tune in `server/index.js`).
- **Scaling**: single Node process. If you ever need more, Socket.IO's Redis adapter is the path — but one process handles a lot of rooms.
- `server/.env` is intentionally not in git — only `.env.example` is.
