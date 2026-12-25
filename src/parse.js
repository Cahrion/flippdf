// Reads [width, height] from the frame header of a JPEG
export function jpegSize(buf) {
  for (let i = 2; i < buf.length - 9;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

const decode = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+);/g, (_, e) =>
  ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(+e.slice(1)));

// Turns `pdftotext -bbox` output into [x, y, w, h, word] lists, one per page.
// `sizes` holds the displayed page sizes, which differ from the file's when a page is rotated.
export function parseWords(html, sizes) {
  return html.split('<page ').slice(1).map((page, i) => {
    const w = sizes?.[i]?.w || +/width="([\d.]+)"/.exec(page)[1];
    const h = sizes?.[i]?.h || +/height="([\d.]+)"/.exec(page)[1];
    const words = [];
    for (const m of page.matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([^<]*)</g)) {
      const x = Math.round(m[1] / w * 1e4), y = Math.round(m[2] / h * 1e4);
      if (x < 0 || y < 0 || x > 1e4 || y > 1e4) continue; // outside the crop box
      words.push([x, y, Math.round((m[3] - m[1]) / w * 1e4), Math.round((m[4] - m[2]) / h * 1e4), decode(m[5])]);
    }
    return words;
  });
}
