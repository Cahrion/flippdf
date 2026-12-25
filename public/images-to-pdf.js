// Turns photos into one PDF inside the browser, so the server still only accepts PDFs
async function imagesToPdf(files, onProgress) {
  const parts = ['%PDF-1.4\n%\xff\xff\xff\xff\n'].map((s) => Uint8Array.from(s, (c) => c.charCodeAt(0)));
  let length = parts[0].length;
  const offsets = [], kids = [], text = new TextEncoder();
  const add = (x) => { const bytes = typeof x === 'string' ? text.encode(x) : x; parts.push(bytes); length += bytes.length; };
  const object = (id, body) => { offsets[id] = length; add(`${id} 0 obj\n`); for (const b of [body].flat()) add(b); add('\nendobj\n'); };
  let id = 3;
  for (const [i, file] of files.entries()) {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas'), w = canvas.width = Math.round(image.width * scale), h = canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(image, 0, 0, w, h); image.close();
    const jpeg = new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, 'image/jpeg', .88))).arrayBuffer());
    const pw = 595, ph = Math.round(595 * h / w), draw = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`;
    kids.push(`${id} 0 R`);
    object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</I ${id + 1} 0 R>>>>/Contents ${id + 2} 0 R>>`);
    object(id + 1, [`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`, jpeg, '\nendstream']);
    object(id + 2, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
    id += 3;
    onProgress?.((i + 1) / files.length);
  }
  object(1, '<</Type/Catalog/Pages 2 0 R>>');
  object(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`);
  const xref = length;
  add(`xref\n0 ${id}\n0000000000 65535 f \n${Array.from({ length: id - 1 }, (_, i) => String(offsets[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${id}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new File(parts, files[0].name.replace(/\.\w+$/, '') + '.pdf', { type: 'application/pdf' });
}
