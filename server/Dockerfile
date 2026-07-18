FROM node:20-alpine

ENV NODE_ENV=production
WORKDIR /usr/src/app

# Copy dependency files first to leverage Docker layer caching
COPY ["package.json", "package-lock.json*", "./"]

# Use ci for deterministic production builds
RUN npm ci --omit=dev --silent && npm cache clean --force

# Copy the rest of the server code
COPY . .

EXPOSE 3000

# Drop privileges
RUN chown -R node /usr/src/app
USER node

# Assuming 'npm start' runs 'node index.js'
CMD ["npm", "start"]
