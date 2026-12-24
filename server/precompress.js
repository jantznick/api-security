/** Build step: write .br and .gz twins next to every text file under the given folders. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function walk(dir) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) walk(full);
    else if (/\.(html|js|mjs|css|json|svg|xml|txt)$/.test(d.name)) {
      const raw = readFileSync(full);
      if (raw.length < 1024) continue;
      writeFileSync(`${full}.br`, zlib.brotliCompressSync(raw));
      writeFileSync(`${full}.gz`, zlib.gzipSync(raw, { level: 9 }));
    }
  }
}
process.argv.slice(2).forEach(walk);
