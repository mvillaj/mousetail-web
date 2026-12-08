# syntax=docker/dockerfile:1

FROM node:22-slim AS build
WORKDIR /app

# Corepack fetches the pnpm version pinned by packageManager in package.json.
RUN corepack enable pnpm

# Manifests first so `pnpm install` is cached until a dependency actually changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
RUN pnpm install --frozen-lockfile

COPY . .

# Vite inlines the publishable key at build time, so it MUST be a build arg; `fly secrets set` can't reach the bundle.
ARG VITE_CLERK_PUBLISHABLE_KEY
RUN test -n "$VITE_CLERK_PUBLISHABLE_KEY" || { \
      echo ""; \
      echo "ERROR: VITE_CLERK_PUBLISHABLE_KEY build arg is required."; \
      echo "  fly deploy --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_live_..."; \
      echo ""; \
      exit 1; \
    }
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY
# .git is not in the build context, so the commit comes in as a build arg; empty is allowed.
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA
RUN pnpm build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Without Litestream, the Fly volume is the only copy of the brew log.
ARG LITESTREAM_VERSION=0.5.19
ARG TARGETARCH
# 0.5 release assets name amd64 as x86_64.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates wget \
 && ARCH="$( [ "$TARGETARCH" = amd64 ] && echo x86_64 || echo "$TARGETARCH" )" \
 && wget -q "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-${ARCH}.deb" -O /tmp/litestream.deb \
 && dpkg -i /tmp/litestream.deb \
 && rm /tmp/litestream.deb \
 && apt-get purge -y wget \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

# tsx runs TypeScript at runtime, so the sources and full node_modules (with pnpm's linked stores) must ship.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/packages ./packages
COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 4000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
