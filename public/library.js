const $ = (id) => document.getElementById(id);
const COLORS = { graphite: '#26282c', ink: '#16223f', wine: '#4a1226', pine: '#12362f', sand: '#e4dccd', ice: '#dde5eb' };
const CHUNK = 8 << 20; // stays under the 100 MB request limit of common proxies
const LIMITS = { mb: 300, pages: 1000 };
let books = [], current = null, timer = 0;
const sending = new Map(); // book id → bytes uploaded

async function call(url, method = 'GET', body) {
  const raw = body instanceof Blob;
  let r;
  try {
    r = await fetch(url, { method, headers: { 'X-Flippdf': '1', ...(body && !raw && { 'Content-Type': 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) });
  } catch { throw Object.assign(new Error(t('error.offline')), { retry: true }); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/login') start();
  if (!r.ok) throw Object.assign(new Error(t(data.error || 'error.server', LIMITS)), { status: r.status, offset: data.offset, retry: r.status >= 502 });
  return data;
}
const formatSize = (b) => {
  const step = b >= 2 ** 30 ? 3 : b >= 2 ** 20 ? 2 : 1;
  return Math.max(1, b / 1024 ** step).toLocaleString(LANG, { maximumFractionDigits: step > 2 ? 1 : 0 }) + [, ' KB', ' MB', ' GB'][step];
};
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const linkTo = (b) => `${location.origin}/b/${b.id}`;

/* Sign-in and first setup */
const setupCode = () => /^#setup=([\w-]+)$/.exec(location.hash)?.[1];
async function start() {
  const me = await fetch('/api/me').then((r) => r.json());
  const setup = setupCode(), inside = me.signedIn && !setup;
  $('login-area').hidden = inside;
  for (const id of ['upload-area', 'shelf-area', 'logout']) $(id).hidden = !inside;
  if (inside) return refresh();
  clearTimeout(timer);
  $('login-heading').textContent = t(setup ? 'setup.heading' : 'login.heading');
  $('login-note').textContent = setup ? t('setup.note') : me.hasPassword ? '' : t('login.not_set');
  $('login').querySelector('button').textContent = t(setup ? 'setup.submit' : 'login.submit');
  $('password').autocomplete = setup ? 'new-password' : 'current-password';
}
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  const code = setupCode(), password = $('password').value;
  try {
    await (code ? call('/api/setup', 'POST', { code, password }) : call('/api/login', 'POST', { password }));
    if (code) history.replaceState(null, '', '/');
    $('password').value = '';
    start();
  } catch (err) { $('login-error').textContent = err.message; }
};
$('logout').onclick = async () => { await call('/api/logout', 'POST', {}); start(); };

/* Shelf */
async function refresh() {
  clearTimeout(timer);
  try { books = await call('/api/books'); draw(); } catch (err) { if (err.status === 401) return; }
  const busy = books.some((b) => ['queued', 'converting'].includes(b.status));
  timer = setTimeout(refresh, document.hidden ? 30000 : busy ? 1500 : 20000);
}
function jobCard(b) {
  if (b.status === 'failed') return el('span', { className: 'job failed' }, t(b.error, LIMITS));
  const uploading = b.status === 'uploading';
  if (uploading && !sending.has(b.id)) return el('span', { className: 'job' }, t('job.stalled'));
  const ratio = uploading ? sending.get(b.id) / b.size : b.pages ? b.done / b.pages : 0;
  const bar = el('i'); bar.style.setProperty('--done', ratio * 100 + '%');
  return el('span', { className: 'job' }, el('b', {}, (Math.floor(ratio * 100) / 100).toLocaleString(LANG, { style: 'percent' })),
    uploading ? t('job.uploading') : b.status === 'queued' ? t('job.queued') : b.pages ? t('job.converting', b) : t('job.starting'), bar);
}
const stamp = (b) => JSON.stringify([b, sending.get(b.id)]);
function card(b) {
  const ready = b.status === 'ready';
  const cover = el(ready ? 'a' : 'div', { className: 'cover' }, ready ? el('span', {}, el('img', { src: `/b/${b.id}/t/1.jpg`, alt: '', loading: 'lazy' })) : jobCard(b));
  if (ready) Object.assign(cover, { href: '/b/' + b.id, target: '_blank', ariaLabel: t('book.open', b) });
  const meta = el('p', { className: 'meta' }, ready ? `${t('book.pages', { n: b.pages })}, ${t('book.views', { n: b.views })}` : formatSize(b.size));
  if (ready && !b.published) meta.append(el('br'), el('strong', {}, t('book.unpublished')));
  const actions = el('div', { className: 'actions' });
  if (ready) actions.append(el('button', { textContent: t('book.share'), onclick: () => openShare(b) }), el('button', { textContent: t('book.settings'), onclick: () => openSettings(b) }));
  else if (!sending.has(b.id)) actions.append(el('button', { textContent: t('book.delete'), onclick: () => remove(b) }));
  const li = el('li', {}, cover, el('h3', { textContent: b.title }), meta, actions);
  li.dataset.id = b.id; li.dataset.stamp = stamp(b);
  return li;
}
function draw() {
  // Leave unchanged cards alone, so focus and covers stay in place
  const old = new Map([...$('shelf').children].map((li) => [li.dataset.id, li]));
  const next = books.map((b) => { const li = old.get(b.id); return li?.dataset.stamp === stamp(b) ? li : card(b); });
  if (next.length !== old.size || next.some((li, i) => $('shelf').children[i] !== li)) $('shelf').replaceChildren(...next);
  $('empty').hidden = books.length > 0;
  const ready = books.filter((b) => b.status === 'ready'), sum = (k) => ready.reduce((n, b) => n + b[k], 0);
  $('stats').replaceChildren(...(ready.length ? [['books', ready.length], ['pages', sum('pages')], ['views', sum('views')]] : [])
    .map(([k, n]) => el('div', {}, el('dt', { textContent: t('stats.' + k, { n }) }), el('dd', { textContent: n.toLocaleString(LANG) }))));
}

/* Upload in chunks, resuming from the server's position after a dropped connection */
async function upload(file) {
  const book = await call('/api/books', 'POST', { name: file.name, size: file.size });
  sending.set(book.id, 0); books.unshift(book); draw();
  try {
    for (let offset = 0, tries = 0; offset < file.size;) {
      try {
        offset = (await call(`/api/books/${book.id}/chunk?offset=${offset}`, 'PUT', file.slice(offset, offset + CHUNK))).offset;
        tries = 0;
      } catch (err) {
        if (!(err.retry || err.status === 409) || ++tries > 6) throw err;
        if (err.offset !== undefined) offset = err.offset;
        else await new Promise((r) => setTimeout(r, 1000 * 2 ** tries));
      }
      sending.set(book.id, offset); draw();
    }
  } finally { sending.delete(book.id); refresh(); }
}
async function uploadAll(list) {
  const files = [...list], pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  $('upload-error').textContent = pdfs.length < files.length ? t('library.skipped') : '';
  for (const f of pdfs) try { await upload(f); } catch (err) { $('upload-error').textContent = `${f.name}: ${err.message}`; }
}
$('file').onchange = (e) => { uploadAll([...e.target.files]); e.target.value = ''; };
const hasFiles = (e) => !$('upload-area').hidden && e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); $('drop').classList.add('over'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => { if (hasFiles(e)) { e.preventDefault(); $('drop').classList.remove('over'); uploadAll(e.dataTransfer.files); } });
addEventListener('beforeunload', (e) => { if (sending.size) e.preventDefault(); });

/* Dialogs */
$('s-color').append(...Object.entries(COLORS).map(([name, value]) => {
  const label = el('label', { title: t('color.' + name) }, el('input', { type: 'radio', name: 'color', value, ariaLabel: t('color.' + name) }));
  label.style.background = value;
  return label;
}));
function openSettings(b) {
  current = b; $('settings-error').textContent = '';
  $('s-title').value = b.title; $('s-description').value = b.description;
  $('s-published').checked = b.published; $('s-downloadable').checked = b.downloadable;
  for (const r of $('s-color').querySelectorAll('input')) r.checked = r.value === b.color;
  $('settings').showModal();
}
$('settings-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await call('/api/books/' + current.id, 'PATCH', { title: $('s-title').value, description: $('s-description').value, published: $('s-published').checked,
      downloadable: $('s-downloadable').checked, color: $('s-color').querySelector(':checked')?.value || current.color });
    $('settings').close(); refresh();
  } catch (err) { $('settings-error').textContent = err.message; }
};
$('s-cancel').onclick = () => $('settings').close();
async function remove(b) {
  if (!confirm(t('book.confirm_delete', b))) return;
  try { await call('/api/books/' + b.id, 'DELETE'); $('settings').close(); } catch (err) { alert(err.message); }
  refresh();
}
$('s-delete').onclick = () => remove(current);
function openShare(b) {
  $('share-link').value = linkTo(b);
  const title = b.title.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`), ratio = (b.width > b.height * 1.15 ? 1 : 2) * b.width / b.height;
  $('share-embed').value = `<iframe src="${linkTo(b)}" title="${title}" style="width:100%;aspect-ratio:${(ratio * .88).toFixed(2)};border:0" allow="fullscreen; clipboard-write" allowfullscreen></iframe>`;
  $('share').showModal();
}
if (new URLSearchParams(location.search).has('lang')) history.replaceState(null, '', '/' + location.hash);
addEventListener('hashchange', start);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('shelf-area').hidden) refresh(); });
start();
