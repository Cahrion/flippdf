import http from 'node:http';
import { createReadStream, createWriteStream, readFileSync, readdirSync } from 'node:fs';
import { mkdir, open, readFile, rm, stat, statfs } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, db, getSetting, setSetting, deleteSetting, getBook, updateBook, bookDir } from './src/db.js';
import { runQueue, MAX_PAGES } from './src/convert.js';
import { languages, pickLanguage, translate } from './src/i18n.js';

const PORT = +(process.env.PORT || 5620);
const HOST = process.env.HOST || '127.0.0.1';
const URL_BASE = process.env.FLIPPDF_URL || `http://localhost:${PORT}`;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MAX_FILE = +(process.env.FLIPPDF_MAX_MB || 300) * 2 ** 20, MAX_CHUNK = 10 << 20, KEEP_FREE = 4 * 2 ** 30;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const sha = (s) => createHash('sha256').update(s).digest('hex');
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// `key` is a translation key; the browser shows it in the reader's language
class HttpError extends Error { constructor(status, key, extra) { super(key); this.status = status; this.extra = extra; } }

/* Static files are held in memory; their version comes from their content */
const assets = new Map();
for (const f of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const full = path.join(f.parentPath, f.name);
  assets.set('/s/' + path.relative(PUBLIC, full).replaceAll('\\', '/'), readFileSync(full));
}
const version = sha(Buffer.concat([...assets.values()])).slice(0, 10);
const limits = { mb: MAX_FILE / 2 ** 20, pages: MAX_PAGES };

/* Templates: {{t.…}} is a translation, {{name}} an escaped value, {{{name}}} a raw one */
function page(file, lang, values = {}) {
  const words = { ...languages.en, ...languages[lang] };
  const all = { ...values, lang, v: version };
  const raw = { ...values.raw, words: JSON.stringify(words).replace(/</g, '\\u003c'),
    languages: Object.entries(languages).map(([code, w]) => `<option value="${code}"${code === lang ? ' selected' : ''}>${escape(w.language)}</option>`).join('') };
  return assets.get('/s/' + file).toString()
    .replace(/\{\{\{(\w+)\}\}\}|\{\{t\.([\w.]+)\}\}|\{\{(\w+)\}\}/g, (_, r, t, name) => (r ? raw[r] ?? '' : escape(t ? translate(lang, t, limits) : all[name] ?? '')));
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
const json = (res, data, status = 200, headers = {}) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', ...headers });
function html(req, res, status, query, build, frames, headers = {}) {
  const lang = pickLanguage(req, query);
  if (query?.get('lang') === lang) headers['Set-Cookie'] = `flip_lang=${lang}; Path=/; SameSite=Lax; Max-Age=31536000`;
  send(res, status, build(lang), { 'Content-Type': TYPES['.html'], 'Cache-Control': 'private, no-cache', Vary: 'Accept-Language, Cookie',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors ${frames}`, ...headers });
}

async function readJson(req) {
  let size = 0; const parts = [];
  for await (const c of req) { if ((size += c.length) > 20000) throw new HttpError(413, 'error.bad_request'); parts.push(c); }
  try { const v = JSON.parse(Buffer.concat(parts)); if (v && typeof v === 'object') return v; } catch {}
  throw new HttpError(400, 'error.bad_request');
}

/* Sessions */
const token = (req) => /(?:^|;\s*)flip_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
function signedIn(req) {
  const t = token(req);
  return !!t && !!db.prepare('SELECT 1 FROM session WHERE hash=? AND expires>?').get(sha(t), Date.now());
}
function startSession(res) {
  const t = randomBytes(32).toString('base64url'), life = 30 * 864e5;
  db.prepare('DELETE FROM session WHERE expires<?').run(Date.now());
  db.prepare('INSERT INTO session VALUES(?,?)').run(sha(t), Date.now() + life);
  json(res, { ok: 1 }, 200, { 'Set-Cookie': `flip_session=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${life / 1000}` });
}
const hashPassword = (p, salt = randomBytes(16).toString('hex')) => salt + ':' + scryptSync(p, salt, 32).toString('hex');
function passwordMatches(p) {
  const saved = getSetting('password');
  return !!saved && timingSafeEqual(Buffer.from(saved), Buffer.from(hashPassword(p, saved.split(':')[0])));
}
const attempts = new Map();
function countAttempt(req) {
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress, now = Date.now();
  if (attempts.size > 5000) attempts.clear();
  const recent = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3);
  if (recent.length >= 10) throw new HttpError(429, 'error.too_many_attempts');
  attempts.set(ip, [...recent, now]);
  return () => attempts.delete(ip);
}

const publicBook = ({ outline, large, ...b }) => ({ ...b, downloadable: !!b.downloadable, published: !!b.published });
const writing = new Set(); // one chunk at a time per book

async function api(req, res, route, query) {
  const { method } = req;
  if (method !== 'GET') {
    // Refuse requests triggered from other sites
    if (!req.headers['x-flippdf']) throw new HttpError(403, 'error.refused');
    if (req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new HttpError(403, 'error.refused');
  }
  if (route === '/api/me' && method === 'GET') return json(res, { signedIn: signedIn(req), hasPassword: !!getSetting('password') });
  if (route === '/api/setup' && method === 'POST') {
    const passed = countAttempt(req), body = await readJson(req), setup = JSON.parse(getSetting('setup') || 'null');
    if (!setup || setup.expires < Date.now() || sha(String(body.code)) !== setup.hash) throw new HttpError(403, 'error.setup_link');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) throw new HttpError(400, 'error.short_password');
    setSetting('password', hashPassword(body.password)); deleteSetting('setup'); passed();
    return startSession(res);
  }
  if (route === '/api/login' && method === 'POST') {
    const passed = countAttempt(req), body = await readJson(req);
    if (typeof body.password !== 'string' || body.password.length > 200 || !passwordMatches(body.password)) throw new HttpError(401, 'error.wrong_password');
    passed();
    return startSession(res);
  }
  if (!signedIn(req)) throw new HttpError(401, 'error.signed_out');
  if (route === '/api/logout' && method === 'POST') {
    db.prepare('DELETE FROM session WHERE hash=?').run(sha(token(req)));
    return json(res, { ok: 1 }, 200, { 'Set-Cookie': 'flip_session=; Path=/; Max-Age=0' });
  }
  if (route === '/api/books' && method === 'GET')
    return json(res, db.prepare('SELECT * FROM book ORDER BY created DESC').all().map(publicBook));
  if (route === '/api/books' && method === 'POST') {
    const body = await readJson(req);
    if (!Number.isSafeInteger(body.size) || body.size < 100) throw new HttpError(400, 'error.empty_file');
    if (body.size > MAX_FILE) throw new HttpError(413, 'error.file_too_large');
    const disk = await statfs(DATA);
    if (disk.bavail * disk.bsize - body.size * 3 < KEEP_FREE) throw new HttpError(507, 'error.disk_full');
    const id = randomBytes(9).toString('base64url').replace(/[-_]/g, 'x').slice(0, 10);
    const title = String(body.name || '').replace(/\.pdf$/i, '').replace(/[_\s]+/g, ' ').trim().slice(0, 150) || 'PDF';
    await mkdir(bookDir(id), { recursive: true });
    await (await open(path.join(bookDir(id), 'source.pdf'), 'w')).close();
    db.prepare("INSERT INTO book(id,title,status,size,created) VALUES(?,?,'uploading',?,?)").run(id, title, body.size, Date.now());
    return json(res, publicBook(getBook(id)), 201);
  }
  const m = /^\/api\/books\/(\w{10})(\/chunk)?$/.exec(route);
  const book = m && getBook(m[1]);
  if (!book) throw new HttpError(404, 'error.book_missing');
  if (m[2] && method === 'PUT') {
    if (book.status !== 'uploading' || writing.has(book.id)) throw new HttpError(409, 'error.upload_busy');
    writing.add(book.id);
    try {
      const file = path.join(bookDir(book.id), 'source.pdf'), have = (await stat(file)).size;
      if (+query.get('offset') !== have) throw new HttpError(409, 'error.upload_offset', { offset: have });
      let size = 0;
      const limit = new Transform({ transform(c, _, next) {
        size += c.length;
        next(size > MAX_CHUNK || have + size > book.size ? new HttpError(413, 'error.bad_request') : null, c);
      } });
      await pipeline(req, limit, createWriteStream(file, { flags: 'a' }));
      const offset = (await stat(file)).size;
      if (offset === book.size) {
        const f = await open(file), head = Buffer.alloc(1024);
        await f.read(head, 0, 1024, 0); await f.close();
        updateBook(book.id, head.includes('%PDF-') ? { status: 'queued' } : { status: 'failed', error: 'fail.not_pdf' });
        runQueue();
      }
      return json(res, { offset });
    } finally { writing.delete(book.id); }
  }
  if (m[2]) throw new HttpError(405, 'error.bad_request');
  if (method === 'PATCH') {
    const body = await readJson(req), change = {};
    if ('title' in body) { change.title = String(body.title).trim().slice(0, 150); if (!change.title) throw new HttpError(400, 'error.no_title'); }
    if ('description' in body) change.description = String(body.description).trim().slice(0, 500);
    if ('color' in body) { if (!/^#[0-9a-f]{6}$/i.test(body.color)) throw new HttpError(400, 'error.bad_request'); change.color = body.color; }
    for (const flag of ['downloadable', 'published']) if (flag in body) change[flag] = body[flag] ? 1 : 0;
    if (Object.keys(change).length) updateBook(book.id, change);
    return json(res, publicBook(getBook(book.id)));
  }
  if (method === 'DELETE') {
    db.prepare('DELETE FROM book WHERE id=?').run(book.id);
    await rm(bookDir(book.id), { recursive: true, force: true });
    return json(res, { ok: 1 });
  }
  throw new HttpError(405, 'error.bad_request');
}

async function sendFile(req, res, file, headers) {
  const info = await stat(file).catch(() => null);
  if (!info) throw new HttpError(404, 'error.not_found');
  res.writeHead(200, { 'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff', ...headers });
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(file), res);
}

async function bookRoute(req, res, route, query) {
  const m = /^\/b\/(\w{10})(?:\/(.*))?$/.exec(route);
  const book = m && getBook(m[1]);
  if (!book || book.status !== 'ready' || (!book.published && !signedIn(req))) throw new HttpError(404, 'error.book_missing');
  const rest = m[2] || '', image = /^([tml])\/(\d{1,4})\.jpg$/.exec(rest), dir = bookDir(book.id);
  // A CDN may keep an unpublished book's images for up to an hour
  const cache = book.published ? 'public, max-age=86400, s-maxage=3600' : 'private, no-store';
  if (image) return sendFile(req, res, path.join(dir, image[1], +image[2] + '.jpg'), { 'Content-Type': 'image/jpeg', 'Cache-Control': cache });
  if (rest === 'text.json') return sendFile(req, res, path.join(dir, 'text.json'), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=3600' });
  if (rest === 'download') {
    if (!book.downloadable && !signedIn(req)) throw new HttpError(404, 'error.not_found');
    const name = encodeURIComponent(book.title).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
    return sendFile(req, res, path.join(dir, 'source.pdf'), { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="book.pdf"; filename*=UTF-8''${name}.pdf` });
  }
  if (rest === 'view' && req.method === 'POST') {
    if (!signedIn(req)) db.prepare('UPDATE book SET views=views+1 WHERE id=?').run(book.id);
    return send(res, 204);
  }
  if (rest) throw new HttpError(404, 'error.not_found');
  const links = JSON.parse(await readFile(path.join(dir, 'links.json'), 'utf8').catch(() => '[]'));
  const data = { id: book.id, color: book.color, downloadable: !!book.downloadable, pages: book.pages, width: book.width, height: book.height,
    large: book.large === 1, outline: JSON.parse(book.outline), links };
  html(req, res, 200, query, (lang) => page('reader.html', lang, {
    title: book.title, description: book.description || translate(lang, 'reader.description', { n: book.pages }), color: book.color,
    url: `${URL_BASE}/b/${book.id}`, cover: `${URL_BASE}/b/${book.id}/m/1.jpg`, raw: { data: JSON.stringify(data).replace(/</g, '\\u003c') },
  }), '*', { 'X-Robots-Tag': 'noindex' });
}

const server = http.createServer(async (req, res) => {
  let route = '', query;
  try {
    const url = new URL(req.url, 'http://x');
    route = url.pathname; query = url.searchParams;
    if (route.startsWith('/api/')) return await api(req, res, route, query);
    if (route.startsWith('/b/')) return await bookRoute(req, res, route, query);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'error.bad_request');
    if (route === '/') return html(req, res, 200, query, (lang) => page('library.html', lang), "'none'");
    if (route === '/favicon.ico') { res.writeHead(302, { Location: '/s/icon.svg' }); return res.end(); }
    if (route === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /api/\n', { 'Content-Type': TYPES['.txt'] });
    if (route === '/health') return send(res, 200, 'ok', { 'Content-Type': TYPES['.txt'] });
    const asset = assets.get(route);
    if (!asset || route.endsWith('.html')) throw new HttpError(404, 'error.not_found');
    send(res, 200, asset, { 'Content-Type': TYPES[path.extname(route)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': query.has('v') || route.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600' });
  } catch (e) {
    const expected = e instanceof HttpError;
    if (!expected) {
      if (['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'ERR_INVALID_URL'].includes(e.code)) return res.destroy();
      console.error(req.method, route, e);
    }
    if (res.headersSent) return res.destroy();
    const status = expected ? e.status : 500, key = expected ? e.message : 'error.server';
    if (route.startsWith('/api/')) return json(res, { error: key, ...e.extra }, status);
    html(req, res, status, query, (lang) => page('error.html', lang, { message: translate(lang, key, limits) }), "'none'");
  }
});
server.requestTimeout = 10 * 60e3;

// Resume conversions cut off by a restart; drop uploads abandoned for a day
db.exec("UPDATE book SET status='queued' WHERE status='converting'");
async function sweep() {
  for (const { id } of db.prepare("SELECT id FROM book WHERE status='uploading' AND created<?").all(Date.now() - 864e5)) {
    db.prepare('DELETE FROM book WHERE id=?').run(id);
    await rm(bookDir(id), { recursive: true, force: true });
  }
}
sweep(); setInterval(sweep, 6 * 3600e3).unref();
runQueue();
server.listen(PORT, HOST, () => console.log(`Flippdf is running at http://${HOST}:${PORT}`));
