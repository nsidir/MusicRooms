# Debian (glibc), not Alpine: WebTorrent's native modules segfault on musl,
# and webtorrent 3 needs Node 22+
FROM node:22-slim

ENV NODE_ENV=production

# ffmpeg converts film sound browsers can't decode (services/cinema/audioConverter.js)
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

# Install production dependencies first for Docker layer caching
COPY package.json package-lock.json ./

RUN npm ci --omit=dev --silent \
    && npm cache clean --force

# Copy application source
COPY . .

# Run as non-root user
RUN chown -R node:node /usr/src/app

USER node

EXPOSE 3000

CMD ["npm", "start"]