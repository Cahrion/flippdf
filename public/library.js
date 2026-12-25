const $ = (id) => document.getElementById(id);
const COLORS = { plum: '#2c1030', graphite: '#26282c', ink: '#16223f', pine: '#12362f', sun: '#ffcf33', sand: '#e4dccd', ice: '#dde5eb' };
const CHUNK = 8 << 20; // stays under the 100 MB request limit of common proxies
const LIMITS = { mb: 300, pages: 1000 };
let books = [], current = null, timer = 0, focusId = null;
const sending = new Map(); // book id → bytes uploaded

async function call(url, method = 'GET', body) {
  const raw = body instanceof Blob;
  let r;
  try {
    r = await fetch(url, { method, headers: { 'X-Flippdf': '1', ...(body && !raw && { 'Content-Type': 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) });
  } catch { throw Object.assign(new Error(t('error.offline')), { retry: true }); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(t(data.error || 'error.server', LIMITS)), { status: r.status, offset: data.offset, retry: r.status >= 502 });
  return data;
}
const formatSize = (b) => {
  const step = b >= 2 ** 30 ? 3 : b >= 2 ** 20 ? 2 : 1;
  return Math.max(1, b / 1024 ** step).toLocaleString(LANG, { maximumFractionDigits: step > 2 ? 1 : 0 }) + [, ' KB', ' MB', ' GB'][step];
};
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const linkTo = (b) => `${location.origin}/b/${b.id}`;
const share = (b) => openShare({ url: linkTo(b), title: b.title, ratio: b.width / b.height });

/* The book in the hero. It starts as a guide to the app and becomes the visitor's own book. */
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const LINES = (y, n, color) => Array.from({ length: n }, (_, i) => `<rect x="30" y="${y + i * 22}" width="${[240, 214, 232, 150][i % 4]}" height="9" rx="4.5" fill="${color}"/>`).join('');
const GUIDE = [
  ['cover', '#ff5a4f', '#2c1030', '<circle cx="210" cy="112" r="132" fill="#ffcf33"/><path d="M0 200C70 120 130 120 170 176V0H0z" fill="#3d6bff"/><path d="M300 250C230 170 180 180 130 240l170 20z" fill="#8fe0b8"/>', 'demo.cover'],
  ['', '#3d6bff', '#fff', '<path d="M0 0h300v210L150 90z" fill="#2c1030"/><path d="M300 210 150 90l24 176z" fill="#ffcf33"/><circle cx="92" cy="66" r="30" fill="#ff5a4f"/>', 'demo.turn'],
  ['', '#fff', '#2c1030', LINES(40, 10, '#e3dae5') + '<rect x="24" y="100" width="150" height="21" rx="6" fill="#ffcf33"/><rect x="30" y="106" width="138" height="9" rx="4.5" fill="#2c1030"/><circle cx="196" cy="150" r="46" fill="#8fe0b8" fill-opacity=".55" stroke="#2c1030" stroke-width="12"/><path d="m230 184 42 42" stroke="#2c1030" stroke-width="16" stroke-linecap="round"/>', 'demo.search'],
  ['', '#8fe0b8', '#2c1030', '<text x="150" y="232" text-anchor="middle" font-family="Gabarito" font-weight="800" font-size="290" fill="#2c1030">a</text><circle cx="246" cy="62" r="34" fill="#ff5a4f"/><path d="M246 46v32m-16-16h32" stroke="#fff" stroke-width="8" stroke-linecap="round"/>', 'demo.zoom'],
  ['', '#2c1030', '#fff', '<path d="M54 160 246 60v200z" fill="none" stroke="#fff" stroke-width="7"/><circle cx="54" cy="160" r="40" fill="#ffcf33"/><circle cx="246" cy="64" r="34" fill="#ff5a4f"/><circle cx="246" cy="252" r="34" fill="#3d6bff"/>', 'demo.share'],
  ['cover', '#ff5a4f', '#2c1030', '<path d="M0 0h300v60C220 190 90 40 0 190z" fill="#ffcf33"/><circle cx="230" cy="190" r="52" fill="#3d6bff"/>', 'demo.end'],
];
const guidePages = () => GUIDE.map(([kind, back, ink, art, key]) => {
  // The flip library rewrites the style of the leaf itself, so colours go on a child
  const face = el('div', { className: 'face ' + kind, innerHTML: `<svg viewBox="0 0 300 400">${art}</svg>` }, el('p', { textContent: t(key) }));
  face.style.cssText = `background:${back};color:${ink}`;
  return el('div', { className: 'leaf' }, face);
});
const bookPages = (b) => Array.from({ length: Math.min(b.pages, 12) }, (_, i) => el('div', { className: 'leaf' }, el('img', { src: `/b/${b.id}/m/${i + 1}.jpg`, alt: '', draggable: false })));
// The room takes a new colour with every spread of the guide
const ROOMS = { 0: '#ffcf33', 1: '#a9c0ff', 3: '#ff9d8e', 5: '#8fe0b8' };
let hero = null; // { name, make, ratio, flip, shift, width, index }
function showBook(name, make, ratio) {
  if (hero?.name === name) return;
  hero?.flip?.destroy();
  $('stage').replaceChildren();
  hero = { name, make, ratio, index: 0 };
  layBook();
  if (name !== 'guide') openSoon();
}
function layBook() {
  const W = $('stage').clientWidth, H = $('stage').clientHeight - (innerWidth > 900 ? 90 : 36);
  if (!hero || W < 100 || H < 100) return;
  const single = hero.ratio > 1.15, width = hero.width = Math.floor(Math.min((W - 30) / (single ? 1 : 2), H * hero.ratio, 620));
  const shape = { width, height: Math.floor(width / hero.ratio), single, index: hero.index };
  if (hero.flip) hero.flip.layout(shape);
  else {
    const book = el('div', { className: 'hero-book' });
    hero.shift = el('div', { className: 'hero-shift' }, book);
    $('stage').replaceChildren(hero.shift);
    hero.flip = new Flipbook(book, hero.make(), { ...shape, duration: still ? 0 : 1150, onTurn: (i) => { hero.index = i; centerBook(); },
      onTap: (e, { way }) => { if (hero.flip.can(way)) hero.flip[way > 0 ? 'next' : 'prev'](); } });
  }
  hero.shift.style.transition = 'none'; centerBook(); hero.shift.offsetWidth; hero.shift.style.transition = '';
}
function centerBook() {
  const i = hero.index, { single, count } = hero.flip, x = single ? 0 : i === 0 ? -hero.width / 2 : i + 1 >= count ? hero.width / 2 : 0;
  hero.shift.style.transform = `translateX(${x}px)`;
  $('hero').style.backgroundColor = hero.name === 'guide' ? ROOMS[i] : '';
}
function turnBook() { // while a PDF is converting, the guide leafs through itself
  if (still || !hero?.flip || hero.flip.busy) return;
  if (hero.flip.can(1)) hero.flip.next(); else hero.flip.go(0);
}
// One invitation: the cover opens by itself, then the book is the visitor's to turn
function openSoon() {
  const { name } = hero;
  if (!still) setTimeout(() => { if (hero.name === name && hero.index === 0 && hero.flip && !hero.flip.busy && hero.flip.can(1)) hero.flip.next(); }, 1100);
}
if (!still && matchMedia('(hover:hover)').matches) $('hero').addEventListener('pointermove', (e) => {
  $('stage').style.setProperty('--tilt-x', (.5 - e.clientY / innerHeight) * 9 + 'deg'); $('stage').style.setProperty('--tilt-y', (e.clientX / innerWidth - .5) * 9 + 'deg');
});

/* The chosen cover flies to the middle; the reader picks it up at the same spot and opens it */
function fly(e, b, cover) {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  if (sending.size) { e.currentTarget.target = '_blank'; return; } // leaving would stop the upload
  e.currentTarget.removeAttribute('target');
  if (still || !cover.complete) return;
  e.preventDefault();
  const r = cover.getBoundingClientRect(), W = document.documentElement.clientWidth, H = innerHeight, ratio = r.width / r.height;
  const h = Math.min(H - 170, (W - 40) / ratio), scale = h / r.height, x = W / 2, y = H / 2;
  const copy = el('img', { src: cover.src, alt: '' }), room = el('div', { id: 'flight' }, copy);
  room.style.setProperty('--room', b.color);
  copy.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  document.body.append(room); cover.style.visibility = 'hidden';
  room.animate([{ backgroundColor: 'transparent' }, { backgroundColor: b.color }], { duration: 380, fill: 'forwards' });
  copy.animate([{ transform: 'none' }, { transform: `translate(${x - r.left - r.width / 2}px,${y - r.top - r.height / 2}px) scale(${scale})` }], { duration: 480, easing: 'cubic-bezier(.3,.75,.2,1)', fill: 'forwards' });
  try { sessionStorage.setItem('flip-flight', JSON.stringify({ id: b.id, x, y, h })); } catch {}
  setTimeout(() => { location.href = '/b/' + b.id; }, 440);
  const land = () => { room.remove(); cover.style.visibility = ''; };
  addEventListener('pageshow', land, { once: true }); setTimeout(land, 8000);
}

/* The panel beside the book follows the latest upload */
function percent(b) { return b.status === 'uploading' ? (sending.get(b.id) || 0) / b.size : b.pages ? b.done / b.pages : 0; }
const showPercent = (x) => (Math.floor(x * 100) / 100).toLocaleString(LANG, { style: 'percent' });
const jobText = (b) => (b.status === 'uploading' ? t('job.uploading') : b.status === 'queued' ? (b.ahead ? t('job.ahead', { n: b.ahead }) : t('job.queued')) : b.pages ? t('job.converting', b) : t('job.starting'));
function panel(name) { for (const p of ['idle', 'job', 'ready', 'failed']) $('p-' + p).hidden = p !== name; }
function drawPanel() {
  const b = books.find((x) => x.id === focusId);
  if (!b) { panel('idle'); return showBook('guide', guidePages, .75); }
  if (b.status === 'failed') { panel('failed'); $('failed-reason').textContent = t(b.error, LIMITS); return; }
  if (b.status !== 'ready') {
    panel('job');
    $('job-percent').textContent = showPercent(percent(b)); $('job-bar').value = percent(b);
    $('job-title').textContent = b.title; $('job-status').textContent = jobText(b);
    return;
  }
  panel('ready');
  $('ready-title').textContent = b.title; $('ready-link').value = linkTo(b); $('ready-open').href = '/b/' + b.id; $('ready-open').onclick = (e) => { hero.flip.jump(0); fly(e, b, hero.flip.leaves[0].querySelector('img')); }; $('ready-share').onclick = () => share(b);
  showBook(b.id, () => bookPages(b), b.width / b.height);
}

/* Shelf */
async function refresh() {
  clearTimeout(timer);
  try { books = await call('/api/books'); draw(); } catch {} // retried below
  const busy = books.some((b) => ['queued', 'converting'].includes(b.status));
  if (busy && focusId) turnBook();
  timer = setTimeout(refresh, document.hidden ? 30000 : busy ? 1300 : 20000);
}
function jobCard(b) {
  if (b.status === 'failed') return el('span', { className: 'job failed' }, el('span', {}, t(b.error, LIMITS)));
  if (b.status === 'uploading' && !sending.has(b.id)) return el('span', { className: 'job failed' }, el('span', {}, t('job.stalled')));
  const job = el('span', { className: 'job' }, el('b', {}, showPercent(percent(b))), el('span', {}, jobText(b)));
  job.style.setProperty('--done', percent(b) * 100 + '%');
  return job;
}
const relative = new Intl.RelativeTimeFormat(LANG);
function expiry(b) {
  if (!b.expires) return '';
  const hours = Math.max(1, Math.round((b.expires - Date.now()) / 36e5));
  return t('book.expires', { when: hours >= 48 ? relative.format(Math.round(hours / 24), 'day') : relative.format(hours, 'hour') });
}
const stamp = (b) => JSON.stringify([b, sending.get(b.id), expiry(b)]);
function card(b) {
  const ready = b.status === 'ready';
  const cover = el(ready ? 'a' : 'div', { className: 'cover-link' }, ready ? el('span', { className: 'volume' }, el('img', { src: `/b/${b.id}/t/1.jpg`, alt: '', loading: 'lazy' })) : jobCard(b));
  if (ready) Object.assign(cover, { href: '/b/' + b.id, onclick: (e) => fly(e, b, cover.querySelector('img')), ariaLabel: t('book.open', b) });
  const meta = el('p', { className: 'meta' }, ready ? `${t('book.pages', { n: b.pages })}, ${t('book.views', { n: b.views })}` : formatSize(b.size));
  if (ready && !b.published) meta.append(el('span', {}, el('strong', {}, t('book.unpublished'))));
  if (ready && b.expires) meta.append(el('span', {}, expiry(b)));
  const actions = el('div', { className: 'actions' });
  if (ready) actions.append(el('button', { textContent: t('book.share'), onclick: () => share(b) }), el('button', { textContent: t('book.settings'), onclick: () => openSettings(b) }));
  else if (!sending.has(b.id)) actions.append(el('button', { textContent: t('book.delete'), onclick: () => remove(b).catch((err) => showError(err.message)) }));
  const li = el('li', {}, cover, el('h3', { textContent: b.title }), meta, actions);
  li.dataset.id = b.id; li.dataset.stamp = stamp(b);
  return li;
}
function draw() {
  // Leave unchanged cards alone, so focus and covers stay in place
  const old = new Map([...$('shelf').children].map((li) => [li.dataset.id, li]));
  const next = books.map((b) => { const li = old.get(b.id); return li?.dataset.stamp === stamp(b) ? li : card(b); });
  if (next.length !== old.size || next.some((li, i) => $('shelf').children[i] !== li)) $('shelf').replaceChildren(...next);
  $('shelf-area').hidden = $('to-shelf').hidden = !books.length;
  $('shelf-count').textContent = books.length.toLocaleString(LANG);
  const ready = books.filter((b) => b.status === 'ready'), sum = (k) => ready.reduce((n, b) => n + b[k], 0);
  $('stats').textContent = ready.length ? `${t('book.pages', { n: sum('pages') })}, ${t('book.views', { n: sum('views') })}` : '';
  drawPanel();
}

/* Upload in chunks, resuming from the server's position after a dropped connection */
const showError = (message) => { $('upload-error').textContent = message; };
async function upload(file) {
  const book = await call('/api/books', 'POST', { name: file.name, size: file.size });
  sending.set(book.id, 0); books.unshift(book); focusId = book.id; draw();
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
  } catch (err) { focusId = null; throw err; } finally { sending.delete(book.id); refresh(); }
}
async function uploadAll(list) {
  const files = [...list], isImage = (f) => /^image\/(jpeg|png|webp)$/.test(f.type);
  const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  const images = files.filter(isImage).sort((a, b) => a.name.localeCompare(b.name, LANG, { numeric: true })).slice(0, LIMITS.pages);
  showError(pdfs.length + images.length < files.length ? t('library.skipped') : '');
  scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  if (images.length) {
    panel('job'); $('job-title').textContent = t('job.images', { n: images.length }); $('job-status').textContent = '';
    try { pdfs.push(await imagesToPdf(images, (x) => { $('job-percent').textContent = showPercent(x); $('job-bar').value = x; })); }
    catch { showError(t('error.image')); drawPanel(); }
  }
  for (const f of pdfs) try { await upload(f); } catch (err) { showError(`${f.name}: ${err.message}`); drawPanel(); }
}
$('file').onchange = (e) => { uploadAll([...e.target.files]); e.target.value = ''; };
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); $('hero').classList.add('over'); if (scrollY) scrollTo(0, 0); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('hero').classList.remove('over'); });
addEventListener('drop', (e) => { if (hasFiles(e)) { e.preventDefault(); $('hero').classList.remove('over'); uploadAll(e.dataTransfer.files); } });
addEventListener('paste', (e) => { if (!e.target.matches('input,textarea') && e.clipboardData.files.length) uploadAll(e.clipboardData.files); });
addEventListener('beforeunload', (e) => { if (sending.size) e.preventDefault(); });

/* Settings */
$('s-color').append(...Object.entries(COLORS).map(([name, value]) => {
  const label = el('label', { title: t('color.' + name) }, el('input', { type: 'radio', name: 'color', value, ariaLabel: t('color.' + name) }));
  label.style.background = value;
  return label;
}));
const askDelete = (sure) => { $('s-delete').classList.toggle('sure', sure); $('s-delete').textContent = t(sure ? 'settings.delete_sure' : 'settings.delete'); };
function openSettings(b) {
  current = b; $('settings-error').textContent = ''; askDelete(false);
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
  await call('/api/books/' + b.id, 'DELETE');
  if (focusId === b.id) focusId = null;
  await refresh();
}
$('s-delete').onclick = async () => {
  if (!$('s-delete').classList.contains('sure')) return askDelete(true);
  try { await remove(current); $('settings').close(); } catch (err) { $('settings-error').textContent = err.message; }
};

if (new URLSearchParams(location.search).has('lang')) history.replaceState(null, '', '/');
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
let resizing = 0;
new ResizeObserver(() => { clearTimeout(resizing); resizing = setTimeout(layBook, hero?.flip ? 150 : 0); }).observe($('stage'));
drawPanel(); refresh();
openSoon();
