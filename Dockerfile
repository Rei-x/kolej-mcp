# The same base, by digest, in every server: they share one copy on disk.
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS base
WORKDIR /app

FROM base AS build
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile --production --ignore-scripts
COPY src ./src
RUN bun build src/server.ts --target bun --outfile dist/server.js

# One file with the server and all it imports. Files read at run time, if you
# add any, have to be copied here as well.
FROM base
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /app/dist/server.js ./

USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["bun", "server.js"]
