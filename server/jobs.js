import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { friendlyError } from './media.js';
import { UserError } from './url.js';

export const DATA_DIR = resolve(process.env.CLIPVAULT_DATA_DIR || 'data');
const FILES_DIR = join(DATA_DIR, 'files');
const TTL_MS = Number(process.env.FILE_TTL_HOURS || 24) * 3600_000;
const MAX_ACTIVE = Number(process.env.MAX_ACTIVE_JOBS || 2);
const MAX_WAITING = 10;
const MAX_STORAGE = Number(process.env.MAX_STORAGE_MB || 3000) * 1024 * 1024;

mkdirSync(FILES_DIR, { recursive: true });
const jobs = new Map();
const waiting = [];
let active = 0;

export const newId = () => randomBytes(16).toString('hex');
export const jobDir = (id) => join(FILES_DIR, id);

// Finished files survive a restart; half-finished ones are removed.
for (const id of readdirSync(FILES_DIR)) {
  try {
    jobs.set(id, JSON.parse(readFileSync(join(jobDir(id), 'job.json'), 'utf8')));
  } catch {
    rmSync(jobDir(id), { recursive: true, force: true });
  }
}

export function removeJob(id) {
  jobs.delete(id);
  rmSync(jobDir(id), { recursive: true, force: true });
}

export function cleanup(now = Date.now()) {
  for (const job of jobs.values()) {
    if ((job.status === 'done' || job.status === 'error') && now - job.createdAt > TTL_MS) removeJob(job.id);
  }
}
setInterval(cleanup, 10 * 60_000).unref();
cleanup();

export function assertCapacity() {
  if (waiting.length >= MAX_WAITING) throw new UserError('The server is busy. Try again in a minute.', 503);
  const used = [...jobs.values()].reduce((sum, j) => sum + (j.file?.size || 0), 0);
  if (used > MAX_STORAGE) throw new UserError('Storage is full for now. Try again later.', 503);
}

export const getJob = (id) => jobs.get(id);

export function publicJob({ path, ...job }) {
  return job;
}

/** work(update) resolves to the rendered file. */
export function startJob({ id = newId(), title, platform, choice, work }) {
  assertCapacity();
  mkdirSync(jobDir(id), { recursive: true });
  const job = { id, title, platform, choice, status: 'queued', progress: 0, createdAt: Date.now(), expiresAt: Date.now() + TTL_MS };
  jobs.set(id, job);
  waiting.push(async () => {
    try {
      const { path, ...file } = await work((status, progress) => {
        job.status = status;
        job.progress = Math.max(job.progress, Math.round(progress));
      });
      Object.assign(job, { status: 'done', progress: 100, file, path });
      writeFileSync(join(jobDir(id), 'job.json'), JSON.stringify(job));
    } catch (err) {
      console.error(`[job ${id.slice(0, 8)}]`, err.message, err.stderr || '');
      Object.assign(job, { status: 'error', error: friendlyError(err) });
      rmSync(jobDir(id), { recursive: true, force: true });
    }
  });
  pump();
  return job;
}

function pump() {
  while (active < MAX_ACTIVE && waiting.length) {
    active++;
    waiting.shift()().finally(() => { active--; pump(); });
  }
}

export function fileExists(job) {
  try {
    return Boolean(job.path && statSync(job.path).isFile());
  } catch {
    return false;
  }
}
