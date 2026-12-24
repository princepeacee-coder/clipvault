import { createApp } from './app.js';
import { run } from './media.js';

for (const [cmd, flag] of [['ffmpeg', '-version'], ['ffprobe', '-version'], [process.env.YTDLP_PATH || 'yt-dlp', '--version']]) {
  await run(cmd, [flag]).catch(() => console.error(`[clipvault] ${cmd} is not installed; downloads will fail.`));
}

const port = Number(process.env.PORT || 3002);
const server = createApp().listen(port, process.env.HOST || '0.0.0.0', () => console.log(`ClipVault listening on ${port}`));
server.requestTimeout = 15 * 60_000; // slow phone uploads
