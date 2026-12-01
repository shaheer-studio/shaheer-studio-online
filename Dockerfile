# Dockerfile — Shaheer Studio Online (Node.js + Express).
#
# Used by hosts that deploy from a Dockerfile (EthioDeploy uses it when
# present, otherwise it auto-detects Node from package.json). The app is
# stateless except for the database: in production it must run with a
# DATABASE_URL (hosted Postgres) — the local SQLite file is dev-only and
# is NOT used in the image (data/ is excluded by .dockerignore).
#
# Build:  docker build -t shaheer-studio-online .
# Run:    docker run -p 3000:3000 \
#           -e NODE_ENV=production -e SESSION_SECRET=<random-hex> \
#           -e BASE_URL=https://<your-host-url> -e OWNER_PIN=<pin> \
#           -e DATABASE_URL=<postgres-connection-string> \
#           shaheer-studio-online
FROM node:24-slim

WORKDIR /app

# Install dependencies first (cached layer): package-lock.json pins them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy the app (public/, server.js, src/). .dockerignore keeps out
# node_modules, data/, .git and .env.
COPY . .

# The free tier has 256 MB of RAM: cap the Node heap so the process
# cannot grow past the container (default heap would be ~2 GB).
ENV NODE_OPTIONS=--max-old-space-size=192

# Informational only — the app listens on $PORT (default 3000).
EXPOSE 3000

CMD ["node", "server.js"]
