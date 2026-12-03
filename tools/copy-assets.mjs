// After vite build: the assets the films fetch (/assets/…) into dist/assets/, mount by mount as the dev server serves
// them (tools/vite-film-plugin.ts assetMounts): films/<dir>/assets → dist/assets/<id>/, packages/engine/assets → dist/assets/.
// Gitignored media (recordings, research references, raw scans) are left out.
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist', 'assets');
const SKIP = [/\.wav$/, /\/audio\/src(\/|$)/, /\/refs(\/|$)/, /\/calligraphy\/raw(\/|$)/, /\.DS_Store$/];
const keep = (src) => !SKIP.some((r) => r.test(src));

cpSync(path.join(ROOT, 'packages/engine/assets'), DIST, { recursive: true, filter: keep });
for (const d of readdirSync(path.join(ROOT, 'films'))) {
  const pj = path.join(ROOT, 'films', d, 'package.json');
  const dir = path.join(ROOT, 'films', d, 'assets');
  if (!existsSync(pj) || !existsSync(dir)) continue;
  const id = JSON.parse(readFileSync(pj, 'utf8')).runzhi?.id;
  if (id) cpSync(dir, path.join(DIST, id), { recursive: true, filter: keep });
}
console.log('assets copied to dist/assets/');
