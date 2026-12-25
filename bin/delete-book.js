// Removes any book, for example after a complaint: npm run delete-book -- <id or link>
import { rmSync } from 'node:fs';
import { db, getBook, bookDir } from '../src/db.js';

const id = /(\w{10})(?:[?#].*)?$/.exec(process.argv[2] || '')?.[1];
const book = id && getBook(id);
if (!book) { console.error('Book not found. Usage: npm run delete-book -- <id or link>'); process.exit(1); }
db.prepare('DELETE FROM book WHERE id=?').run(id);
rmSync(bookDir(id), { recursive: true, force: true });
console.log(`Deleted "${book.title}"`);
