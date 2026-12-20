# syntax=docker/dockerfile:1

FROM node:22-slim AS build
WORKDIR /app

# Corepack fetches the pnpm version pinned by packageManager in package.json.
RUN corepack enable pnpm

# Manifests first so `pnpm install` is cached until a dependency actually changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/fellow-es1/package.json packages/fellow-es1/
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
# From the release's checksums.txt. A version bump MUST update both.
ARG LITESTREAM_SHA256_X86_64=e4c559b13bee2e722e4acb7e18f2c967f73463c1675ae3a77ec8d85fdf0f21d8
ARG LITESTREAM_SHA256_ARM64=f208c711a68452076b3c48a842db02b637b4843fb1b38ba7204ce586782f9d5c
ARG TARGETARCH
# 0.5 release assets name amd64 as x86_64.
# GitHub redirects release downloads to its CDN; --proto keeps every hop on HTTPS.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && case "$TARGETARCH" in \
      amd64) ARCH=x86_64 SHA256="$LITESTREAM_SHA256_X86_64" ;; \
      arm64) ARCH=arm64 SHA256="$LITESTREAM_SHA256_ARM64" ;; \
      *) echo "No Litestream checksum for TARGETARCH=$TARGETARCH" >&2; exit 1 ;; \
    esac \
 && curl --proto '=https' --tlsv1.2 -fsSL "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-${ARCH}.deb" -o /tmp/litestream.deb \
 && echo "$SHA256  /tmp/litestream.deb" | sha256sum -c - \
 && dpkg -i /tmp/litestream.deb \
 && rm /tmp/litestream.deb \
 && apt-get purge -y curl \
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
