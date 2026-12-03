// Builds the unmixing lookup table (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.3): the CPU solver (packages/engine/src/unmix/solve.ts) run on a
// grid of target colours (CIELAB against the paper), each cell independent, in parallel worker threads.
// Deterministic: the same palette and parameters give the same bytes.
//
//   node --import ./tools/brush/register.mjs tools/vision/build-unmix-lut.ts
//
// Writes films/busuanzi-yongmei/assets/vision/unmix_lut.bin (per cell 12 bytes: the nine amounts as round(255 √(c / cmax)), then
// three zero bytes) and unmix_lut.json (grid, cmax, a parameter hash, and statistics).

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { LUT_GRID, lutParamHash } from '../../packages/engine/src/unmix/lut-grid.ts';
import { NP, UNMIX, unmix } from '../../packages/engine/src/unmix/solve.ts';

const { L0, L1, nL, a0, a1, na, b0, b1, nb } = LUT_GRID;
const cells = nL * na * nb;
const at = (i: number, n: number, x0: number, x1: number) => x0 + ((x1 - x0) * i) / (n - 1);

function solveRange(from: number, to: number): { q: Uint8Array; dE: Float32Array } {
  const q = new Uint8Array((to - from) * 12), dE = new Float32Array(to - from);
  for (let k = from; k < to; k++) {
    const iL = k % nL, ia = Math.floor(k / nL) % na, ib = Math.floor(k / (nL * na));
    const t: [number, number, number] = [at(iL, nL, L0, L1), at(ia, na, a0, a1), at(ib, nb, b0, b1)];
    const s = unmix(t);
    for (let j = 0; j < NP; j++) q[(k - from) * 12 + j] = Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, s.c[j] / UNMIX.cmax[j]))));
    dE[k - from] = s.dE;
  }
  return { q, dE };
}

if (!isMainThread) {
  const { from, to } = workerData as { from: number; to: number };
  parentPort!.postMessage(solveRange(from, to));
} else {
  const t0 = performance.now();
  const n = Math.max(1, Math.min(cpus().length, 10));
  const chunk = Math.ceil(cells / n);
  const parts = await Promise.all(
    Array.from({ length: n }, (_, w) => {
      const from = w * chunk, to = Math.min(cells, from + chunk);
      return new Promise<{ q: Uint8Array; dE: Float32Array; from: number }>((res, rej) => {
        const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to }, execArgv: process.execArgv });
        wk.on('message', (m) => res({ ...m, from }));
        wk.on('error', rej);
      });
    }),
  );
  const q = new Uint8Array(cells * 12), dE = new Float32Array(cells);
  for (const p of parts) {
    q.set(p.q, p.from * 12);
    dE.set(p.dE, p.from);
  }
  // statistics: fit error, and how often the set of pigments in use changes between neighbouring cells
  const used = (k: number) => {
    let m = 0;
    for (let j = 0; j < NP; j++) if (q[k * 12 + j] > 0) m |= 1 << j;
    return m;
  };
  let flips = 0, pairs = 0;
  for (let k = 0; k < cells; k++) {
    const iL = k % nL, ia = Math.floor(k / nL) % na;
    if (iL + 1 < nL) { pairs++; if (used(k) !== used(k + 1)) flips++; }
    if (ia + 1 < na) { pairs++; if (used(k) !== used(k + nL)) flips++; }
  }
  const sorted = Float32Array.from(dE).sort();
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const out = join(root, 'assets', 'yongmei', 'vision');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'unmix_lut.bin'), q);
  const meta = {
    grid: LUT_GRID,
    cmax: UNMIX.cmax,
    encoding: 'per cell 12 bytes: round(255 sqrt(c / cmax)) for the nine pigments in palette order, 3 zero bytes; L fastest, then a, then b',
    hash: lutParamHash(),
    sha256: createHash('sha256').update(q).digest('hex'),
    stats: {
      cells,
      dE_median: sorted[Math.floor(cells / 2)],
      dE_p90: sorted[Math.floor(cells * 0.9)],
      flipRate: flips / pairs,
      seconds: (performance.now() - t0) / 1000,
      workers: n,
    },
  };
  writeFileSync(join(out, 'unmix_lut.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(JSON.stringify(meta.stats));
}
