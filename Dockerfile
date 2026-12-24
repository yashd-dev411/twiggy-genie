# Twiggy Genie — web app + commerce API + MCP server in one image.
# The single-file web bundle is served by the same Node process that exposes
# /api/* and /mcp, so there is no CORS or second service to deploy.
# Node 22 ships the built-in node:sqlite module used for persistence.
FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

# Web app dependencies (dev deps are needed to build and to run tsx).
COPY package.json package-lock.json ./
RUN npm ci

# Server dependencies (MCP SDK + zod).
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci

# Build the app, then bring in the source and server (node_modules excluded by .dockerignore).
COPY . .
RUN npm run build

ENV PORT=8787 \
    HOST=0.0.0.0 \
    TWIGGY_DB_FILE=/data/twiggy.db
VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "server/index.ts"]
