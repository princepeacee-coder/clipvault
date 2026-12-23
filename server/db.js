import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
export const DB_PATH = process.env.CLIPVAULT_DB_PATH || join(DATA_DIR, 'clipvault.sqlite');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS clips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL CHECK (platform IN ('x', 'facebook')),
    source_url TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    duration_sec REAL,
    quality_label TEXT NOT NULL DEFAULT 'Best MP4',
    width INTEGER,
    height INTEGER,
    file_name TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT NOT NULL DEFAULT 'video/mp4',
    is_audio INTEGER NOT NULL DEFAULT 0,
    thumbnail_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_clips_platform ON clips(platform);
  CREATE INDEX IF NOT EXISTS idx_clips_created ON clips(created_at DESC);
`);

export function mapClip(row) {
  if (!row) return null;
  return {
    id: row.id,
    platform: row.platform,
    sourceUrl: row.source_url,
    title: row.title,
    author: row.author,
    durationSec: row.duration_sec,
    qualityLabel: row.quality_label,
    width: row.width,
    height: row.height,
    fileName: row.file_name,
    fileSize: row.file_size,
    mimeType: row.mime_type,
    isAudio: Boolean(row.is_audio),
    thumbnailUrl: row.thumbnail_url,
    createdAt: row.created_at,
  };
}
