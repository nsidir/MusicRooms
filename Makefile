.PHONY: up down restart build logs ps db-push db-studio tunnel

# Build and start the whole local stack (Redis, Postgres, server, web) in the background
up:
	docker compose up -d --build

# Same as `up`, plus the Cloudflare Tunnel (needs CLOUDFLARE_TUNNEL_TOKEN in ./.env)
tunnel:
	docker compose --profile tunnel up -d --build

down:
	docker compose --profile tunnel down

restart:
	docker compose restart

build:
	docker compose build

logs:
	docker compose logs -f

ps:
	docker compose ps

# Create / update the PostgreSQL tables from server/db/schema.js (drizzle-kit push).
# Run after the first `make up`, and again whenever the schema changes.
db-push:
	docker compose exec server npm run db:push

# Browse the local database's tables and rows in Drizzle Studio (https://local.drizzle.studio).
# Runs on the host against the db container's published port; needs `make up` first.
# DATABASE_URL is set here so a server/.env pointing at another database is never used.
db-studio:
	cd server && DATABASE_URL=postgresql://postgres:password@localhost:5432/musicrooms-db npx drizzle-kit studio
