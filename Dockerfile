# Production image: API + Socket.io + built React client (same origin; used by Coolify and Fly.io)
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
COPY bots/package.json bots/

# The build needs dev dependencies even if the host passes NODE_ENV=production as a build arg
RUN npm ci --include=dev

COPY shared ./shared
COPY server ./server
COPY client ./client

RUN npm run build

FROM node:20-alpine AS run
WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY server/package.json server/

RUN npm ci --omit=dev -w server

COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/client/dist ./client/dist
COPY shared ./shared

ENV PORT=8080
EXPOSE 8080

# Uses $PORT because the host may override it
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["npm", "run", "start", "-w", "server"]
