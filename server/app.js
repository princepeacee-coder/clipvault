import express from 'express';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { assertCapacity, fileExists, getJob, jobDir, newId, publicJob, removeJob, startJob } from './jobs.js';
import { download, friendlyError, grabFrame, inspect, render } from './media.js';
import { isMediaUrl, parseVideoUrl, resolveShortLink, UserError } from './url.js';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB || 200) * 1024 * 1024;
const INSPECT_TTL = 20 * 60_000;
const inspections = new Map();

function rateLimit(max, windowMs = 10 * 60_000) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, _res, next) => {
    const ip = req.headers['x-real-ip'] || req.ip;
    hits.set(ip, (hits.get(ip) || 0) + 1);
    next(hits.get(ip) > max ? new UserError('Too many requests. Wait a few minutes and try again.', 429) : undefined);
  };
}

function findInspection(id) {
  const found = inspections.get(String(id));
  if (!found || Date.now() - found.at > INSPECT_TTL) throw new UserError('This preview expired. Press Inspect Video again.', 410);
  return found;
}

function findJob(id) {
  const job = getJob(id);
  if (!job) throw new UserError('That file has expired or was deleted.', 404);
  return job;
}

export function safeFileName(title, ext) {
  const stem = String(title || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${stem || 'video'}.${ext}`;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN' });
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, maxUploadMb: MAX_UPLOAD_BYTES / 1024 / 1024 }));

  app.post('/api/inspect', rateLimit(30), async (req, res) => {
    const target = await resolveShortLink(parseVideoUrl(req.body?.url));
    let result;
    try {
      result = await inspect(target);
    } catch (err) {
      console.error('[inspect]', err.message, err.stderr || '');
      throw new UserError(friendlyError(err), 422);
    }
    for (const [key, value] of inspections) if (Date.now() - value.at > INSPECT_TTL) inspections.delete(key);
    if (inspections.size >= 200) inspections.delete(inspections.keys().next().value);
    const id = newId();
    inspections.set(id, { ...result, at: Date.now() });
    res.json({
      id,
      platform: result.platform,
      title: result.title,
      duration: result.duration,
      thumbnail: result.thumbnailUrl || result.frameSource ? `/api/inspect/${id}/thumbnail` : null,
      hasAudio: Boolean(result.audioId),
      qualities: result.qualities.map(({ id, label, width, height }) => ({ id, label, width, height })),
    });
  });

  app.get('/api/inspect/:id/thumbnail', async (req, res) => {
    const { thumbnailUrl, frameSource } = findInspection(req.params.id);
    if (!isMediaUrl(thumbnailUrl)) {
      const frame = frameSource && (await grabFrame(frameSource).catch(() => null));
      return frame?.length ? res.type('image/jpeg').send(frame) : res.sendStatus(404);
    }
    const upstream = await fetch(thumbnailUrl, { redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const type = upstream?.headers.get('content-type') || '';
    if (!upstream?.ok || !/^image\/(jpeg|png|webp)/.test(type)) return res.sendStatus(404);
    res.type(type).send(Buffer.from(await upstream.arrayBuffer()));
  });

  app.post('/api/jobs', rateLimit(30), (req, res) => {
    const inspected = findInspection(req.body?.inspectId);
    const choice = String(req.body?.choice);
    if (choice === 'mp3' ? !inspected.audioId : !inspected.qualities.some((q) => q.id === choice)) {
      throw new UserError('That quality is not available for this video.', 422);
    }
    const id = newId();
    const job = startJob({
      id,
      title: inspected.title,
      platform: inspected.platform,
      choice,
      work: (onProgress) => download({ inspected, choice, dir: jobDir(id), onProgress }),
    });
    res.status(202).json(publicJob(job));
  });

  // WhatsApp upload: the request body is the file itself, streamed straight to disk.
  app.post('/api/uploads', rateLimit(20), async (req, res) => {
    const format = req.query.format === 'mp3' ? 'mp3' : 'mp4';
    const tooBig = new UserError(`Videos up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB can be uploaded.`, 413);
    if (!req.is('application/octet-stream')) throw new UserError('Send the video file as application/octet-stream.', 415);
    if (Number(req.headers['content-length']) > MAX_UPLOAD_BYTES) throw tooBig;
    assertCapacity();

    const id = newId();
    const dir = jobDir(id);
    const source = join(dir, 'upload.bin');
    mkdirSync(dir, { recursive: true });
    let received = 0;
    const limit = new Transform({
      transform(chunk, _enc, done) {
        received += chunk.length;
        done(received > MAX_UPLOAD_BYTES ? tooBig : null, chunk);
      },
    });
    try {
      await pipeline(req, limit, createWriteStream(source));
      if (!received) throw new UserError('That file is empty.');
      const title = String(req.query.name || 'WhatsApp video').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 120);
      const job = startJob({
        id,
        title,
        platform: 'whatsapp',
        choice: format,
        work: async (onProgress) => {
          onProgress('converting', 5);
          let result;
          try {
            result = await render({ videoPath: source, audioPath: source, dir, format, onPercent: (p) => onProgress('converting', 5 + p * 0.94) });
          } catch (err) {
            if (err instanceof UserError) throw err;
            throw new UserError('That file is not a readable video. Upload an MP4, 3GP, MOV, WEBM, MKV or AVI file.');
          }
          await rm(source, { force: true });
          return result;
        },
      });
      res.status(202).json(publicJob(job));
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      throw err;
    }
  });

  app.get('/api/jobs/:id', (req, res) => res.json(publicJob(findJob(req.params.id))));

  app.get('/api/jobs/:id/file', (req, res, next) => {
    const job = findJob(req.params.id);
    if (job.status !== 'done' || !fileExists(job)) throw new UserError('That file is not ready.', 409);
    const ext = job.choice === 'mp3' ? 'mp3' : 'mp4';
    const suffix = /^\d+$/.test(job.choice) ? `-${job.choice}p` : '';
    const name = safeFileName(`${job.title.slice(0, 50)}${suffix}`, ext);
    res.type(ext === 'mp3' ? 'audio/mpeg' : 'video/mp4');
    if (req.query.inline) return res.sendFile(job.path, { dotfiles: 'allow', cacheControl: false }, (e) => e && !res.headersSent && next(e));
    res.download(job.path, name, { dotfiles: 'allow', cacheControl: false }, (e) => e && !res.headersSent && next(e));
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const job = findJob(req.params.id);
    if (job.status !== 'done' && job.status !== 'error') throw new UserError('Wait for it to finish first.', 409);
    removeJob(job.id);
    res.json({ ok: true });
  });

  app.use('/api', () => { throw new UserError('Not found.', 404); });

  if (existsSync(DIST)) {
    app.use(express.static(DIST));
    app.get('/{*path}', (_req, res) => res.sendFile(join(DIST, 'index.html')));
  }

  app.use((err, req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500 && !(err instanceof UserError)) console.error(err);
    if (res.headersSent) return res.end();
    // Drain a rejected upload so the browser can read the reason.
    req.resume();
    res.status(status).json({ error: err instanceof UserError ? err.message : status === 400 ? 'Bad request.' : 'Something went wrong on the server.' });
  });

  return app;
}
