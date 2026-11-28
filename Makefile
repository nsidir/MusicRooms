.PHONY: up down restart build logs ps db-push tunnel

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
