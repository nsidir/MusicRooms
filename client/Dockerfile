# Stage 1: Build the Expo web app
FROM node:20-alpine AS builder
WORKDIR /app
COPY ["package.json", "package-lock.json*", "./"]
RUN npm ci --silent
COPY . .
RUN npx expo export --platform web

# Stage 2: Serve with Nginx
FROM nginx:alpine
# Copy the built assets from Stage 1
COPY --from=builder /app/dist /var/www/musicrooms

# Copy the Docker-specific nginx config
COPY nginx.docker.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
