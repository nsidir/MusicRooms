.PHONY: up down restart build logs ps

# Build and start the whole local stack (Redis, Postgres, server, web) in the background
up:
	docker compose up -d --build

down:
	docker compose down

restart:
	docker compose restart

build:
	docker compose build

logs:
	docker compose logs -f

ps:
	docker compose ps
