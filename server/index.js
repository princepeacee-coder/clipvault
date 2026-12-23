import express from 'express';
import { createReadStream, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, mapClip } from './db.js';
import {
  downloadVideo,
  inspectVideoUrl,
  parseSupportedUrl,
  slugify,
} from './media.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..');
const DOWNLOADS_DIR = process.env.CLIPVAULT_DOWNLOADS_DIR || join(ROOT_DIR, 'downloads');
const THUMBS_DIR = process.env.CLIPVAULT_THUMBS_DIR || join(ROOT_DIR, 'thumbnails');
const DIST_DIR = join(ROOT_DIR, 'dist');
mkdirSync(DOWNLOADS_DIR, { recursive: true });
mkdirSync(THUMBS_DIR, { recursive: true });

const app = express();
const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || '0.0.0.0';

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  const row = db.prepare('SELECT COUNT(*) AS count FROM clips').get();
  res.json({ ok: true, clips: row?.count ?? 0 });
});

// Proxy preview thumbnails cleanly so hotlink restrictions don't break previews
app.get('/api/thumbnail-proxy', async (req, res) => {
  const raw = String(req.query?.url || '');
  if (!/^https?:\/\//i.test(raw)) {
    return res.status(400).end();
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(raw, { signal: controller.signal });
    clearTimeout(timer);
    if (!upstream.ok) return res.status(404).end();
    const ct = upstream.headers.get('content-type') || 'image/jpeg';
    if (!ct.startsWith('image/')) return res.status(400).end();
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch {
    return res.status(502).end();
  }
});

app.use('/api/thumbnails', express.static(THUMBS_DIR, { maxAge: '7d' }));

// Inspect an X or Facebook URL before downloading
app.post('/api/inspect', async (req, res) => {
  const parsed = parseSupportedUrl(req.body?.url);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  try {
    const info = await inspectVideoUrl(parsed.url, parsed.platform);
    return res.json({ video: info });
  } catch (err) {
    return res.status(422).json({ error: err.message });
  }
});

// Download video or audio and persist to SQLite library
app.post('/api/download', async (req, res) => {
  const parsed = parseSupportedUrl(req.body?.url);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const qualityId = String(req.body?.qualityId || 'best');
  try {
    const meta = req.body?.meta?.title
      ? req.body.meta
      : await inspectVideoUrl(parsed.url, parsed.platform);

    const saved = await downloadVideo({
      url: parsed.url,
      platform: parsed.platform,
      qualityId,
      downloadsDir: DOWNLOADS_DIR,
      thumbsDir: THUMBS_DIR,
      meta,
    });

    const result = db
      .prepare(
        `INSERT INTO clips (
          platform, source_url, title, author, duration_sec, quality_label,
          file_name, file_size, mime_type, is_audio, thumbnail_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        parsed.platform,
        parsed.url,
        String(meta.title || `${parsed.platform.toUpperCase()} Video`).slice(0, 180),
        String(meta.author || '').slice(0, 80),
        typeof meta.durationSec === 'number' ? meta.durationSec : null,
        saved.qualityLabel,
        saved.fileName,
        saved.fileSize,
        saved.mimeType,
        saved.isAudio ? 1 : 0,
        saved.thumbnailUrl
      );

    const row = db.prepare('SELECT * FROM clips WHERE id = ?').get(Number(result.lastInsertRowid));
    return res.status(201).json({ clip: mapClip(row) });
  } catch (err) {
    return res.status(422).json({ error: err.message });
  }
});

// List saved clips with search & platform filter
app.get('/api/clips', (req, res) => {
  const platform = String(req.query?.platform || 'all').toLowerCase();
  const q = String(req.query?.q || '').trim().toLowerCase();

  let rows = db.prepare('SELECT * FROM clips ORDER BY id DESC').all();
  if (platform === 'x' || platform === 'facebook') {
    rows = rows.filter((r) => r.platform === platform);
  }
  if (q) {
    rows = rows.filter((r) =>
      `${r.title} ${r.author} ${r.source_url} ${r.quality_label}`.toLowerCase().includes(q)
    );
  }

  const totalSize = rows.reduce((sum, r) => sum + (r.file_size || 0), 0);
  res.json({ clips: rows.map(mapClip), totalSize });
});

// Stream saved clip with HTTP Range support for smooth in-app playback
app.get('/api/clips/:id/stream', (req, res) => {
  const row = db.prepare('SELECT * FROM clips WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Clip not found.' });

  const filePath = join(DOWNLOADS_DIR, basename(row.file_name));
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Media file missing on disk.' });

  const stat = statSync(filePath);
  const range = req.headers.range;
  res.setHeader('Content-Type', row.mime_type || 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
    if (Number.isNaN(start) || start >= stat.size || end >= stat.size) {
      return res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', end - start + 1);
    return createReadStream(filePath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', stat.size);
  return createReadStream(filePath).pipe(res);
});

// Download saved clip as an attachment
app.get('/api/clips/:id/download', (req, res) => {
  const row = db.prepare('SELECT * FROM clips WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Clip not found.' });

  const filePath = join(DOWNLOADS_DIR, basename(row.file_name));
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Media file missing on disk.' });

  const ext = row.is_audio ? 'm4a' : 'mp4';
  const downloadName = `${slugify(row.title, 'clip')}.${ext}`;
  return res.download(filePath, downloadName);
});

// Delete clip from DB and disk
app.delete('/api/clips/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM clips WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Clip not found.' });

  const filePath = join(DOWNLOADS_DIR, basename(row.file_name));
  if (existsSync(filePath)) {
    try {
      unlinkSync(filePath);
    } catch {
      // ignore
    }
  }
  if (row.thumbnail_url?.startsWith('/api/thumbnails/')) {
    const thumbFile = basename(row.thumbnail_url);
    const thumbPath = join(THUMBS_DIR, thumbFile);
    if (existsSync(thumbPath)) {
      try {
        unlinkSync(thumbPath);
      } catch {
        // ignore
      }
    }
  }

  db.prepare('DELETE FROM clips WHERE id = ?').run(id);
  return res.json({ ok: true });
});

if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      return res.sendFile(join(DIST_DIR, 'index.html'));
    }
    return next();
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err, _req, res, _next) => {
  console.error('[clipvault] Server error:', err);
  res.status(500).json({ error: 'Unexpected server error.' });
});

app.listen(PORT, HOST, () => {
  console.log(`ClipVault server running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
