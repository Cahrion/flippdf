import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getBook, updateBook, bookDir } from './db.js';
import { jpegSize, parseWords } from './parse.js';

const exec = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url)), INFO = path.join(HERE, 'pdf-info.mjs'), SCAN = path.join(HERE, 'scan-file.mjs');
export const MAX_PAGES = 1000;
class ConvertError extends Error {} // message is a translation key

// Conversions run one at a time and at low priority, so a small server stays responsive
const NICE = process.platform === 'win32' ? [] : ['nice', '-n', '15'];
function run(command, args, timeout = 60e3) {
  const [file, ...rest] = [...NICE, command, ...args];
  return exec(file, rest, { timeout, killSignal: 'SIGKILL', maxBuffer: 64 << 20 });
}
const reason = (e) => String(e.stderr || e.message).slice(0, 400);

// Image sets: thumbnail, medium (reading), large (zoom) as [longest side, JPEG quality]
const SIZES = { t: [360, 78], m: [1800, 82], l: [3200, 78] };
async function render(pdf, dir, size, page) {
  const [side, quality] = SIZES[size];
  await run('pdftoppm', ['-cropbox', '-jpeg', '-jpegopt', `quality=${quality},progressive=y,optimize=y`,
    '-scale-to', String(side), '-f', String(page), '-l', String(page), '-singlefile', pdf, path.join(dir, size, String(page))], 120e3);
  await stat(path.join(dir, size, page + '.jpg'));
}

async function convert(id) {
  const dir = bookDir(id), pdf = path.join(dir, 'source.pdf');
  if ((await run(process.execPath, [SCAN, pdf], 180e3)).stdout) throw new ConvertError('fail.active');
  let info;
  try { info = (await run('pdfinfo', [pdf])).stdout; }
  catch (e) { throw new ConvertError(/password/i.test(e.stderr || '') ? 'fail.password' : 'fail.unreadable'); }
  const pages = +(/^Pages:\s+(\d+)/m.exec(info)?.[1] || 0);
  if (!pages) throw new ConvertError('fail.empty');
  if (pages > MAX_PAGES) throw new ConvertError('fail.too_many_pages');
  updateBook(id, { pages, done: 0 });
  for (const size of Object.keys(SIZES)) await mkdir(path.join(dir, size), { recursive: true });

  // Links, outline and text are extras: the book still opens without them
  let extra = { pages: [], outline: [] };
  try { extra = JSON.parse((await run(process.execPath, ['--max-old-space-size=300', INFO, pdf], 180e3)).stdout); }
  catch (e) { console.error(id, 'links:', reason(e)); }
  if (extra.active) throw new ConvertError('fail.active');
  let words = [];
  try {
    const out = path.join(dir, 'text.html');
    await run('pdftotext', ['-bbox', '-cropbox', pdf, out], 180e3);
    words = parseWords(await readFile(out, 'utf8'), extra.pages);
    await rm(out);
  } catch (e) { console.error(id, 'text:', reason(e)); }
  await writeFile(path.join(dir, 'text.json'), JSON.stringify(words));
  await writeFile(path.join(dir, 'links.json'), JSON.stringify(extra.pages.map((p) => p.links)));

  // The download is drawn anew, so nothing but visible pages survives from the upload
  const clean = path.join(dir, 'clean.pdf');
  try { await run('pdftocairo', ['-pdf', '-origpagesizes', pdf, clean], 300e3); }
  catch (e) { console.error(id, 'clean copy:', reason(e)); await rm(clean, { force: true }); updateBook(id, { downloadable: 0 }); }

  const seen = new Map();
  for (let page = 1; page <= pages; page++) {
    if (!getBook(id)) return; // deleted meanwhile
    await render(pdf, dir, 'm', page);
    await render(pdf, dir, 't', page);
    const size = jpegSize(await readFile(path.join(dir, 'm', page + '.jpg')))?.join('x');
    if (size) seen.set(size, (seen.get(size) || 0) + 1);
    updateBook(id, { done: page });
  }
  // The book takes the most common page size
  const [width, height] = [...seen].sort((a, b) => b[1] - a[1])[0][0].split('x').map(Number);
  updateBook(id, { width, height, status: 'ready', error: '', outline: JSON.stringify(extra.outline) });
}

const dropSource = (id) => rm(path.join(bookDir(id), 'source.pdf'), { force: true });

async function renderLarge(id) {
  const { pages } = getBook(id), dir = bookDir(id);
  for (let page = 1; page <= pages; page++) {
    // New uploads go first; this set resumes where it stopped
    if (!getBook(id) || db.prepare("SELECT 1 FROM book WHERE status='queued'").get()) return;
    if (!(await stat(path.join(dir, 'l', page + '.jpg')).catch(() => null))) await render(path.join(dir, 'source.pdf'), dir, 'l', page);
  }
  updateBook(id, { large: 1 });
  await dropSource(id);
}

let running = false;
export async function runQueue() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const next = db.prepare("SELECT id FROM book WHERE status='queued' ORDER BY created LIMIT 1").get();
      if (next) {
        updateBook(next.id, { status: 'converting' });
        try { await convert(next.id); } catch (e) {
          console.error(next.id, reason(e));
          updateBook(next.id, { status: 'failed', error: e instanceof ConvertError ? e.message : 'fail.unknown' });
          await rm(bookDir(next.id), { recursive: true, force: true });
        }
        if (!getBook(next.id)) await rm(bookDir(next.id), { recursive: true, force: true });
        continue;
      }
      const waiting = db.prepare("SELECT id FROM book WHERE status='ready' AND large=0 ORDER BY created LIMIT 1").get();
      if (!waiting) break;
      try { await renderLarge(waiting.id); } catch (e) {
        console.error(waiting.id, 'large images:', reason(e));
        updateBook(waiting.id, { large: -1 }); // the reader falls back to medium images
        await dropSource(waiting.id);
      }
      if (!getBook(waiting.id)) await rm(bookDir(waiting.id), { recursive: true, force: true });
    }
  } finally { running = false; }
}
