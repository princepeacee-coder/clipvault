// Only these exact hosts are ever handed to yt-dlp or followed on redirect.
const X_HOSTS = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'vxtwitter.com', 'fxtwitter.com']);
const FB_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'www.fb.watch']);
const MEDIA_HOST_SUFFIXES = ['.twimg.com', '.fbcdn.net'];

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function parseVideoUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!text) throw new UserError('Paste a Facebook or X video link first.');
  if (text.length > 2048) throw new UserError('That link is too long.');
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    throw new UserError('That is not a valid link.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UserError('Only web links (https://) are supported.');
  if (url.username || url.password || url.port) throw new UserError('Links with a username, password or port are not allowed.');

  const host = url.hostname.toLowerCase();
  url.protocol = 'https:';
  url.hash = '';
  if (X_HOSTS.has(host)) {
    if (!/\/status(es)?\/\d+/.test(url.pathname)) throw new UserError('Use the link to a single X post (it contains /status/).');
    url.hostname = 'x.com';
    return { url: url.toString(), platform: 'x' };
  }
  if (FB_HOSTS.has(host)) {
    if (url.pathname === '/') throw new UserError('Use the link to a single Facebook video or reel.');
    return { url: url.toString(), platform: 'facebook' };
  }
  throw new UserError('Only Facebook and X (Twitter) links are supported. For WhatsApp, upload the video file instead.');
}

/** True for https URLs on the platforms' own media CDNs. */
export function isMediaUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.port && !url.username && MEDIA_HOST_SUFFIXES.some((s) => url.hostname.endsWith(s));
  } catch {
    return false;
  }
}

/** Facebook share and fb.watch links redirect to the real video. Follow them, staying on Facebook. */
export async function resolveShortLink(target, fetchImpl = fetch) {
  let current = new URL(target.url);
  const isShort = (u) => u.hostname.endsWith('fb.watch') || u.pathname.startsWith('/share/');
  for (let hop = 0; hop < 5 && target.platform === 'facebook' && isShort(current); hop++) {
    const res = await fetchImpl(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'facebookexternalhit/1.1' },
    }).catch(() => null);
    const location = res?.headers.get('location');
    if (!location) break;
    let next = new URL(location, current);
    // A login wall carries the real destination in ?next=
    if (next.pathname.startsWith('/login') && next.searchParams.get('next')) next = new URL(next.searchParams.get('next'), next);
    current = new URL(parseVideoUrl(next.toString()).url);
  }
  return { ...target, url: current.toString() };
}
