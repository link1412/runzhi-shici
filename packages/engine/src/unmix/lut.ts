// The real-time unmixing path (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.3), on the CPU: what the GPU pass does per pixel.
//
//   target CIELAB → trilinear lookup in the precomputed table (sqrt-coded amounts) → for each distinct set of
//   pigments at the cell's 8 corners, a few projected Levenberg–Marquardt steps of the reference solver from the
//   interpolated amounts, with that set fixed → the set with the lowest objective (fixed charges included).
//
// Stateless (no warm start from the previous frame), so any frame can be rendered alone and seeks are exact; the
// table carries the expensive part (the many starts and the choice of pigments), the steps take out the error of
// interpolating between cells. Bytes come from tools/vision/build-unmix-lut.ts.

import { LUT_GRID } from './lut-grid';
import { NP, UNMIX, refine, type Solution, type UnmixParams } from './solve';
import type { V3 } from '../pigments/spectral';

/** least amount of a wash (no cmin) that the lookup counts as used, coats */
export const WASH_EPS = 1e-3;

export class UnmixLut {
  readonly bytes: Uint8Array;
  readonly p: UnmixParams;
  constructor(bytes: Uint8Array, p: UnmixParams = UNMIX) {
    const { nL, na, nb } = LUT_GRID;
    if (bytes.length !== nL * na * nb * 12) throw new Error(`unmix LUT: ${bytes.length} bytes, expected ${nL * na * nb * 12}`);
    this.bytes = bytes;
    this.p = p;
  }

  /** amounts (coats) interpolated at target t: trilinear in √amount, clamped to the grid */
  lookup(t: V3, out: Float64Array = new Float64Array(NP)): Float64Array {
    const G = LUT_GRID;
    const fx = (v: number, x0: number, x1: number, n: number) => Math.min(n - 1, Math.max(0, ((v - x0) / (x1 - x0)) * (n - 1)));
    const x = fx(t[0], G.L0, G.L1, G.nL), y = fx(t[1], G.a0, G.a1, G.na), z = fx(t[2], G.b0, G.b1, G.nb);
    const i0 = Math.min(G.nL - 2, Math.floor(x)), j0 = Math.min(G.na - 2, Math.floor(y)), k0 = Math.min(G.nb - 2, Math.floor(z));
    const u = x - i0, v = y - j0, w = z - k0;
    out.fill(0);
    for (let c = 0; c < 8; c++) {
      const di = c & 1, dj = (c >> 1) & 1, dk = (c >> 2) & 1;
      const wt = (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w);
      const base = ((k0 + dk) * G.na * G.nL + (j0 + dj) * G.nL + (i0 + di)) * 12;
      for (let p = 0; p < NP; p++) out[p] += (wt * this.bytes[base + p]) / 255;
    }
    for (let p = 0; p < NP; p++) out[p] = out[p] * out[p] * this.p.cmax[p];
    return out;
  }

  /** the set of pigments used by an interpolated recipe, as refine() takes it (−1 off, else the lower bound) */
  maskOf(c: ArrayLike<number>, out: Float64Array = new Float64Array(NP)): Float64Array {
    for (let p = 0; p < NP; p++) {
      const m = this.p.cmin[p];
      out[p] = c[p] > (m > 0 ? 0.5 * m : WASH_EPS) ? m : -1;
    }
    return out;
  }

  /** the distinct sets of pigments used at the 8 cell corners around t (bitmasks, corner order) */
  cornerSets(t: V3): number[] {
    const G = LUT_GRID;
    const fx = (v: number, x0: number, x1: number, n: number) => Math.min(n - 1, Math.max(0, ((v - x0) / (x1 - x0)) * (n - 1)));
    const i0 = Math.min(G.nL - 2, Math.floor(fx(t[0], G.L0, G.L1, G.nL)));
    const j0 = Math.min(G.na - 2, Math.floor(fx(t[1], G.a0, G.a1, G.na)));
    const k0 = Math.min(G.nb - 2, Math.floor(fx(t[2], G.b0, G.b1, G.nb)));
    const sets: number[] = [];
    for (let c = 0; c < 8; c++) {
      const base = ((k0 + ((c >> 2) & 1)) * G.na * G.nL + (j0 + ((c >> 1) & 1)) * G.nL + (i0 + (c & 1))) * 12;
      let m = 0;
      for (let p = 0; p < NP; p++) if (this.bytes[base + p] > 0) m |= 1 << p;
      if (!sets.includes(m)) sets.push(m);
    }
    return sets;
  }

  /** The GPU pass: each distinct pigment set of the cell's corners, started from the interpolated amounts, gets one
   *  LM step; the `keep` best (objective with fixed charges) get `iters − 1` more; the lowest objective wins, as in
   *  the reference's settle step. `attempts` bounds the damping increases per step (a converged step stops early).
   *  `union` instead takes one set, the interpolated amounts' own (cheaper, but it keeps traces the reference would
   *  drop). */
  solve(t: V3, iters = 4, union = false, keep = 2, attempts = 3): Solution {
    const c0 = this.lookup(t);
    if (union) return refine(t, c0, this.p, iters, this.maskOf(c0), attempts);
    const lo = (m: number) => Float64Array.from({ length: NP }, (_, p) => (m & (1 << p) ? this.p.cmin[p] : -1));
    const first = this.cornerSets(t).map((m) => ({ m, s: refine(t, c0, this.p, Math.min(1, iters), lo(m), attempts) }));
    // stable: ties keep corner order
    first.sort((a, b) => a.s.F - b.s.F);
    let best: Solution | null = null;
    for (const { m, s } of first.slice(0, keep)) {
      const r = iters > 1 ? refine(t, s.c, this.p, iters - 1, lo(m), attempts) : s;
      if (!best || r.F < best.F - 1e-9) best = r;
    }
    return best!;
  }
}

/** fetch the table in the browser (url without extension; Node tools read the file and call the constructor) */
export async function fetchUnmixLut(url: string): Promise<UnmixLut> {
  const r = await fetch(`${url}.bin`);
  if (!r.ok) throw new Error(`unmix LUT: ${r.status} ${url}.bin`);
  return new UnmixLut(new Uint8Array(await r.arrayBuffer()));
}
