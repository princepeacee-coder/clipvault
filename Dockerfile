FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app

# FFmpeg merges and converts; yt-dlp reads public Facebook and X posts.
# yt-dlp is left unpinned on purpose: the platforms change often, so every deploy takes the newest release.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/ytdlp \
    && /opt/ytdlp/bin/pip install --no-cache-dir "yt-dlp[default,curl-cffi]"

ENV NODE_ENV=production
ENV PORT=3002
ENV YTDLP_PATH=/opt/ytdlp/bin/yt-dlp
ENV CLIPVAULT_DATA_DIR=/app/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY server ./server
RUN mkdir -p data && chown node:node data
USER node

EXPOSE 3002
CMD ["node", "server/index.js"]
