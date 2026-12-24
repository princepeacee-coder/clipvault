# ClipVault

Download public Facebook and X videos as MP4 (with sound) or MP3, and save WhatsApp video uploads.

## Run locally

Needs Node 22+, `ffmpeg` and `yt-dlp` (`pip install "yt-dlp[default,curl-cffi]"`).

```bash
npm install
npm run build
npm start        # http://localhost:3002
npm test
```

For UI work, run `npm start` and `npm run dev` side by side.

## Deploy on Railway

Connect this GitHub repository as a service. `railway.json` builds the `Dockerfile` (which installs FFmpeg and yt-dlp) and checks `/api/health`. No variables or database are required. Settings are listed in `.env.example`.

Downloaded files are temporary: they are removed after 24 hours, and on each redeploy.

## Limits and safety

- Only public posts. No logins or cookies. Only download what you have permission to save.
- WhatsApp has no public video links, so it is upload only.
- A quality is offered only if the source has it. Nothing is upscaled.
- Only Facebook and X hosts are accepted, and yt-dlp's generic extractor is disabled, so the server cannot be used to fetch arbitrary addresses.
- Uploads are read with FFmpeg restricted to local video containers.
