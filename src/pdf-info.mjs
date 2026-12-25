// Runs as its own process. Prints page sizes, link areas and the outline as JSON.
import { pathToFileURL } from 'node:url';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

const doc = await getDocument({
  url: pathToFileURL(process.argv[2]).href, disableAutoFetch: true, disableStream: true, // reads only the parts it needs
  verbosity: VerbosityLevel.ERRORS, isEvalSupported: false, useSystemFonts: false, disableFontFace: true,
}).promise;

async function pageOf(dest) {
  try {
    if (typeof dest === 'string') dest = await doc.getDestination(dest);
    if (!dest) return 0;
    return typeof dest[0] === 'number' ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
  } catch { return 0; }
}
const isSafe = (url) => /^(https?:|mailto:|tel:)/i.test(url || '');
const unit = (n) => Math.round(n * 10000); // positions are stored in 1/10000 of the page

const pages = [];
let pageScripts = false;
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i);
  const view = page.getViewport({ scale: 1 });
  const links = [];
  if (await page.getJSActions().catch(() => null)) pageScripts = true;
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'Link') continue;
    const target = isSafe(a.url) ? a.url : a.dest ? await pageOf(a.dest) : 0;
    if (!target) continue;
    const [x1, y1] = view.convertToViewportPoint(a.rect[0], a.rect[1]);
    const [x2, y2] = view.convertToViewportPoint(a.rect[2], a.rect[3]);
    links.push([unit(Math.min(x1, x2) / view.width), unit(Math.min(y1, y2) / view.height),
      unit(Math.abs(x2 - x1) / view.width), unit(Math.abs(y2 - y1) / view.height), target]);
  }
  pages.push({ w: view.width, h: view.height, links });
  page.cleanup();
}

// Reads through encryption and unusual compression, which the byte scan cannot
const active = pageScripts || !!(await doc.getJSActions().catch(() => null)) || !!(await doc.getAttachments().catch(() => null));
const outline = [];
async function walk(items, depth) {
  for (const item of items || []) {
    if (outline.length >= 1000) return;
    const page = await pageOf(item.dest);
    if (page) outline.push([depth, item.title.trim().slice(0, 200), page]);
    if (depth < 3) await walk(item.items, depth + 1);
  }
}
await walk(await doc.getOutline(), 0);
process.stdout.write(JSON.stringify({ pages, outline, active }), () => process.exit(0));
