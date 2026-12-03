// V3 check (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.3): the real-time path (table lookup + K LM steps) against the reference
// solver, on targets the palette can paint (random recipes) and on the grid's mid-cells (anything).
//
//   node --import ./tools/brush/register.mjs tools/vision/check-unmix-lut.ts

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UnmixLut } from '../../packages/engine/src/unmix/lut.ts';
import { LUT_GRID } from '../../packages/engine/src/unmix/lut-grid.ts';
import { NP, UNMIX, paintLab, unmix, type Solution } from '../../packages/engine/src/unmix/solve.ts';
import type { V3 } from '../../packages/engine/src/pigments/spectral.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lut = new UnmixLut(new Uint8Array(readFileSync(join(root, 'films/busuanzi-yongmei/assets/vision/unmix_lut.bin'))));

// deterministic PRNG (mulberry32)
let seed = 12345;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const used = (c: ArrayLike<number>) => {
  let m = 0;
  for (let j = 0; j < NP; j++) if (c[j] > 0.01) m |= 1 << j;
  return m;
};
const q = (a: number[], f: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))];

function run(name: string, targets: V3[]) {
  const ref: Solution[] = targets.map((t) => unmix(t));
  console.log(`\n${name}: ${targets.length} targets; reference ΔE median ${q(ref.map((s) => s.dE), 0.5).toFixed(2)}, p90 ${q(ref.map((s) => s.dE), 0.9).toFixed(2)}`);
  const sets = targets.map((t) => lut.cornerSets(t).length);
  console.log(`  distinct corner sets per target: mean ${(sets.reduce((a, b) => a + b, 0) / sets.length).toFixed(2)}, p90 ${q(sets, 0.9)}, max ${Math.max(...sets)}`);
  console.log('  mode          K   ΔE med   ΔE p90   ΔE − ref p90   F − ref p90   same pigments   ms/solve');
  const modes: [string, number, number, number][] = [
    ['union', 4, 0, 6], ['all sets', 2, 8, 6], ['all sets', 4, 8, 6], ['best 2', 2, 2, 3], ['best 2', 4, 2, 3], ['best 2', 4, 2, 6], ['best 1', 4, 1, 3], ['best 3', 4, 3, 3],
  ];
  for (const [mode, K, keep, att] of modes) {
    const t0 = performance.now();
    const sol = targets.map((t) => lut.solve(t, K, mode === 'union', keep, att));
    const ms = (performance.now() - t0) / targets.length;
    const dE = sol.map((s) => s.dE), ddE = sol.map((s, i) => s.dE - ref[i].dE), dF = sol.map((s, i) => s.F - ref[i].F);
    const same = sol.filter((s, i) => used(s.c) === used(ref[i].c)).length / sol.length;
    console.log(`  ${(mode + ' ×' + att).padEnd(12)}  ${K}  ${q(dE, 0.5).toFixed(2).padStart(7)}  ${q(dE, 0.9).toFixed(2).padStart(7)}  ${q(ddE, 0.9).toFixed(2).padStart(13)}  ${q(dF, 0.9).toFixed(2).padStart(12)}  ${(100 * same).toFixed(0).padStart(13)} %  ${ms.toFixed(2).padStart(9)}`);
  }
}

// paintable: random recipes of 1–3 pigments (minerals at a layer or not at all)
const paintable: V3[] = [];
for (let i = 0; i < 400; i++) {
  const c = new Float64Array(NP);
  const n = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const j = Math.floor(rnd() * NP);
    c[j] = Math.max(UNMIX.cmin[j], UNMIX.cmax[j] * 0.6 * rnd() ** 2);
  }
  paintable.push(paintLab(c));
}
run('paintable targets (random recipes)', paintable);

// anything: random points between grid nodes, inside the grid
const G = LUT_GRID;
const any: V3[] = [];
for (let i = 0; i < 400; i++) any.push([G.L0 + (G.L1 - G.L0) * rnd(), G.a0 + (G.a1 - G.a0) * rnd(), G.b0 + (G.b1 - G.b0) * rnd()]);
run('arbitrary targets in the grid', any);
