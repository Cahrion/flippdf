// The share dialog, used by the library and the reader
function qrPath(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text); qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return { d, size: size + 4 };
}
function openShare({ url, title, ratio, page }) {
  const get = (id) => document.getElementById(id);
  const fill = () => {
    const link = url + (page && get('share-page').checked ? '#p=' + page : '');
    get('share-link').value = link;
    const { d, size } = qrPath(link);
    get('share-qr').innerHTML = `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#2c1030" d="${d}"/></svg>`;
    const u = encodeURIComponent(link), s = encodeURIComponent(title);
    const targets = [['WhatsApp', `https://wa.me/?text=${s}%20${u}`], ['Telegram', `https://t.me/share/url?url=${u}&text=${s}`], ['X', `https://x.com/intent/post?text=${s}&url=${u}`], [t('share.email'), `mailto:?subject=${s}&body=${u}`]]
      .map(([name, href]) => Object.assign(document.createElement('a'), { textContent: name, href, target: '_blank', rel: 'noopener' }));
    if (navigator.share) targets.push(Object.assign(document.createElement('button'), { type: 'button', textContent: t('share.more'), onclick: () => navigator.share({ title, url: link }).catch(() => {}) }));
    targets.push(Object.assign(document.createElement('button'), { type: 'button', textContent: t('share.qr_save'), onclick: () => saveQr(link, title) }));
    get('share-targets').replaceChildren(...targets);
    const safe = title.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
    get('share-embed').value = `<iframe src="${link}" title="${safe}" style="width:100%;aspect-ratio:${((ratio > 1.15 ? 1 : 2) * ratio * .86).toFixed(2)};border:0" allow="fullscreen; clipboard-write" allowfullscreen></iframe>`;
  };
  get('share-page-row').hidden = !page; get('share-page').checked = false;
  if (page) get('share-page-label').textContent = t('share.from_page', { page });
  get('share-page').onchange = fill;
  fill(); get('share').showModal();
}
function saveQr(link, title) {
  const { d, size } = qrPath(link), scale = Math.ceil(1000 / size), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  canvas.width = canvas.height = size * scale;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale); ctx.fillStyle = '#2c1030'; ctx.fill(new Path2D(d));
  Object.assign(document.createElement('a'), { href: canvas.toDataURL('image/png'), download: title.replace(/[\\/:*?"<>|]/g, ' ') + ' QR.png' }).click();
}
document.getElementById('share').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.target.close(); });
