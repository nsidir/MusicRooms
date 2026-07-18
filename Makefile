.PHONY: install dev server client build

# Install dependencies for both apps
install:
	cd server && npm install
	cd client && npm install

# Run server + web client together (Ctrl+C stops both)
dev:
	$(MAKE) -j2 server client

server:
	cd server && npm run dev

client:
	cd client && npm run web

# Production build of the web client -> client/dist (serve with nginx)
build:
	cd client && npx expo export --platform web
