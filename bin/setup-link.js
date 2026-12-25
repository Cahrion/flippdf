// Prints a one-time link for choosing the library password. Also the way back in after losing it.
import { randomBytes, createHash } from 'node:crypto';
import { setSetting, db } from '../src/db.js';

const code = randomBytes(18).toString('base64url');
setSetting('setup', JSON.stringify({ hash: createHash('sha256').update(code).digest('hex'), expires: Date.now() + 7 * 864e5 }));
db.exec('DELETE FROM session');
console.log(`${process.env.FLIPPDF_URL || 'http://localhost:5620'}/#setup=${code}`);
