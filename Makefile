.PHONY: install dev server client search build

# Install dependencies for all apps
install:
	cd server && npm install
	cd client && npm install
	cd search && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

# Run server + search + web client together (Ctrl+C stops all)
dev:
	$(MAKE) -j3 server search client

server:
	cd server && npm run dev

search:
	cd search && .venv/bin/uvicorn main:app --port 8001 --reload

client:
	cd client && npm run web

# Production build of the web client -> client/dist (serve with nginx)
build:
	cd client && npx expo export --platform web
