// 她的红 on a plum's flower, 没骨 over its 蛤粉 (yamei.ts: the 消寒花 after their nights; duanqiao.ts: the old plum
// in A′). Each petal a dab of 胭朱 fitted to it and a little past its edge, so the colour runs out into the damp
// round the white (洇) — no white rim, no stamped edge; each petal its own (its size, its turn, how much colour the
// brush let go: thick here, thin there); then, while it is wet, a deeper dot into the heart (心深). Five equal discs
// of one red read as a sticker.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { Dab, V2 } from '@runzhi/engine/paint/frame/swath';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** an ellipse fitted to a petal seen as `poly` (around its flower's centre at c): its middle, half-axes, and the
 *  angle of its long axis turned to point out from the heart */
function fit(poly: V2[], c: V2) {
  const n = poly.length;
  let mx = 0, my = 0, sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of poly) {
    mx += x / n;
    my += y / n;
  }
  for (const [x, y] of poly) {
    sxx += (x - mx) ** 2 / n;
    sxy += ((x - mx) * (y - my)) / n;
    syy += (y - my) ** 2 / n;
  }
  const m = (sxx + syy) / 2, q = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy), th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const a = Math.sqrt(2 * (m + q)), b = Math.sqrt(2 * Math.max(m - q, 0));
  const out = Math.cos(th) * mx + Math.sin(th) * my >= 0 ? th : th + Math.PI;
  return { x: c[0] + mx, y: c[1] + my, a, b, out };
}

export interface RedOpts {
  /** how far past the petal the colour goes (× the fitted ellipse; default 1.4) */
  k?: number;
  /** how much colour a petal takes, at its middle (the fine part's units; each petal 0.7 … 1.3 × it) */
  ink: number;
  /** how wet the dab is (default 0.66) */
  sat?: number;
  /** the heart's dot: how much deeper than the petals (× ink; default 1.6), and how long after them (s) */
  heart?: number;
  heartAfter?: number;
  /** when each petal comes (its index in the flower), default all at t */
  at?: (j: number) => number;
  /** how ragged each dab's edge (Dab.rag; default 0.45) */
  rag?: number;
  /** the pale wash over the whole flower once its petals are in, across (× its size; default 0.98) */
  fill?: number;
}

/** a flower's petals (polys round c, as flowerShadow gives them) dyed her red at t: the petal dabs, and its heart */
export function redFlower(polys: V2[][], c: V2, size: number, t: number, seed: number, o: RedOpts): { petals: Dab[]; heart: Dab | null } {
  const r = rng(seed), U = (a: number, b: number) => a + (b - a) * r();
  const k = o.k ?? 1.4, sat = o.sat ?? 0.66, rag = o.rag ?? 0.45;
  const petals = polys.map((poly, j): Dab => {
    const f = fit(poly, c), s = k * U(0.88, 1.14);
    return {
      x: r3(f.x), y: r3(f.y), long: r3(1.7 * s * f.a), wide: r3(Math.max(1.6 * s * f.b * U(0.85, 1.1), 0.5)), angle: r3(f.out + U(-0.22, 0.22)),
      sat: r3(sat * U(0.9, 1.08)), t: r3(o.at ? o.at(j) : t), ink: [0, r3(o.ink * U(0.7, 1.3))], rag,
    };
  });
  // (and once the flower's petals are all in, a pale wash over the whole of it, wetter than nothing but less wet than
  // they: it fills only what they left — the white's rim between them, which read as a cut-out's edge. Within the
  // flower, ragged: laid wider and wetter it ran a ring past the petals whose tide line dried dark — at night a pink
  // glow and a dark ring round each flower, a sticker's)
  const last = Math.max(...petals.map((p) => p.t));
  if (polys.length > 1)
    petals.push({ x: r3(c[0]), y: r3(c[1]), long: r3((o.fill ?? 0.98) * size), wide: r3(0.94 * (o.fill ?? 0.98) * size), angle: r3(U(0, Math.PI)), sat: r3(0.38 * sat), t: r3(last), ink: [0, r3(0.32 * o.ink)], rag });
  // (a bud's one round is its own heart: no dot)
  const heart = polys.length < 2 ? null : {
    x: r3(c[0] + U(-0.04, 0.04) * size), y: r3(c[1] + U(-0.04, 0.04) * size), long: r3(0.42 * size), wide: r3(0.36 * size), angle: r3(U(0, Math.PI)),
    sat: 0.7, t: r3(last + (o.heartAfter ?? 0.2)), ink: [0, r3(o.ink * (o.heart ?? 1.6))] as V2,
  };
  return { petals, heart };
}
