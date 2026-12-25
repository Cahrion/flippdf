// Looks for active content in a PDF: scripts, embedded files, media players and commands.
// This turns honest and careless uploads away early. The real guarantee is elsewhere:
// readers only get page images and a PDF redrawn on the server, never the uploaded file.
import { inflateSync } from 'node:zlib';

const ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|SubmitForm|ImportData|GoToE)(?![A-Za-z0-9])/;
const plainNames = (s) => s.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); // /J#53 is /JS

export const isPdf = (head) => /^(\xef\xbb\xbf)?\s{0,16}%PDF-\d/.test(head.toString('latin1'));

// Returns the name of the first active feature found, or null
export function findActiveContent(buf) {
  let at = 0;
  for (;;) {
    const start = buf.indexOf('stream', at);
    const text = plainNames(buf.toString('latin1', at, start < 0 ? buf.length : start));
    const hit = ACTIVE.exec(text);
    if (hit) return hit[1];
    if (start < 0) return null;
    let from = start + 6;
    if (buf[from] === 13) from++;
    if (buf[from] === 10) from++;
    const end = buf.indexOf('endstream', from);
    if (end < 0) return null;
    // Objects can hide in compressed object streams; page content and images are skipped
    if (/\/ObjStm(?![A-Za-z])/.test(text.slice(text.lastIndexOf(' obj') + 1))) {
      try {
        const inner = ACTIVE.exec(plainNames(inflateSync(buf.subarray(from, end), { maxOutputLength: 64 << 20, finishFlush: 2 }).toString('latin1')));
        if (inner) return inner[1];
      } catch {} // encrypted or damaged
    }
    at = end + 9;
  }
}
