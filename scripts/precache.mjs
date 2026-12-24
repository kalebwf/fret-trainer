// Runs after `vite build`: lists every built file in sw.js so the whole app is saved for offline use.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [relative(dist, p)];
  });
// alphaTab's worker draws sheet music, which this app doesn't use (1.2 MB saved on the phone).
const files = walk(dist)
  .filter((f) => f !== 'sw.js' && !/^\.|alphaTab\.worker/.test(f))
  .sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(dist, f)));
const sw = join(dist, 'sw.js');
hash.update(readFileSync(sw));
const build = hash.digest('hex').slice(0, 10);
writeFileSync(sw, readFileSync(sw, 'utf8').replace('__BUILD__', build).replace('__FILES__', JSON.stringify(files)));
writeFileSync(join(dist, '.nojekyll'), '');
console.log(`offline: ${files.length} files, build ${build}`);
