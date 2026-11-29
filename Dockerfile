# syntax=docker/dockerfile:1
# check=skip=SecretsUsedInArgOrEnv
#
# The Elsewhere host image. Bun runtime, the workspace installed from the lockfile, and the host
# started from source (Bun runs TypeScript directly). Every package comes from public npm:
#
#   docker build -t elsewhere-host .
#
# Runtime config is the environment (.env.example).

FROM oven/bun:1.4 AS install
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/game/package.json packages/game/
COPY packages/player/package.json packages/player/
COPY packages/screen/package.json packages/screen/
COPY apps/host/package.json apps/host/
COPY apps/dm/package.json apps/dm/
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production

FROM oven/bun:1.4-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
# The install stage holds the manifests and every node_modules tree (Bun's isolated layout: the
# store under node_modules/.bun, and each workspace's own symlinks into it). Then the sources.
COPY --from=install /app ./
COPY tsconfig.base.json ./
COPY packages/game/src ./packages/game/src
COPY packages/player/data ./packages/player/data
COPY packages/player/src ./packages/player/src
COPY packages/screen/src ./packages/screen/src
COPY apps/host/src ./apps/host/src
COPY apps/dm/src ./apps/dm/src
# Non-root. The host key lives on a volume at /data when ELSEWHERE_HOST_KEY_PEM is not set. (The
# path variable below is not a secret, whatever the linter thinks of the word "KEY".)
RUN mkdir -p /data && chown bun:bun /data
USER bun
VOLUME ["/data"]
ENV ELSEWHERE_SSH_HOST=0.0.0.0 \
    ELSEWHERE_SSH_PORT=2222 \
    ELSEWHERE_HOST_KEY_PATH=/data/host_key
EXPOSE 2222
# The same image runs the DM: compose.yaml starts it with `bun run apps/dm/src/main.ts`.
CMD ["bun", "run", "apps/host/src/main.ts"]
