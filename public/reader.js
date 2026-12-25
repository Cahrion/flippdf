const $ = (id) => document.getElementById(id);
const BOOK = JSON.parse($('data').textContent), COUNT = BOOK.pages, RATIO = BOOK.width / BOOK.height;
const imageUrl = (size, i) => `/b/${BOOK.id}/${size}/${i + 1}.jpg`;
const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const [red, green, blue] = [1, 3, 5].map((i) => parseInt(BOOK.color.slice(i, i + 2), 16));
document.documentElement.style.setProperty('--ground', BOOK.color);
document.documentElement.classList.toggle('light', red * .3 + green * .59 + blue * .11 > 150);

/* Pages. Only those around the current one keep their images. */
const bookEl = Object.assign(document.createElement('div'), { id: 'book' });
$('shift').append(bookEl);
const pages = Array.from({ length: COUNT }, (_, i) => {
  const page = document.createElement('div');
  page.className = 'page';
  page.setAttribute('role', 'group'); page.setAttribute('aria-label', t('reader.page_n', { page: i + 1 }));
  for (const [x, y, w, h, target] of BOOK.links[i] || []) {
    const a = document.createElement('a');
    a.style.cssText = `left:${x / 100}%;top:${y / 100}%;width:${w / 100}%;height:${h / 100}%`;
    if (typeof target === 'number') { a.href = '#p=' + target; a.ariaLabel = t('reader.go_to', { page: target }); }
    else { a.href = target; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.title = target; }
    page.append(a);
  }
  return page;
});
let current = 0, single = false, pageWidth = 0, zoom = 1, panX = 0, panY = 0;
const RANK = { t: 0, m: 1, l: 2 };
function loadImage(i, size) {
  const page = pages[i];
  if (!page || RANK[page.dataset.size] >= RANK[size] || page.dataset.wanted === size) return;
  page.dataset.wanted = size;
  const img = new Image();
  img.alt = ''; img.draggable = false;
  img.onload = () => {
    if (page.dataset.wanted === undefined || RANK[page.dataset.size] >= RANK[size]) return;
    if (Math.abs(img.naturalWidth / img.naturalHeight / RATIO - 1) < .01) img.style.objectFit = 'fill'; // hides rounding slivers
    page.querySelector(':scope>img')?.remove(); page.prepend(img); page.dataset.size = size; page.dispatchEvent(new Event('drawn'));
  };
  img.onerror = () => { if (page.dataset.wanted === size) delete page.dataset.wanted; };
  img.src = imageUrl(size, i);
}
function loadAround() {
  for (let i = 0; i < COUNT; i++) {
    const distance = Math.abs(i - current), { dataset } = pages[i];
    if (distance <= 6) { if (!dataset.size && !dataset.wanted) loadImage(i, 't'); if (!dataset.size || dataset.size === 't') loadImage(i, 'm'); }
    else if (distance > 14 && dataset.wanted) { pages[i].querySelector(':scope>img')?.remove(); delete dataset.size; delete dataset.wanted; }
  }
  loadSharp();
}
const loadSharp = () => { if (zoom > 1.2 && BOOK.large) for (const i of visible()) loadImage(i, 'l'); };
const visible = () => flip.sides(flip.first(current)).filter((i) => i !== null);

/* The last page of the 50 books read most recently, so a book reopens where it was left */
let places = {};
try { places = JSON.parse(store.get('flip-places')) || {}; } catch {}
const leftAt = places[BOOK.id] || 0;
let started = false;
function remember(i) {
  if (!started) return;
  delete places[BOOK.id];
  if (i) places[BOOK.id] = i;
  store.set('flip-places', JSON.stringify(Object.fromEntries(Object.entries(places).slice(-50))));
}

/* Layout */
const pageFromHash = () => { const m = /[#&]p=(\d+)/.exec(location.hash); return m ? clamp(+m[1], 1, COUNT) - 1 : 0; };
current = pageFromHash();
let layout = store.get('flip-layout'), flip;
function measure() {
  const W = $('stage').clientWidth, H = $('stage').clientHeight, narrow = W < 700;
  if (!W || !H) return;
  const mustBeSingle = COUNT === 1 || W < H;
  single = mustBeSingle || (layout ? layout === 'single' : RATIO > 1.15);
  $('b-layout').disabled = mustBeSingle;
  pageWidth = Math.floor(Math.min((W - (narrow ? 16 : 130)) / (single ? 1 : 2), (H - (narrow ? 20 : 34)) * RATIO));
  const height = Math.floor(pageWidth / RATIO);
  const shape = { width: pageWidth, height, single, index: current };
  if (flip) flip.layout(shape);
  else flip = new Flipbook(bookEl, pages, { ...shape, duration: reducedMotion ? 0 : 950,
    onTurn: (i) => { current = i; playSound(); center(i); update(); }, onTap: tap });
  center(current); setZoom(1); update();
}
/* A closed book (front or back cover alone) sits in the middle of the stage */
function center(i) {
  const a = flip.first(i), x = single ? 0 : a === 0 ? -pageWidth / 2 : a + 1 >= COUNT ? pageWidth / 2 : 0;
  $('shift').style.transform = `translateX(${x}px)`;
}
function update() {
  const shown = visible();
  $('folio').textContent = `${shown.map((i) => i + 1).join('-')} / ${COUNT}`;
  $('slider').value = shown[0] + 1; $('slider').style.setProperty('--at', (COUNT > 1 ? shown.at(-1) === COUNT - 1 ? 1 : shown[0] / (COUNT - 1) : 1) * 100 + '%');
  $('prev').disabled = shown[0] === 0; $('next').disabled = shown.at(-1) === COUNT - 1;
  history.replaceState(null, '', location.pathname + location.search + (shown[0] ? '#p=' + (shown[0] + 1) : ''));
  for (const b of $('side-pages').children) b.setAttribute('aria-current', shown.includes(+b.dataset.i));
  if (!$('side').hidden) $('side-pages').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  remember(shown[0]);
  loadAround();
}
function next() { if (flip.can(1)) flip.next(); }
function prev() { if (flip.can(-1)) flip.prev(); }
// Far pages may not be loaded yet; give their small images a moment, so the turning leaf is not blank
async function goTo(i) {
  const missing = flip.sides(flip.first(i)).filter((n) => n !== null && !pages[n].dataset.size);
  const drawn = missing.map((n) => new Promise((done) => { pages[n].addEventListener('drawn', done, { once: true }); loadImage(n, 't'); }));
  if (drawn.length) await Promise.race([Promise.all(drawn), new Promise((done) => setTimeout(done, 700))]);
  flip.go(i);
}

/* Zoom keeps the point under the cursor in place */
function setZoom(to, cx = $('stage').clientWidth / 2, cy = $('stage').clientHeight / 2) {
  to = clamp(to, 1, 5);
  if (to < 1.04) to = 1;
  panX = cx - (cx - panX) * to / zoom; panY = cy - (cy - panY) * to / zoom; zoom = to;
  place();
}
function place() {
  const W = $('stage').clientWidth, H = $('stage').clientHeight;
  panX = clamp(panX, W - W * zoom, 0); panY = clamp(panY, H - H * zoom, 0);
  $('zoom').style.transform = zoom === 1 ? '' : `translate(${panX}px,${panY}px) scale(${zoom})`;
  $('grab').hidden = zoom === 1;
  $('b-zoom-out').disabled = zoom === 1; $('b-zoom-in').disabled = zoom >= 5;
  loadSharp();
}
const local = (e) => { const r = $('stage').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function linkUnder(e) {
  $('grab').style.pointerEvents = 'none';
  const a = document.elementFromPoint(e.clientX, e.clientY)?.closest('.page a');
  $('grab').style.pointerEvents = '';
  return a;
}
$('stage').addEventListener('wheel', (e) => {
  e.preventDefault();
  if (zoom > 1 && !e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) { panX -= e.deltaX; return place(); }
  setZoom(zoom * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * (e.ctrlKey ? .01 : .003)), ...local(e));
}, { passive: false });

const pointers = new Map();
let pinch = null, press = null, lastTap = 0;
$('stage').addEventListener('pointerdown', (e) => {
  if (e.target.closest('.arrow') || e.button) return;
  document.activeElement?.blur(); // so keys turn pages again after a search
  pointers.set(e.pointerId, local(e));
  press = { x: e.clientX, y: e.clientY, time: Date.now(), moved: false };
  if (pointers.size === 2) { flip.letGo(); const [p, q] = [...pointers.values()]; pinch = { distance: Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, zoom }; }
  if (zoom > 1) $('grab').classList.add('held');
}, true);
addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) { if (zoom > 1 && e.target === $('grab')) $('grab').classList.toggle('link', !!linkUnder(e)); return; }
  const before = pointers.get(e.pointerId), now = local(e);
  pointers.set(e.pointerId, now);
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) press.moved = true;
  if (pinch && pointers.size === 2) {
    const [p, q] = [...pointers.values()];
    panX += (now[0] - before[0]) / 2; panY += (now[1] - before[1]) / 2;
    setZoom(pinch.zoom * Math.hypot(p[0] - q[0], p[1] - q[1]) / pinch.distance, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  } else if (zoom > 1 && pointers.size === 1) { panX += now[0] - before[0]; panY += now[1] - before[1]; place(); }
});
function release(e) {
  if (!pointers.delete(e.pointerId)) return;
  $('grab').classList.remove('held');
  const pinched = !!pinch;
  if (!pointers.size) pinch = null;
  if (e.type === 'pointercancel' || pinched || press.moved || Date.now() - press.time > 400) return;
  if (zoom === 1) return; // the book reports its own taps
  const a = linkUnder(e);
  if (a) return a.click();
  if (e.pointerType === 'mouse' || doubleTap()) setZoom(1);
}
const doubleTap = () => { const twice = Date.now() - lastTap < 320; lastTap = twice ? 0 : Date.now(); return twice; };
/* The outer edges turn the page, the middle zooms: one click with a mouse, two taps with a finger */
function tap(e, { edge, way }) {
  if (pinch || zoom > 1) return;
  if (edge && flip.can(way)) return way > 0 ? next() : prev();
  if (e.pointerType === 'mouse') setZoom(2.2, ...local(e));
  else if (doubleTap()) setZoom(2.5, ...local(e));
}
addEventListener('pointerup', release); addEventListener('pointercancel', release);

/* Sound: a short paper rustle made on the fly */
let soundOn = store.get('flip-sound') !== '0', audio = null;
function playSound() {
  if (!soundOn || !navigator.userActivation?.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    const length = audio.sampleRate * .42 | 0, buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) { const x = i / length; data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x) ** 2 * (.55 + .45 * Math.sin(x * 34)); }
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer; filter.type = 'bandpass'; filter.Q.value = .7;
    filter.frequency.setValueAtTime(1500, audio.currentTime); filter.frequency.linearRampToValueAtTime(3800, audio.currentTime + .4);
    gain.gain.value = .13; source.connect(filter).connect(gain).connect(audio.destination); source.start();
  } catch {}
}
const showSound = () => { $('b-sound').classList.toggle('muted', !soundOn); $('b-sound').setAttribute('aria-pressed', soundOn); };
$('b-sound').onclick = () => { soundOn = !soundOn; store.set('flip-sound', soundOn ? '1' : '0'); showSound(); playSound(); };
showSound();

/* Side panel */
const TABS = ['pages', 'outline', 'search'];
function openTab(name) {
  const close = !name || (!$('side').hidden && $('side').dataset.tab === name);
  $('side').hidden = close; $('side').dataset.tab = name || '';
  for (const tab of TABS) { $('side-' + tab).hidden = tab !== name; $('b-' + tab).setAttribute('aria-expanded', tab === name && !close); }
  if (close) return;
  if (name === 'pages' && !$('side-pages').children.length) $('side-pages').append(...pages.map((_, i) => {
    const b = document.createElement('button'), img = new Image();
    img.loading = 'lazy'; img.alt = ''; img.src = imageUrl('t', i);
    b.dataset.i = i; b.ariaLabel = t('reader.go_to', { page: i + 1 }); b.append(img, i + 1); b.onclick = () => choose(i);
    return b;
  }));
  if (name === 'search') { $('search-box').focus(); loadText().catch(() => {}); }
  update();
}
function choose(i) { if (innerWidth <= 760) openTab(null); goTo(i); }
$('side-pages').style.setProperty('--ratio', RATIO);
for (const tab of TABS) $('b-' + tab).onclick = () => openTab(tab);
function row(content, i, depth = 0) {
  const li = document.createElement('li'), b = document.createElement('button'), text = document.createElement('span'), no = document.createElement('b');
  text.append(...content); text.style.paddingLeft = depth * 14 + 'px'; no.textContent = i + 1;
  b.append(text, no); b.onclick = () => choose(i); li.append(b);
  return li;
}
if (BOOK.outline.length) {
  $('b-outline').hidden = false;
  $('side-outline').append(...BOOK.outline.map(([depth, title, page]) => row([title], page - 1, depth)));
}

/* Search ignores case and accents */
const fold = (s) => s.toLocaleLowerCase(LANG).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i');
let loading = null, index = [];
const loadText = () => loading ??= fetch(`/b/${BOOK.id}/text.json`).then((r) => { if (!r.ok) throw r.status; return r.json(); })
  .then((all) => { index = all.map((words) => { let text = ''; const starts = words.map((w) => { const at = text.length; text += fold(w[4]) + ' '; return at; }); return { text, starts, words }; }); })
  .catch((err) => { loading = null; throw err; });
async function search() {
  const query = fold($('search-box').value.trim().replace(/\s+/g, ' '));
  const show = (status, rows = []) => { $('search-status').textContent = status; $('search-results').replaceChildren(...rows); };
  for (const m of document.querySelectorAll('.page mark')) m.remove();
  show('');
  if (query.length < 2) return;
  try { await loadText(); } catch { return show(t('search.failed')); }
  if (!index.some((p) => p.words.length)) return show(t('search.scanned'));
  let n = 0; const rows = [];
  index.forEach(({ text, starts, words }, i) => {
    let listed = false;
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
      const from = starts.findLastIndex((s) => s <= at), to = starts.findLastIndex((s) => s < at + query.length);
      if (++n <= 2000) for (const [x, y, w, h] of words.slice(from, to + 1)) {
        const mark = document.createElement('mark');
        mark.style.cssText = `left:${x / 100}%;top:${y / 100}%;width:${w / 100}%;height:${h / 100}%`;
        pages[i].append(mark);
      }
      if (listed) continue;
      listed = true;
      const say = (a, b) => words.slice(Math.max(0, a), b).map((w) => w[4]).join(' '), hit = document.createElement('em');
      hit.textContent = say(from, to + 1);
      rows.push(row([say(from - 5, from) + ' ', hit, ' ' + say(to + 1, to + 7)], i));
    }
  });
  show(n ? t('search.found', { n, pages: rows.length }) : t('search.none'), rows);
}
let typing = 0;
$('search-box').oninput = () => { clearTimeout(typing); typing = setTimeout(search, 250); };
$('search-box').onkeydown = (e) => { if (e.key === 'Escape' && !e.target.value) openTab(null); };
$('search-form').onsubmit = (e) => { e.preventDefault(); clearTimeout(typing); search(); };

/* Buttons and keys */
$('prev').onclick = prev; $('next').onclick = next;
$('b-zoom-in').onclick = () => setZoom(zoom * 1.5); $('b-zoom-out').onclick = () => setZoom(zoom / 1.5);
$('b-layout').onclick = () => { layout = single ? 'double' : 'single'; store.set('flip-layout', layout); measure(); };
$('slider').max = COUNT; $('slider').disabled = COUNT === 1;
$('slider').oninput = () => { $('folio').textContent = `${$('slider').value} / ${COUNT}`; };
$('slider').onchange = () => { goTo($('slider').value - 1); $('slider').blur(); };
if (BOOK.downloadable) { $('b-download').hidden = false; $('b-download').href = `/b/${BOOK.id}/download`; }
if (document.fullscreenEnabled) $('b-fullscreen').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
else $('b-fullscreen').hidden = true;
$('b-share').onclick = () => openShare({ url: `${location.origin}/b/${BOOK.id}`, title: document.title, ratio: RATIO, page: visible()[0] + 1 });

/* Automatic page turning stops at the end or as soon as the reader takes over */
let playing = 0;
function play(on) {
  clearInterval(playing); playing = 0;
  $('b-play').classList.toggle('muted', on); $('b-play').setAttribute('aria-pressed', on);
  if (!on) return;
  if (visible().at(-1) === COUNT - 1) goTo(0); else next();
  playing = setInterval(() => { if (visible().at(-1) === COUNT - 1) play(false); else next(); }, 4500);
}
$('b-play').onclick = () => play(!playing);
$('b-play').hidden = COUNT === 1;
$('stage').addEventListener('pointerdown', () => { if (playing) play(false); }, true);

/* Page preview above the slider */
function peek(i) {
  $('peek').hidden = i === null;
  if (i === null) return;
  $('peek').querySelector('img').src = imageUrl('t', i); $('peek').querySelector('span').textContent = i + 1;
  $('peek').style.left = (COUNT > 1 ? i / (COUNT - 1) : 0) * 100 + '%';
}
$('slider').addEventListener('pointermove', (e) => { const r = $('slider').getBoundingClientRect(); if (COUNT > 1) peek(Math.round(clamp((e.clientX - r.left - 9) / (r.width - 18), 0, 1) * (COUNT - 1))); });
for (const type of ['pointerleave', 'pointercancel', 'change', 'blur']) $('slider').addEventListener(type, () => peek(null));
$('ambient').style.backgroundImage = `url(${imageUrl('t', 0)})`;

addEventListener('hashchange', () => goTo(pageFromHash()));
addEventListener('keydown', (e) => {
  if ($('share').open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,select')) return;
  const action = { ArrowRight: next, PageDown: next, ' ': next, ArrowLeft: prev, PageUp: prev, Home: () => goTo(0), End: () => goTo(COUNT - 1),
    '+': () => setZoom(zoom * 1.5), '-': () => setZoom(zoom / 1.5), Escape: () => (zoom > 1 ? setZoom(1) : openTab(null)), f: () => $('b-fullscreen').click() }[e.key];
  if (!action || (e.key === ' ' && e.target.matches('button,a'))) return;
  e.preventDefault(); action();
});

/* In full screen and while playing, the controls step back until the pointer moves */
let resting = 0;
function wake() {
  document.body.classList.remove('quiet'); clearTimeout(resting);
  resting = setTimeout(() => { if ((playing || document.fullscreenElement) && $('side').hidden && !$('share').open) document.body.classList.add('quiet'); }, 2600);
}
for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'fullscreenchange']) addEventListener(type, wake, true);

openTab(null);
let measured = $('stage').clientWidth + 'x' + $('stage').clientHeight, waiting = 0, touched = false;
measure();
new ResizeObserver(() => {
  const size = $('stage').clientWidth + 'x' + $('stage').clientHeight;
  if (size === measured) return;
  measured = size; clearTimeout(waiting); waiting = setTimeout(measure, flip ? 120 : 0);
}).observe($('stage'));

/* A cover that flew in from the shelf lands here, then the book opens by itself */
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { once: true, capture: true });
let flight = null;
try { flight = JSON.parse(sessionStorage.getItem('flip-flight')); sessionStorage.removeItem('flip-flight'); } catch {}
if (!current && !reducedMotion && COUNT > 1 && flip) {
  const landed = flight?.id === BOOK.id;
  if (landed) {
    const r = pages[0].getBoundingClientRect(), dx = flight.x - r.left - r.width / 2, dy = flight.y - r.top - r.height / 2;
    $('shift').animate([{ translate: `${dx}px ${dy}px`, scale: flight.h / r.height }, { translate: '0 0', scale: 1 }], { duration: 320, easing: 'ease-out' });
  }
  setTimeout(() => { if (!touched && !current && !document.hidden) { started = true; if (leftAt > 1 && leftAt < COUNT) goTo(leftAt); else if (single) flip.hint(); else next(); } }, landed ? 420 : 900);
} else started = true;
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { started = true; }, { once: true, capture: true });
// Inside another site the logo opens the app in its own tab
if (window.top !== window) { $('home').target = '_blank'; $('home').rel = 'noopener'; document.body.classList.add('framed'); }

// Count one view per visitor, book and day
const viewKey = 'flip-view-' + BOOK.id, today = new Date().toDateString();
if (store.get(viewKey) !== today) { fetch(`/b/${BOOK.id}/view`, { method: 'POST' }).catch(() => {}); store.set(viewKey, today); }
