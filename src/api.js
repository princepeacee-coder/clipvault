async function req(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Request failed. Please try again.');
  }
  return data;
}

export const api = {
  inspect: (url) => req('/api/inspect', { method: 'POST', body: { url } }),
  download: (url, qualityId, meta) =>
    req('/api/download', { method: 'POST', body: { url, qualityId, meta } }),
  getClips: ({ platform = 'all', q = '' } = {}) => {
    const params = new URLSearchParams();
    if (platform && platform !== 'all') params.set('platform', platform);
    if (q.trim()) params.set('q', q.trim());
    const qs = params.toString();
    return req(`/api/clips${qs ? `?${qs}` : ''}`);
  },
  deleteClip: (id) => req(`/api/clips/${id}`, { method: 'DELETE' }),
};

export function detectPlatform(rawUrl) {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    if (
      ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'vxtwitter.com', 'fxtwitter.com'].includes(
        host
      )
    ) {
      return 'x';
    }
    if (['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'www.fb.watch'].includes(host)) {
      return 'facebook';
    }
  } catch {
    return null;
  }
  return null;
}

export function formatDuration(sec) {
  if (typeof sec !== 'number' || Number.isNaN(sec) || sec <= 0) return '—';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(val >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function thumbnailSrc(url) {
  if (!url) return '';
  if (url.startsWith('/api/')) return url;
  return `/api/thumbnail-proxy?url=${encodeURIComponent(url)}`;
}
