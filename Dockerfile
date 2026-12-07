FROM node:22-bookworm-slim

# Build tools in case better-sqlite3 compiles from source on ARM
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/liftlog.db

EXPOSE 3000

CMD ["node", "server/index.js"]
