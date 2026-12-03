// Unmixing a percept into the painter's pigments (films/busuanzi-yongmei/docs/vision/DESIGN.md §4): the CPU reference.
//
// Given the percept's CIELAB (packages/engine/src/vision/eye.ts, white discounted), find coats c ≥ 0 of the nine palette pigments
// on xuan whose painting (packages/engine/src/pigments/km.ts, viewed under D65) has that colour, with the paper as white:
//
//   minimise  ‖w ∘ ΔE94(Lab(c), t)‖²  +  ∑ cost_j c_j  +  ∑_{used minerals} fixed_j
//   subject to  c_j = 0  or  cmin_j ≤ c_j ≤ cmax_j
//
// The costs are the painter's economy: least paint, ink and washes before minerals (in ΔE² per coat, so they only
// decide between recipes that fit about equally well); a mineral is laid as a layer or not at all (cmin, and a
// fixed charge for taking it up). The colour error is CIE94's (ΔL, ΔC / (1 + 0.045 C*), ΔH / (1 + 0.015 C*) about the
// target): a saturated colour the palette cannot reach gives up chroma before lightness (墨分五色: value first), and
// the compromise does not jump between far-apart recipes that miss it equally in a*b*. The painter's grey is ink: a grey percept is aimed at the 墨 line, not at the
// paper's neutral (墨 on xuan is faintly warm; to the painter it is black, as the paper is white).
// Solver: projected Levenberg–Marquardt (Gauss–Newton with box constraints; a variable at a bound whose gradient
// pushes outward is frozen), finite-difference Jacobian, a few deterministic starts, then each mineral below its
// least amount both dropped and raised. The GPU path runs the same iteration from a lookup table.

import { paintingReflectance, SHEET, type Sheet } from '../pigments/km';
import { PALETTE, PIGMENT_INDEX } from '../pigments/palette';
import { D65_WEIGHTS, spectrum, xyzOf, xyzToLab, type V3 } from '../pigments/spectral';

export const NP = PALETTE.length;

/** bump when the objective or the search changes in a way the parameters do not show (the lookup table's hash) */
export const UNMIX_SOLVER = 'cie94 residual, chroma deadzone, 8 starts + settle (2026-10-19)';

export interface UnmixParams {
  /** cost per coat (ΔE² units), palette order */
  cost: number[];
  /** fixed cost of taking up a pigment at all */
  fixed: number[];
  /** most coats of each */
  cmax: number[];
  /** least coats of a pigment that is used at all (0: any amount). Minerals and 蛤粉 are laid as a layer or not at
   *  all; a few grains of 石青 are not a way to tint a wash (semi-continuous variables) */
  cmin: number[];
  /** weights on CIE94's ΔL, ΔC, ΔH (kL, kC, kH) */
  weights: V3;
  /** chroma differences below this (ΔE units) are not worth a pigment: a fraction of a just-noticeable difference */
  chromaTolerance: number;
  /** percept luminance that becomes the bare paper (the snow) */
  paperWhite: number;
  /** aim grey percepts at the 墨 line (ink is the painter's neutral) */
  inkNeutral: boolean;
}

const byId = (v: Record<string, number>) => PALETTE.map((p) => v[p.id]);

export const UNMIX: UnmixParams = {
  cost: byId({ mo: 0.5, huaqing: 1, zheshi: 1, tenghuang: 1, yanzhi: 1, zhusha: 2, shiqing: 2, shilv: 2, gefen: 2 }),
  fixed: byId({ mo: 0.1, huaqing: 0.3, zheshi: 0.3, tenghuang: 0.3, yanzhi: 0.3, zhusha: 3, shiqing: 3, shilv: 3, gefen: 2 }),
  cmax: byId({ mo: 5, huaqing: 5, zheshi: 5, tenghuang: 5, yanzhi: 5, zhusha: 2, shiqing: 2, shilv: 2, gefen: 1 }),
  cmin: byId({ mo: 0, huaqing: 0, zheshi: 0, tenghuang: 0, yanzhi: 0, zhusha: 0.02, shiqing: 0.02, shilv: 0.03, gefen: 0.05 }),
  weights: [1, 1, 1],
  chromaTolerance: 0.5,
  paperWhite: 0.93,
  inkNeutral: true,
};

/** the bare sheet under D65: the white of the painting's colorimetry */
export const paperXyz = (sheet: Sheet = SHEET): V3 => xyzOf(paintingReflectance(new Float64Array(NP), sheet), D65_WEIGHTS);
const PAPER_XYZ = paperXyz();

const scratch = spectrum();
/** CIELAB of a recipe on the sheet, relative to the bare sheet (paper = L* 100) */
export function paintLab(c: ArrayLike<number>, sheet: Sheet = SHEET, white: V3 = PAPER_XYZ): V3 {
  return xyzToLab(xyzOf(paintingReflectance(c, sheet, scratch), D65_WEIGHTS), white);
}

/** the 墨 line: a*, b* of ink alone against its L*, sampled every 1/16 coat up to 6 coats (L* falling) */
export const INK_LINE: { L: number[]; a: number[]; b: number[] } = (() => {
  const L: number[] = [], a: number[] = [], b: number[] = [];
  const c = new Float64Array(NP);
  for (let i = 0; i <= 96; i++) {
    c[PIGMENT_INDEX.mo] = i / 16;
    const v = paintLab(c);
    L.push(v[0]);
    a.push(v[1]);
    b.push(v[2]);
  }
  return { L, a, b };
})();

/** a*, b* of the 墨 line at lightness L (clamped at its ends) */
export function inkAxis(L: number): [number, number] {
  const T = INK_LINE;
  if (L >= T.L[0]) return [T.a[0], T.b[0]];
  const n = T.L.length - 1;
  if (L <= T.L[n]) return [T.a[n], T.b[n]];
  let i = 0;
  while (T.L[i + 1] > L) i++;
  const t = (T.L[i] - L) / (T.L[i] - T.L[i + 1]);
  return [T.a[i] + (T.a[i + 1] - T.a[i]) * t, T.b[i] + (T.b[i + 1] - T.b[i]) * t];
}

/** the colour the fit sees (kept as a hook: plain CIELAB against the paper) */
const fitLab = (c: ArrayLike<number>, _p: UnmixParams): V3 => paintLab(c);

/** The percept (CIELAB against a perfect white) as a target on the paper: rescaled so paperWhite → the bare paper,
 *  and a near-grey percept moved onto the 墨 line (the painter's grey is ink; weight exp(−(C/6)²), so colours are
 *  matched as they are). Smooth in the percept. */
export function targetOf(percept: V3, p: UnmixParams = UNMIX): V3 {
  const k = Math.cbrt(1 / p.paperWhite);
  // CIELAB scales with the cube root of luminance (above the linear toe): multiply L*+16 and a*, b* alike
  const L = (percept[0] + 16) * k - 16;
  const a = percept[1] * k, b = percept[2] * k;
  if (!p.inkNeutral) return [L, a, b];
  const w = Math.exp(-((a * a + b * b) / 36));
  const [ia, ib] = inkAxis(L);
  return [L, a + w * ia, b + w * ib];
}

export interface Solution {
  c: Float64Array;
  /** objective, colour error (CIE94, weighted, chroma tolerance taken off), and the recipe's CIELAB as fitted */
  F: number;
  dE: number;
  lab: V3;
}

const USED = 1e-6;

/** CIE94 residual about target t (graphic arts kL = 1; SC, SH from the target's chroma): a linear map of ΔLab, so
 *  the Jacobian of the residual is that map applied to the Jacobian of Lab */
function residualOf(t: V3, p: UnmixParams): (L: V3) => V3 {
  const C = Math.hypot(t[1], t[2]);
  const ua = C > 1e-6 ? t[1] / C : 1, ub = C > 1e-6 ? t[2] / C : 0;
  const kC = p.weights[1] / (1 + 0.045 * C), kH = p.weights[2] / (1 + 0.015 * C);
  return (L) => {
    const da = L[1] - t[1], db = L[2] - t[2];
    return [p.weights[0] * (L[0] - t[0]), kC * (da * ua + db * ub), kH * (db * ua - da * ub)];
  };
}

/** objective, colour error and the fitted CIELAB; fixed charges only when asked (they are constant while the set of
 *  pigments in use is) */
function objective(c: Float64Array, t: V3, p: UnmixParams, fixed = true, res = residualOf(t, p)): [number, number, V3] {
  const L = fitLab(c, p);
  const r = res(L);
  const eab = Math.max(0, Math.hypot(r[1], r[2]) - p.chromaTolerance);
  const e2 = r[0] * r[0] + eab * eab;
  let cost = 0;
  for (let j = 0; j < NP; j++) {
    cost += p.cost[j] * c[j];
    if (fixed && c[j] > USED) cost += p.fixed[j];
  }
  return [e2 + cost, Math.sqrt(e2), L];
}

/** solve n×n (row-major) A x = b in place by Gaussian elimination with partial pivoting; false if singular */
function solveLinear(A: Float64Array, b: Float64Array, n: number): boolean {
  for (let k = 0; k < n; k++) {
    let piv = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i * n + k]) > Math.abs(A[piv * n + k])) piv = i;
    if (Math.abs(A[piv * n + k]) < 1e-14) return false;
    if (piv !== k) {
      for (let j = 0; j < n; j++) [A[k * n + j], A[piv * n + j]] = [A[piv * n + j], A[k * n + j]];
      [b[k], b[piv]] = [b[piv], b[k]];
    }
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / A[k * n + k];
      for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j];
    b[i] = s / A[i * n + i];
  }
  return true;
}

/** projected Levenberg–Marquardt from c0. lo[j]: lower bound of a used pigment; −1 = pigment off (held at 0);
 *  attempts: damping increases tried per step before giving up */
export function refine(t: V3, c0: ArrayLike<number>, p: UnmixParams = UNMIX, iters = 30, lo?: ArrayLike<number>, attempts = 6): Solution {
  const lb = (j: number) => (lo ? Math.max(lo[j], 0) : 0);
  const off = (j: number) => !!lo && lo[j] < 0;
  const c = Float64Array.from(c0, (v, j) => (off(j) ? 0 : Math.min(p.cmax[j], Math.max(lb(j), v))));
  const res = residualOf(t, p);
  let [F, dE, L] = objective(c, t, p, false, res);
  let mu = 1e-2;
  const J = new Float64Array(3 * NP), g = new Float64Array(NP);
  const trial = new Float64Array(NP);
  for (let it = 0; it < iters; it++) {
    // chroma inside the tolerance costs nothing: scale the chroma and hue residuals (and their Jacobian rows) by
    // (|Δ| − τ)/|Δ|
    const r0 = res(L);
    const dab = Math.hypot(r0[1], r0[2]);
    const sab = dab > p.chromaTolerance ? (dab - p.chromaTolerance) / dab : 0;
    const sk = [1, sab, sab];
    const r: V3 = [r0[0], sab * r0[1], sab * r0[2]];
    for (let j = 0; j < NP; j++) {
      const h = c[j] + 1e-4 <= p.cmax[j] ? 1e-4 : -1e-4;
      const cj = c[j];
      c[j] = cj + h;
      const rj = res(fitLab(c, p));
      c[j] = cj;
      for (let k = 0; k < 3; k++) J[k * NP + j] = (sk[k] * (rj[k] - r0[k])) / h;
      g[j] = 2 * (J[j] * r[0] + J[NP + j] * r[1] + J[2 * NP + j] * r[2]) + p.cost[j];
    }
    const free: number[] = [];
    for (let j = 0; j < NP; j++) {
      if (off(j)) continue;
      if (c[j] <= lb(j) && g[j] >= 0) continue;
      if (c[j] >= p.cmax[j] && g[j] <= 0) continue;
      free.push(j);
    }
    if (!free.length) break;
    const n = free.length;
    let improved = false;
    for (let attempt = 0; attempt < attempts && !improved; attempt++) {
      const A = new Float64Array(n * n), b = new Float64Array(n);
      for (let a = 0; a < n; a++) {
        const ja = free[a];
        for (let bb = 0; bb < n; bb++) {
          const jb = free[bb];
          A[a * n + bb] = 2 * (J[ja] * J[jb] + J[NP + ja] * J[NP + jb] + J[2 * NP + ja] * J[2 * NP + jb]);
        }
        A[a * n + a] *= 1 + mu;
        A[a * n + a] += 1e-9;
        b[a] = -g[ja];
      }
      if (!solveLinear(A, b, n)) {
        mu *= 10;
        continue;
      }
      trial.set(c);
      for (let a = 0; a < n; a++) trial[free[a]] = Math.min(p.cmax[free[a]], Math.max(lb(free[a]), c[free[a]] + b[a]));
      const [Ft, dEt, Lt] = objective(trial, t, p, false, res);
      if (Ft < F) {
        const dF = F - Ft;
        c.set(trial);
        F = Ft;
        dE = dEt;
        L = Lt;
        mu = Math.max(mu * 0.3, 1e-6);
        improved = true;
        if (dF < 1e-7) it = iters;
      } else mu *= 6;
    }
    if (!improved) break;
  }
  return { c, F: objective(c, t, p, true, res)[0], dE, lab: L };
}

/** deterministic starts: bare paper, 墨 matched to the lightness, the two best single pigments, and 墨 with each of
 *  the four best */
export function unmix(target: V3, p: UnmixParams = UNMIX, iters = 30): Solution {
  const starts: Float64Array[] = [new Float64Array(NP)];
  // 墨 alone at the target's lightness (bisection on coats)
  {
    const mo = PIGMENT_INDEX.mo;
    let lo = 0, hi = p.cmax[mo];
    const c = new Float64Array(NP);
    for (let i = 0; i < 24; i++) {
      c[mo] = 0.5 * (lo + hi);
      if (paintLab(c)[0] > target[0]) lo = c[mo];
      else hi = c[mo];
    }
    starts.push(c);
  }
  const singles: [number, Float64Array][] = [];
  for (let j = 0; j < NP; j++) {
    let best: [number, Float64Array] | null = null;
    for (const a of [0.05, 0.15, 0.4, 1, 2.5]) {
      if (a > p.cmax[j]) continue;
      const c = new Float64Array(NP);
      c[j] = a;
      const F = objective(c, target, p)[0];
      if (!best || F < best[0]) best = [F, c];
    }
    if (best) singles.push(best);
  }
  singles.sort((a, b) => a[0] - b[0]);
  starts.push(singles[0][1], singles[1][1]);
  // ink plus a colour: the 墨 start with each of the four best singles at half strength
  for (let k = 0; k < 4 && k < singles.length; k++) {
    const c = Float64Array.from(starts[1], (v) => v * 0.7);
    singles[k][1].forEach((v, j) => (c[j] += 0.5 * v));
    starts.push(c);
  }
  let best: Solution | null = null;
  for (const s of starts) {
    const sol = settle(target, refine(target, s, p, iters), p, iters);
    if (!best || sol.F < best.F - 1e-9) best = sol;
  }
  return best!;
}

/** Decide which pigments are used. Semi-continuous pigments below their least amount are dropped or raised to it
 *  (each both ways); then pigments are dropped one at a time while that lowers the objective with its fixed charges
 *  (backward elimination). Deterministic. */
export function settle(target: V3, sol: Solution, p: UnmixParams = UNMIX, iters = 30): Solution {
  const lo = new Float64Array(NP);
  const undecided: number[] = [];
  for (let j = 0; j < NP; j++) {
    if (!(sol.c[j] > USED)) lo[j] = -1;
    else if (p.cmin[j] > 0 && sol.c[j] < p.cmin[j]) undecided.push(j);
    else lo[j] = p.cmin[j];
  }
  let best: Solution | null = null;
  let bestLo: Float64Array = lo;
  const n = Math.min(undecided.length, 3);
  for (let mask = 0; mask < 1 << n; mask++) {
    const l = Float64Array.from(lo);
    for (let k = 0; k < undecided.length; k++) l[undecided[k]] = k < n && mask & (1 << k) ? p.cmin[undecided[k]] : -1;
    const s = refine(target, sol.c, p, iters, l);
    if (!best || s.F < best.F - 1e-9) {
      best = s;
      bestLo = l;
    }
  }
  for (;;) {
    let cand: Solution | null = null, candLo: Float64Array | null = null;
    for (let j = 0; j < NP; j++) {
      if (bestLo[j] < 0 || !(best!.c[j] > USED)) continue;
      const l = Float64Array.from(bestLo);
      l[j] = -1;
      const s = refine(target, best!.c, p, iters, l);
      if (s.F < (cand ? cand.F : best!.F) - 1e-9) {
        cand = s;
        candLo = l;
      }
    }
    if (!cand) break;
    best = cand;
    bestLo = candLo as Float64Array;
  }
  return best!;
}

/** which pigments a solution uses and their lower bounds, as refine() takes them (−1 = off) */
export function maskOf(c: ArrayLike<number>, p: UnmixParams = UNMIX): Float64Array {
  return Float64Array.from({ length: NP }, (_, j) => (c[j] > USED ? p.cmin[j] : -1));
}

/** a recipe as text: "墨 1.20 + 花青 0.05" (amounts below eps left out) */
export function recipeText(c: ArrayLike<number>, eps = 0.01): string {
  const parts: string[] = [];
  PALETTE.forEach((pg, j) => {
    if (c[j] > eps) parts.push(`${pg.zh} ${c[j].toFixed(2)}`);
  });
  return parts.length ? parts.join(' + ') : '留白';
}
