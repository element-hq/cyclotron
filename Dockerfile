# Playground UI + tap in one image: build the React shell, serve it with the tap.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm install
COPY web .
RUN npm run build

FROM node:22-bookworm-slim
# Links the ghcr package to the repo, so its collaborators can pull it.
LABEL org.opencontainers.image.source="https://github.com/element-hq/cyclotron"
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY tap ./tap
COPY clients ./clients
COPY --from=web /web/dist ./web/dist
EXPOSE 8080 8081 8082 8083 8448
CMD ["node", "tap/tap.mjs"]
