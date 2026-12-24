async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('Could not reach ClipVault. Check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status}).`), { status: res.status });
  return data;
}

const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  health: () => request('/api/health'),
  inspect: (url) => request('/api/inspect', json({ url })),
  createJob: (inspectId, choice) => request('/api/jobs', json({ inspectId, choice })),
  job: (id) => request(`/api/jobs/${id}`),
  remove: (id) => request(`/api/jobs/${id}`, { method: 'DELETE' }),
  // XMLHttpRequest, because fetch cannot report upload progress.
  upload: (file, format, onProgress) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/uploads?format=${format}&name=${encodeURIComponent(file.name)}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
        if (xhr.status < 300) resolve(data);
        else reject(new Error(data.error || `Upload failed (${xhr.status}).`));
      };
      xhr.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again.'));
      xhr.send(file);
    }),
};

export const fileUrl = (id) => `/api/jobs/${id}/file`;

export function formatDuration(seconds) {
  if (!seconds) return null;
  const s = Math.round(seconds);
  const pad = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function formatBytes(bytes) {
  if (!bytes) return '';
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function detectPlatform(value) {
  if (/(^|\/\/|\.)(x|twitter|vxtwitter|fxtwitter)\.com\//i.test(value)) return 'x';
  if (/(^|\/\/|\.)(facebook\.com|fb\.watch)\//i.test(value)) return 'facebook';
  return null;
}
