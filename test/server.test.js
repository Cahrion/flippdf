// Starts the real server on a free port. None of these need Poppler.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

let server, base, data;
const own = { 'X-Flippdf': '1' };
before(async () => {
  data = mkdtempSync(path.join(tmpdir(), 'flippdf-'));
  const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', FLIPPDF_DATA: data, FLIPPDF_LANG: 'en', FLIPPDF_MAX_MB: '1', FLIPPDF_DAILY_BOOKS: '3', FLIPPDF_KEEP_DAYS: '2' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((done, fail) => { server.stdout.once('data', done); server.once('exit', () => fail(new Error('server stopped'))); });
});
after(async () => {
  server.removeAllListeners('exit');
  await new Promise((done) => { server.once('exit', done); server.kill(); });
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
});
const create = (size, headers = {}) => fetch(base + '/api/books', { method: 'POST', headers: { ...own, ...headers }, body: JSON.stringify({ name: 'My_book.pdf', size }) });

test('pages come in the asked language with every template filled', async () => {
  for (const lang of ['en', 'tr']) {
    const r = await fetch(`${base}/?lang=${lang}`), text = await r.text();
    assert.equal(r.status, 200);
    assert.match(text, new RegExp(`<html lang="${lang}">`));
    assert.doesNotMatch(text, /\{\{/);
    for (const [, url] of text.matchAll(/(?:src|href)="(\/s\/[^"]+)"/g)) assert.equal((await fetch(base + url)).status, 200, url);
  }
  assert.equal((await fetch(base + '/s/share.html')).status, 404);
  assert.equal((await fetch(base + '/b/aaaaaaaaaa')).status, 404);
});

test('requests from other sites are refused', async () => {
  assert.equal((await fetch(base + '/api/books', { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await create(500, { Origin: 'https://evil.example' })).status, 403);
});

test('only the uploader sees a book, files that are not PDFs are turned away, uploads are limited', async () => {
  assert.equal((await create(2 ** 21)).status, 413);
  const made = await create(200), cookie = made.headers.get('set-cookie').split(';')[0], book = await made.json();
  assert.equal(made.status, 201);
  assert.equal(book.title, 'My book');
  assert.equal(book.owner, undefined);
  assert.match(made.headers.get('set-cookie'), /HttpOnly; Secure/);
  const list = async (headers) => (await fetch(base + '/api/books', { headers })).json();
  assert.equal((await list({ cookie })).length, 1);
  assert.equal((await list({})).length, 0);

  const url = `${base}/api/books/${book.id}`, put = (offset, size, headers) => fetch(`${url}/chunk?offset=${offset}`, { method: 'PUT', headers: { ...own, ...headers }, body: Buffer.alloc(size, 'x') });
  assert.equal((await fetch(url, { method: 'DELETE', headers: own })).status, 404);
  assert.equal((await put(0, 10, {})).status, 404);
  assert.equal((await put(0, 120, { cookie })).status, 200);
  const wrong = await put(0, 80, { cookie });
  assert.deepEqual([wrong.status, (await wrong.json()).offset], [409, 120]);
  assert.equal((await put(120, 80, { cookie })).status, 200);
  const [failed] = await list({ cookie });
  assert.deepEqual([failed.status, failed.error], ['failed', 'fail.not_pdf']);
  assert.equal((await fetch(url, { method: 'DELETE', headers: { ...own, cookie } })).status, 200);

  await create(200); await create(200);
  assert.equal((await create(200)).status, 429);
});
