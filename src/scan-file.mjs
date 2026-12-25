// Runs as its own process, so a large file neither blocks the server nor stays in its memory.
import { readFileSync } from 'node:fs';
import { findActiveContent } from './scan.js';
process.stdout.write(findActiveContent(readFileSync(process.argv[2])) || '');
