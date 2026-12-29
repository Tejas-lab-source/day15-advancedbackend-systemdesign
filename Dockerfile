# One image for both Node.js services (ingest and simulator). docker-compose.yml picks the command.
FROM node:26.15.1-alpine3.25 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run typecheck && npm run build

FROM node:26.15.1-alpine3.25
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
# Node.js runs TypeScript files directly, so the backend needs no build step
COPY shared ./shared
COPY ingest ./ingest
COPY simulator ./simulator
COPY scripts ./scripts
COPY tests ./tests
COPY --from=build /app/dashboard/dist ./dashboard/dist
RUN mkdir /data && chown node:node /data
USER node
