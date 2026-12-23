import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const X_HOSTS = new Set([
  'x.com',
  'www.x.com',
  'mobile.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  'vxtwitter.com',
  'fxtwitter.com',
]);

const FB_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'www.fb.watch',
]);

export function parseSupportedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { error: 'Please paste a valid web link starting with https://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { error: 'Only http and https links are supported.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (X_HOSTS.has(host)) {
    return { url: parsed.toString(), platform: 'x' };
  }
  if (FB_HOSTS.has(host)) {
    return { url: parsed.toString(), platform: 'facebook' };
  }
  return {
    error: 'Please paste a video link from X (x.com / twitter.com) or Facebook (facebook.com / fb.watch).',
  };
}

export function friendlyYtDlpError(stderr = '', message = '') {
  const text = `${stderr}\n${message}`.toLowerCase();
  if (text.includes('login') || text.includes('registered users') || text.includes('private') || text.includes('sign in')) {
    return 'This post appears to be private or requires signing in. ClipVault can only save publicly accessible videos.';
  }
  if (text.includes('no video could be found') || text.includes('no video formats')) {
    return 'No downloadable video was found at this link. Make sure the post contains a video (not just an image or text).';
  }
  if (text.includes('nsfw') || text.includes('age-restricted')) {
    return 'This video is age-restricted and cannot be accessed without logging in.';
  }
  if (text.includes('404') || text.includes('not found') || text.includes('does not exist') || text.includes('unavailable')) {
    return 'That post could not be found or may have been deleted.';
  }
  if (text.includes('rate limit') || text.includes('429')) {
    return 'The platform is temporarily rate-limiting requests. Please wait a moment and try again.';
  }
  if (text.includes('timed out') || text.includes('etimedout')) {
    return 'Fetching the video took too long. Please try again.';
  }
  if (text.includes('enoent')) {
    return 'yt-dlp is not available on the server.';
  }
  return 'Could not extract video from that link. Confirm it is a public X or Facebook video post and try again.';
}

export function slugify(text, fallback = 'clip') {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function build quality options export async function inspectVideoUrlexport function buildQualityOptions(formats = []) {
  const heights = new Set();

  for (const f of formats) {
    if (
      f &&
      f.vcodec &&
      f.vcodec !== 'none' &&
      typeof f.height === 'number' &&
      f.height >= 144
    ) {
      heights.add(f.height);
    }
  }

  const options = [
    {
      id: 'best',
      label: 'Best Quality',
      detail: 'Highest available quality',
      isAudio: false,
      height: null,
    },
  ];

  const sorted = [...heights].sort((a, b) => b - a);

  for (const height of sorted) {
    options.push({
      id: `h${height}`,
      label: `${height}p (MP4)`,
      detail: 'Video with audio',
      isAudio: false,
      height,
    });
  }

  options.push({
    id: 'audio',
    label: 'Audio Only (M4A)',
    detail: 'Download sound only',
    isAudio: true,
    height: null,
  });

  return options;
}

function getFormatSelector(qualityId) {
  if (qualityId === 'audio') {
    return {
      format: 'bestaudio/best',
      label: 'Audio M4A',
      isAudio: true,
      ext: 'm4a',
    };
  }

  const match = /^h(\d+)$/.exec(qualityId);

  if (match) {
    const height = Number(match[1]);

    return {
      format:
        `bestvideo[height<=${height}]+bestaudio/` +
        `best[height<=${height}][acodec!=none]`,
      label: `${height}p MP4`,
      isAudio: false,
      ext: 'mp4',
    };
  }

  return {
    format: 'bestvideo+bestaudio/best[acodec!=none]',
    label: 'Best MP4',
    isAudio: false,
    ext: 'mp4',
  };
}
  const heights = new Set();
  for (const f of formats) {
    if (f && f.vcodec && f.vcodec !== 'none' && typeof f.height === 'number' && f.height >= 240) {
      heights.add(f.height);
    }
  }

  const options = [
    {
      id: 'best',
      label: 'Best Quality (MP4)',
      detail: 'Highest available resolution with audio',
      isAudio: false,
      height: null,
    },
  ];

  const targets = [1080, 720, 480, 360];
  for (const target of targets) {
    const exactOrClose = [...heights].find((h) => h >= target - 80 && h <= target + 80);
    if (exactOrClose) {
      options.push({
        id: `h${target}`,
        label: `${target}p (MP4)`,
        detail: target >= 1080 ? 'Full HD video + audio' : target >= 720 ? 'HD video + audio' : 'Smaller file size',
        isAudio: false,
        height: target,
      });
    }
  }

  options.push({
    id: 'audio',
    label: 'Audio Only (M4A)',
    detail: 'Extract just the soundtrack',
    isAudio: true,
    height: null,
  });

  return options;
}

function getFormatSelector(qualityId) {
  switch (qualityId) {
    case 'h1080':
      return {
        format: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]/best',
        label: '1080p MP4',
        isAudio: false,
        ext: 'mp4',
      };
    case 'h720':
      return {
        format: 'bestvideo[height<=720]+bestaudio/best[height<=720]/best',
        label: '720p MP4',
        isAudio: false,
        ext: 'mp4',
      };
    case 'h480':
      return {
        format: 'bestvideo[height<=480]+bestaudio/best[height<=480]/best',
        label: '480p MP4',
        isAudio: false,
        ext: 'mp4',
      };
    case 'h360':
      return {
        format: 'bestvideo[height<=360]+bestaudio/best[height<=360]/best',
        label: '360p MP4',
        isAudio: false,
        ext: 'mp4',
      };
    case 'audio':
      return {
        format: 'bestaudio/best',
        label: 'Audio M4A',
        isAudio: true,
        ext: 'm4a',
      };
    default:
      return {
        format: 'bestvideo+bestaudio/best',
        label: 'Best MP4',
        isAudio: false,
        ext: 'mp4',
      };
  }
}

export async function inspectVideoUrl(url, platform) {
  const args = [
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--socket-timeout',
    '20',
    url,
  ];

  let stdout;
  try {
    const result = await execFileAsync('yt-dlp', args, {
      timeout: 45000,
      maxBuffer: 15 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (err) {
    throw new Error(friendlyYtDlpError(err.stderr, err.message));
  }

  let info;
  try {
    info = JSON.parse(stdout);
  } catch {
    throw new Error('Could not read video details from the response.');
  }

  // If a post has multiple media entries, grab the first video entry
  const entry = Array.isArray(info?.entries) && info.entries.length > 0 ? info.entries[0] : info;
  const formats = Array.isArray(entry?.formats) ? entry.formats : [];
  if (!formats.length && !entry?.url) {
    throw new Error('No downloadable video was found at this link.');
  }

  return {
    platform,
    sourceUrl: url,
    title: String(entry.title || entry.description || `${platform.toUpperCase()} Video`).slice(0, 180),
    author: String(entry.uploader || entry.uploader_id || entry.channel || '').slice(0, 80),
    durationSec: typeof entry.duration === 'number' ? entry.duration : null,
    thumbnailUrl: String(entry.thumbnail || ''),
    qualities: buildQualityOptions(formats),
  };
}

export async function cacheThumbnail(remoteUrl, thumbsDir, stem) {
  if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(remoteUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const ct = res.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return '';
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return '';
    const file = `${stem}.${ext}`;
    writeFileSync(join(thumbsDir, file), buf);
    return `/api/thumbnails/${file}`;
  } catch {
    return '';
  }
}

export async function downloadVideo({ url, platform, qualityId, downloadsDir, thumbsDir, meta }) {
  const selector = getFormatSelector(qualityId);
  const token = randomBytes(4).toString('hex');
  const stem = `${platform}-${slugify(meta?.title)}-${token}`;
  const outputTemplate = join(downloadsDir, `${stem}.%(ext)s`);

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--socket-timeout',
    '25',
    '-f',
    selector.format,
    '-o',
    outputTemplate,
  ];

  if (selector.isAudio) {
    args.push('-x', '--audio-format', 'm4a');
  } else {
    args.push('--merge-output-format', 'mp4');
  }

  args.push(url);

  try {
    await execFileAsync('yt-dlp', args, {
      timeout: 180000,
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (err) {
    throw new Error(friendlyYtDlpError(err.stderr, err.message));
  }

  // Locate the produced file matching our unique stem
  const match = readdirSync(downloadsDir)
  .find((f) => f === `${stem}.${selector.ext}`);
  if (!match) {
    throw new Error('Download finished, but the saved file could not be located.');
  }

  const fullPath = join(downloadsDir, match);
  if (!existsSync(fullPath)) {
    throw new Error('Saved file is missing on disk.');
  }
  const size = statSync(fullPath).size;
  const cachedThumb = await cacheThumbnail(meta?.thumbnailUrl, thumbsDir, stem);

  return {
    fileName: match,
    fileSize: size,
    mimeType: selector.isAudio ? 'audio/mp4' : 'video/mp4',
    qualityLabel: selector.label,
    isAudio: selector.isAudio,
    thumbnailUrl: cachedThumb || meta?.thumbnailUrl || '',
  };
}
