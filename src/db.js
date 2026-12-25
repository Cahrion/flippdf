import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const DATA = path.resolve(process.env.FLIPPDF_DATA || 'data');
mkdirSync(path.join(DATA, 'books'), { recursive: true });
export const bookDir = (id) => path.join(DATA, 'books', id);

export const db = new DatabaseSync(path.join(DATA, 'flippdf.sqlite'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS book(
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,               -- hash of the uploader's browser cookie
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#26282c',
  downloadable INTEGER NOT NULL DEFAULT 1,
  published INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL,              -- uploading | queued | converting | ready | failed
  error TEXT NOT NULL DEFAULT '',    -- translation key, set when status is failed
  pages INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  large INTEGER NOT NULL DEFAULT 0,  -- zoom images: 0 pending, 1 ready, -1 failed
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  outline TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL
);`);

export const getBook = (id) => db.prepare('SELECT * FROM book WHERE id=?').get(id);
export function updateBook(id, fields) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE book SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`).run(...keys.map((k) => fields[k]), id);
}
