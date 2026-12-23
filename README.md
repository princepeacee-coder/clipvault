# Mazi vault 

Save, organize, play, and download publicly accessible videos from **X (`x.com` / `twitter.com`)** and **Facebook (`facebook.com` / `fb.watch`)**.

## Stack
- **Frontend:** React + Vite + Vanilla CSS
- **Backend:** Node.js 22 + Express
- **Media Engine:** `yt-dlp` + `ffmpeg` (invoked safely via `execFile` with hostname allowlist)
- **Database:** SQLite via `node:sqlite` (WAL mode)

## Local Development
Requires Node 22+, `yt-dlp`, and `ffmpeg`:
```bash
npm install
npm run build
npm start
```
Runs at `http://localhost:3002`.

## Deploying

mazivault stores your SQLite library, saved videos, and cached thumbnails inside `/data`. Attach a **persistent volume** mounted at `/data`.

### Railway (lowest starting cost)
1. Push this repository to GitHub.
2. Create a new Railway project from the repo (`railway.json` configures the Dockerfile build and `/api/health` check).
3. Attach a **Volume** mounted at `/data` and redeploy.

### Render (one-click blueprint)
1. Push this repository to GitHub.
2. On [Render](https://render.com), choose **New → Blueprint** and select the repo.
3. Render reads `render.yaml`, builds `Dockerfile` (with `yt-dlp` + `ffmpeg`), attaches a 5 GB persistent disk at `/data`, and checks `/api/health`.

### Docker
```bash
docker build -t clipvault .
docker run -d -p 3002:3002 -v clipvault-data:/data --name clipvault clipvault
```

*Note: maziVault supports publicly accessible posts only. Private, deleted, or login-gated videos cannot be saved.*
