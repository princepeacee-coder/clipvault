import { spawn } from 'node:child_process';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMediaUrl, UserError } from './url.js';

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const YTDLP_BASE = ['--ignore-config', '--no-warnings', '--socket-timeout', '20',
  // No "generic" extractor: yt-dlp can never be pointed at an arbitrary server.
  '--use-extractors', 'facebook.*,twitter.*'];
export const MAX_DURATION = Number(process.env.MAX_DURATION_SECONDS || 3600);
export const MAX_FILE_BYTES = Number(process.env.MAX_FILE_MB || 500) * 1024 * 1024;
const TIERS = [144, 240, 360, 480, 720, 1080, 1440, 2160];

/** Run a program (never through a shell) and stream its output lines. */
export function run(cmd, args, { timeout = 60_000, onLine, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    const bytes = [];
    let stderr = '';
    let pending = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', (chunk) => {
      if (binary) return bytes.push(chunk);
      if (!onLine) {
        stdout += chunk;
        if (stdout.length > 30e6) child.kill('SIGKILL');
        return;
      }
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8000); });
    child.on('error', (err) => { clearTimeout(timer); reject(Object.assign(err, { stderr })); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve(binary ? Buffer.concat(bytes) : stdout);
      reject(Object.assign(new Error(signal ? 'timed out' : `exit ${code}`), { stderr }));
    });
  });
}

export function friendlyError(err) {
  if (err instanceof UserError) return err.message;
  const text = `${err?.stderr || ''} ${err?.message || ''}`.toLowerCase();
  if (err?.code === 'ENOENT') return 'The server is missing yt-dlp or FFmpeg.';
  if (/no video could be found|no video found|no video formats/.test(text)) return 'No public video was found at this link. It may be private, need a login, or contain no video.';
  if (/private|log ?in|sign in|registered users|nsfw|age-restricted|--cookies/.test(text)) return 'This video is private or restricted. Only public videos can be downloaded.';
  if (/404|not found|unavailable|does not exist|deleted|suspended/.test(text)) return 'That post was not found. It may have been deleted.';
  if (/429|rate.?limit/.test(text)) return 'The platform is rate-limiting us. Wait a minute and try again.';
  if (/timed out|timeout/.test(text)) return 'This took too long. Please try again.';
  if (/unsupported url|no suitable extractor/.test(text)) return 'That link does not lead to a supported video.';
  if (/no space left/.test(text)) return 'The server is out of storage. Try again later.';
  return 'The video could not be processed. Check that the link is a public video and try again.';
}

/** ffprobe a local file or an https media URL. Protocols and containers are restricted on purpose. */
export async function probe(input) {
  const remote = input.startsWith('https://');
  const out = await run('ffprobe', [
    '-v', 'error',
    '-protocol_whitelist', remote ? 'https,tls,tcp' : 'file',
    ...(remote ? [] : ['-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mp3']),
    '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt:stream_disposition=attached_pic:format=duration',
    '-of', 'json', input,
  ], { timeout: 30_000 });
  const data = JSON.parse(out);
  const video = data.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = data.streams?.find((s) => s.codec_type === 'audio');
  return { video, audio, duration: Number(data.format?.duration) || null };
}

/** "1080p" means the short side, so vertical videos are labelled correctly. */
export function tierOf(width, height) {
  const side = Math.min(width || height, height || width);
  return TIERS.find((t) => Math.abs(side - t) <= t * 0.08) ?? side;
}

/**
 * Turn described formats into one choice per resolution.
 * Each format: { id, video, audio, tier, width, height, h264, progressive }
 */
export function buildQualities(formats) {
  const audioOnly = formats.filter((f) => f.audio && !f.video).at(-1); // yt-dlp lists worst first
  const muxed = formats.filter((f) => f.audio && f.video).at(-1);
  const audioSource = audioOnly || muxed;
  const score = (f) => (f.h264 ? 4 : 0) + (f.audio ? 2 : 0) + (f.progressive ? 1 : 0);
  const best = new Map();
  for (const f of formats) {
    if (!f.video || !f.tier) continue;
    const held = best.get(f.tier);
    if (!held || score(f) >= score(held)) best.set(f.tier, f);
  }
  const qualities = [...best.values()].sort((a, b) => b.tier - a.tier).map((f) => ({
    id: String(f.tier),
    label: `${f.tier}p`,
    width: f.width,
    height: f.height,
    videoId: f.id,
    audioId: f.audio ? null : audioSource?.id ?? null,
  }));
  return { qualities, audioId: audioSource?.id ?? null };
}

async function describeFormat(f) {
  const isVideo = f.vcodec !== 'none' && !/^(mhtml|images)/.test(f.protocol || f.ext || '');
  const d = {
    id: f.format_id,
    video: isVideo,
    audio: f.acodec && f.acodec !== 'none' ? true : f.vcodec === 'none',
    width: f.width || null,
    height: f.height || null,
    h264: /^(avc|h264)/.test(f.vcodec || ''),
    url: f.url,
    progressive: /^https?$/.test(f.protocol || ''),
  };
  // Progressive files often come with unknown size, codec or sound. Read the real values.
  const unknown = isVideo && d.progressive && (!f.vcodec || !f.acodec || !d.height);
  if (unknown && isMediaUrl(f.url)) {
    try {
      const real = await probe(f.url);
      d.video = Boolean(real.video);
      d.audio = Boolean(real.audio);
      d.width = real.video?.width ?? d.width;
      d.height = real.video?.height ?? d.height;
      d.h264 = real.video?.codec_name === 'h264';
    } catch {
      return null; // unreadable: do not offer it
    }
  }
  if (d.video) d.tier = tierOf(d.width, d.height) || null;
  return d;
}

export async function inspect({ url, platform }) {
  const stdout = await run(YTDLP, [...YTDLP_BASE, '--dump-single-json', '--no-playlist', '--', url], { timeout: 60_000 });
  const data = JSON.parse(stdout);
  const info = data.entries?.length ? data.entries.find((e) => e?.formats?.length) : data;
  if (!info?.formats?.length) throw new UserError('No downloadable video was found at this link.', 422);
  if (info.is_live) throw new UserError('Live broadcasts cannot be downloaded.', 422);
  if (info.duration > MAX_DURATION) throw new UserError(`Videos longer than ${Math.round(MAX_DURATION / 60)} minutes are not supported.`, 422);

  const described = (await Promise.all(info.formats.slice(0, 40).map(describeFormat))).filter(Boolean);
  const { qualities, audioId } = buildQualities(described);
  if (!qualities.length) throw new UserError('No downloadable video was found at this link.', 422);
  return {
    platform,
    info,
    title: String(info.title || `${platform} video`).slice(0, 200),
    duration: info.duration || null,
    thumbnailUrl: isMediaUrl(info.thumbnail) ? info.thumbnail : null,
    // Some posts publish no thumbnail; a frame of the video stands in.
    frameSource: described.find((d) => d.video && d.progressive && isMediaUrl(d.url))?.url ?? null,
    qualities,
    audioId,
  };
}

/** One JPEG frame from a video on the platform's CDN. */
export async function grabFrame(url) {
  const chunks = await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'https,tls,tcp', '-ss', '1', '-i', url,
    '-frames:v', '1', '-vf', 'scale=640:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1',
  ], { timeout: 20_000, binary: true });
  return chunks;
}

async function fetchStream(infoPath, formatId, dir, name, onPercent) {
  await run(YTDLP, [
    ...YTDLP_BASE, '--load-info-json', infoPath, '-f', formatId,
    '--max-filesize', String(MAX_FILE_BYTES),
    '--newline', '--progress', '--progress-template', 'download:PCT %(progress._percent_str)s',
    '-o', join(dir, `${name}.%(ext)s`),
  ], {
    timeout: 15 * 60_000,
    onLine: (line) => {
      const match = /PCT\s+([\d.]+)%/.exec(line);
      if (match) onPercent(Number(match[1]));
    },
  });
  const file = (await readdir(dir)).find((f) => f.startsWith(`${name}.`) && !f.endsWith('.part'));
  if (!file) throw new UserError('The video is too large to download.', 422);
  return join(dir, file);
}

async function ffmpeg(args, duration, onPercent) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...args], {
    timeout: 30 * 60_000,
    onLine: (line) => {
      const match = /^out_time_us=(\d+)/.exec(line);
      if (match && duration) onPercent(Math.min(100, (Number(match[1]) / 1e6 / duration) * 100));
    },
  });
}

const input = (path) => ['-protocol_whitelist', 'file', '-i', path];

/**
 * Produce the final file: an H.264/AAC MP4 (merging streams if needed) or an MP3.
 * audioPath may equal videoPath when the source already carries sound.
 */
export async function render({ videoPath, audioPath, dir, format, onPercent }) {
  const source = await probe(videoPath);
  const sound = audioPath === videoPath ? source : audioPath ? await probe(audioPath) : null;
  const duration = source.duration || sound?.duration;
  if (duration > MAX_DURATION) throw new UserError(`Videos longer than ${Math.round(MAX_DURATION / 60)} minutes are not supported.`, 422);
  const out = join(dir, `output.${format}`);

  if (format === 'mp3') {
    if (!sound?.audio) throw new UserError('This video has no sound, so there is no MP3 to make.', 422);
    await ffmpeg([...input(audioPath), '-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-q:a', '2', out], duration, onPercent);
  } else {
    if (!source.video) throw new UserError('That file has no video in it.', 422);
    const separate = Boolean(sound?.audio) && audioPath !== videoPath;
    const copyVideo = source.video.codec_name === 'h264' && source.video.pix_fmt === 'yuv420p';
    await ffmpeg([
      ...input(videoPath), ...(separate ? input(audioPath) : []),
      '-map', '0:V:0',
      ...(sound?.audio ? ['-map', `${separate ? 1 : 0}:a:0`] : []),
      ...(copyVideo ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-threads', '2']),
      ...(sound?.audio ? ['-c:a', ...(sound.audio.codec_name === 'aac' ? ['copy'] : ['aac', '-b:a', '160k'])] : []),
      '-movflags', '+faststart', out,
    ], duration, onPercent);
  }

  // Never hand out a file that is missing what was promised.
  const result = await probe(out);
  if (sound?.audio && !result.audio) throw new Error('sound missing from output');
  if (format === 'mp4' && !result.video) throw new Error('video missing from output');
  return {
    path: out,
    size: (await stat(out)).size,
    width: result.video?.width ?? null,
    height: result.video?.height ?? null,
    hasAudio: Boolean(result.audio),
    duration: result.duration,
  };
}

/** Download the chosen streams of an inspected post and render them. */
export async function download({ inspected, choice, dir, onProgress }) {
  const format = choice === 'mp3' ? 'mp3' : 'mp4';
  const quality = inspected.qualities.find((q) => q.id === choice);
  const videoId = format === 'mp3' ? inspected.audioId : quality?.videoId;
  if (!videoId) throw new UserError(format === 'mp3' ? 'This video has no sound, so there is no MP3 to make.' : 'That quality is not available.', 422);
  const audioId = format === 'mp3' ? null : quality.audioId;

  const infoPath = join(dir, 'info.json');
  await writeFile(infoPath, JSON.stringify(inspected.info));
  const share = audioId ? 40 : 80;
  onProgress('downloading', 1);
  const videoPath = await fetchStream(infoPath, videoId, dir, 'video', (p) => onProgress('downloading', (p / 100) * share));
  const audioPath = audioId
    ? await fetchStream(infoPath, audioId, dir, 'audio', (p) => onProgress('downloading', share + (p / 100) * share))
    : videoPath;
  const stage = format === 'mp3' ? 'converting' : 'merging';
  onProgress(stage, 80);
  const result = await render({ videoPath, audioPath, dir, format, onPercent: (p) => onProgress(stage, 80 + p * 0.19) });
  await Promise.all([infoPath, videoPath, audioPath].map((p) => rm(p, { force: true })));
  return result;
}
