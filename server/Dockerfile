FROM node:20-alpine

ENV NODE_ENV=production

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