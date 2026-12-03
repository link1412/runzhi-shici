// 老梅: Lu You's old plum by the broken bridge (定妆 断桥孤梅; films/busuanzi-yongmei/docs/paint/frames.md), as the painter plans it —
// a skeleton on the sheet (mm, x right, y up), then the strokes that paint it, by the old rules (plum.md §5,
// 《芥子园画传·梅谱》, 松斋梅谱):
//   干  the old trunk: its two sides in 侧锋, dry and dark (浓, the brush barely wet: 飞白 of itself), broken where
//       the bark turns; a dry rub of 淡墨 inside (擦); short dry strokes across the bark (皴); a knot or two
//   枝  the limbs: 中锋, 浓, a stroke from 折 to 折 (it stops at a node, 顿, and goes on turned), 鼠尾 at the tip
//   梢  the young shoots: long and straight (如箭), 次 or 淡, quick, 出锋
//   花  白梅: 圈花 (plum/flower.ts) in 次墨 with 焦 stamens, open, half open, buds; a few fallen
//   苔  dots of 焦 where the bark is oldest
//   雪  snow along the top of the old wood, 蛤粉 (snowOn)
// The skeleton is laid by hand where the composition wants it (PlumLayout: here the trunk low on the left, the long
// limb trailing right over the water toward the bridge; the cliff-top plum's in yamei.ts), its detail grown by rule
// from a seed (growPlum).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { MoTone } from '@runzhi/engine/paint/ink';
import { budWhite, flowerShadow, flowerStrokes, placeFlower, type FlowerSpec, type FlowerStroke } from '@runzhi/engine/paint/plum/flower';
import type { IntentJson, Part, PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';

export type V = [number, number];

export interface Limb {
  id: string;
  kind: '干' | '枝' | '梢';
  /** base → tip, with its 折 (the points where a stroke stops and the next goes on) */
  pts: V[];
  /** visible width at each point (mm) */
  w: number[];
  /** which of its points are 折 (stroke breaks) */
  breaks: number[];
  tone: MoTone;
}

export interface Bloom {
  at: V;
  spec: FlowerSpec;
}

export interface OldPlum {
  limbs: Limb[];
  blooms: Bloom[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const D = Math.PI / 180;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const len = (a: V) => Math.hypot(a[0], a[1]);
const unit = (a: V): V => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const rot = (a: V, t: number): V => [a[0] * Math.cos(t) - a[1] * Math.sin(t), a[0] * Math.sin(t) + a[1] * Math.cos(t)];

/** a polyline's point and unit heading at arc length l */
function at(p: V[], l: number): { q: V; d: V; i: number } {
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const seg = len(sub(p[i], p[i - 1]));
    if (acc + seg >= l || i === p.length - 1) {
      const f = seg ? Math.min(1, Math.max(0, (l - acc) / seg)) : 0;
      return { q: [p[i - 1][0] + f * (p[i][0] - p[i - 1][0]), p[i - 1][1] + f * (p[i][1] - p[i - 1][1])], d: unit(sub(p[i], p[i - 1])), i };
    }
    acc += seg;
  }
  return { q: p[0], d: [1, 0], i: 1 };
}
const plen = (p: V[]) => p.slice(1).reduce((s, q, i) => s + len(sub(q, p[i])), 0);

/** a limb's width at arc length l (linear between its points) */
function widthAt(L: Limb, l: number) {
  let acc = 0;
  for (let i = 1; i < L.pts.length; i++) {
    const seg = len(sub(L.pts[i], L.pts[i - 1]));
    if (acc + seg >= l || i === L.pts.length - 1) {
      const f = seg ? Math.min(1, Math.max(0, (l - acc) / seg)) : 0;
      return L.w[i - 1] + f * (L.w[i] - L.w[i - 1]);
    }
    acc += seg;
  }
  return L.w[L.w.length - 1];
}

/** subdivide a hand-laid line every `step` mm, the new points pushed aside a little (bark is never straight);
 *  keeps the hand's points (and so the 折) */
function roughen(pts: V[], w: number[], step: number, amp: number, r: () => number): { pts: V[]; w: number[]; keep: number[] } {
  const out: V[] = [pts[0]], ow = [w[0]], keep = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = sub(b, a), L = len(d), n = Math.max(1, Math.round(L / step)), nrm: V = [-d[1] / L, d[0] / L];
    let drift = 0;
    for (let k = 1; k < n; k++) {
      const f = k / n;
      drift = 0.6 * drift + (r() - 0.5) * amp;
      out.push([a[0] + d[0] * f + nrm[0] * drift, a[1] + d[1] * f + nrm[1] * drift]);
      ow.push(w[i - 1] + (w[i] - w[i - 1]) * f);
    }
    out.push(b);
    ow.push(w[i]);
    keep.push(out.length - 1);
  }
  return { pts: out, w: ow, keep };
}

// ------------------------------------------------------------------------------------------------ the skeleton

/** does the segment a–b cross the segment c–d (strictly inside both) */
function crosses(a: V, b: V, c: V, d: V) {
  const r: V = sub(b, a), q: V = sub(d, c), den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-12) return false;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98;
}

/** how a plum is laid on its sheet: its seed; its old wood laid by hand (the trunk, the limbs: each a line through
 *  its 折, its width at each, roughened every `step` mm by up to `amp`); where shoots grow (off which limb, from
 *  and to where along it as shares of its length, about how far apart, how many of those past its middle hang);
 *  which limbs carry flowers on short spurs; where a shoot may not end and a flower may not be; how many of the
 *  flowers are buds and how many half open (shares: default 0.12, 0.26) */
export interface PlumLayout {
  seed: number;
  wood: { id: string; kind: Limb['kind']; pts: V[]; w: number[]; tone: MoTone; step: number; amp: number }[];
  shoots: { on: string; s0: number; s1: number; every: number; hang: number }[];
  spurs: string[];
  shootOut: (p: V) => boolean;
  flowerOut: (p: V) => boolean;
  stages?: [number, number];
  /** a bud at a twig's side set against the twig (its centre this share of the flower's size off the twig's line),
   *  not where an open flower would be (0.38: a bud is half a flower's size — it hung clear of the twig, in the air) */
  budOff?: number;
  /** the flowers made various once placed (their places kept): open ones of three or more together bigger and
   *  turned every way — 正, 侧, 背 with its sepals — a lone one let go to a half-open flower or a bud; all within twice
   *  each other's size (one size and one face over the whole tree read as a stamp pressed again and again) */
  vary?: boolean;
}

/** The old plum, laid for a sheet of 320 × 180 mm: its root at the lower left on the bank, the long limb
 *  trailing right over the water. */
export function growOldPlum(seed = 1168): OldPlum {
  return growPlum({
    seed,
    wood: [
      // the trunk: up from the bank, leaning right, turning back; old, a knot where a limb was lost; its top long
      // dead and broken off
      { id: 'gan', kind: '干', pts: [[44, 12], [50, 29], [46, 46], [54, 63], [52, 78]], w: [17, 15, 12, 11.5, 9.5], tone: '焦', step: 5, amp: 1.8 },
      { id: 'ku', kind: '干', pts: [[52, 78], [46, 94], [50, 107], [45.5, 117]], w: [8.5, 7, 6, 4.5], tone: '焦', step: 4, amp: 1.4 },
      // the long limb, out over the water to the bridge: it turns at its nodes, dips and rises (一波三折), droops
      // at the end
      { id: 'tuo', kind: '枝', pts: [[52, 64], [73, 71], [95, 63], [117, 70], [140, 61], [160, 66], [177, 59], [192, 62]], w: [7.5, 6.2, 5, 4.2, 3.2, 2.4, 1.7, 1.1], tone: '浓', step: 6, amp: 0.9 },
      // up from the fork: a branch that rose when the old top died
      { id: 'shang', kind: '枝', pts: [[52, 77], [63, 95], [58, 114], [69, 130], [65, 146], [71, 158]], w: [6, 4.8, 3.8, 2.8, 1.9, 1.1], tone: '浓', step: 6, amp: 0.8 },
      // off the long limb, up and on: a younger limb (the tree's depth)
      { id: 'yang', kind: '枝', pts: [[100, 64], [111, 81], [107, 97], [117, 111]], w: [3.4, 2.6, 1.9, 1.1], tone: '次', step: 5, amp: 0.6 },
      // a short limb low on the left, back toward the bank
      { id: 'zuo', kind: '枝', pts: [[47, 44], [35, 51], [26, 49], [17, 55]], w: [5.5, 3.6, 2.6, 1.4], tone: '浓', step: 5, amp: 0.7 },
    ],
    shoots: [
      { on: 'tuo', s0: 0.16, s1: 0.96, every: 17, hang: 0.3 },
      { on: 'shang', s0: 0.25, s1: 0.92, every: 15, hang: 0 },
      { on: 'yang', s0: 0.3, s1: 0.9, every: 12, hang: 0 },
      { on: 'zuo', s0: 0.35, s1: 0.9, every: 13, hang: 0.2 },
    ],
    spurs: ['tuo', 'shang', 'yang', 'zuo'],
    // (not off the sheet's top or right, nor down over the bridge)
    shootOut: (p) => p[1] > 168 || p[0] > 312 || (p[0] > 200 && p[1] < 80),
    flowerOut: (p) => p[1] > 172,
    vary: true,
  });
}

/** the flowers' forms and sizes varied, by a stream of their own (PlumLayout.vary): where three or more open and
 *  half-open flowers are near together they stay, bigger or smaller, now facing, now turned, now side on, now from
 *  behind; one alone is let go to a half-open flower or a bud — clusters, and the space between them left */
function varyBlooms(blooms: Bloom[], seed: number) {
  const r = rng(seed * 13 + 577);
  const U = (a: number, b: number) => a + (b - a) * r();
  const near = (b: Bloom) => blooms.filter((o) => o !== b && o.spec.open > 0.3 && len(sub(o.at, b.at)) < 26).length;
  const counts = blooms.map(near);
  blooms.forEach((b, i) => {
    const f = b.spec, u = r();
    if (f.open < 0.15) {
      b.spec = { ...f, grown: r3((f.grown ?? 1) * U(0.8, 1.25)) };
      return;
    }
    // (a lone open flower: a half-open one, smaller, or a bud — but the one the petal leaves at 梅, on the long limb's
    // end (films/busuanzi-yongmei/src/painted.ts PETAL_FROM))
    const keep = len(sub(b.at, [185.5, 65.3])) < 4;
    if (counts[i] < 2 && !keep) {
      b.spec = u < 0.5
        ? { ...f, size: r3(f.size * U(0.6, 0.75)), open: r3(U(0.38, 0.55)), tilt: r3(U(25, 70)) }
        : { ...f, petals: 5, size: r3(f.size * 0.55), open: 0.05, stamens: 0, calyx: '点', grown: r3(U(0.8, 1.2)), roll: r3(U(-40, 40)) };
      return;
    }
    if (f.open < 0.99) {
      b.spec = { ...f, size: r3(f.size * U(0.7, 1.0)), tilt: r3(U(20, 85)), roll: r3(U(-45, 45)) };
      return;
    }
    // open, in a cluster: 正 (facing), 半侧 (three-quarter), 侧 (side on), 背 (from behind, its sepals)
    const tilt = u < 0.38 ? U(0, 25) : u < 0.63 ? U(38, 62) : u < 0.83 ? U(72, 98) : U(132, 162);
    // (turned in the sheet too: side on, every cup upright read as a row of cups)
    b.spec = { ...f, size: r3(f.size * U(0.82, 1.45)), tilt: r3(tilt), roll: r3(U(-50, 50)), stamens: tilt > 120 ? 0 : f.stamens };
  });
}

/** A plum grown from its layout: the old wood as laid, roughened; shoots off it by rule; flowers along the shoots,
 *  at their tips and on the old wood. */
export function growPlum(lay: PlumLayout): OldPlum {
  const r = rng(lay.seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const limbs: Limb[] = [];
  for (const { id, kind, pts, w, tone, step, amp } of lay.wood) {
    const g = roughen(pts, w, step, amp, r);
    limbs.push({ id, kind, pts: g.pts, w: g.w, breaks: g.keep.slice(1, -1), tone });
  }
  const limb = (id: string) => limbs.find((l) => l.id === id)!;

  // shoots: from the limbs, mostly up (气条) at 35–75° from the limb, now this side now that; out over the water
  // some hang (倒挂); long ones and short, a few forked; none crossing another
  const segs: [V, V][] = [];
  for (const L of limbs) for (let i = 1; i < L.pts.length; i++) segs.push([L.pts[i - 1], L.pts[i]]);
  let k = 0;
  const shootOn = (parent: Limb, s0: number, s1: number, every: number, hang: number) => {
    const PL = plen(parent.pts);
    let side = r() < 0.5 ? 1 : -1;
    for (let l = s0 * PL; l < s1 * PL; l += every * U(0.6, 1.5)) {
      const { q, d } = at(parent.pts, l);
      const down = l / PL > 0.45 && r() < hang;
      // the side the shoot leaves on: up (or down, hanging), leaning back or forward along the limb
      const a0 = Math.atan2(d[1], d[0]), turn = U(35, 75) * D;
      let a = down ? a0 - turn : a0 + side * turn;
      // up means up: a shoot never leaves below the horizontal unless it hangs
      if (!down && Math.sin(a) < 0.25) a = a0 + (side > 0 ? 1 : -1) * turn + (side > 0 ? 0 : Math.PI / 2);
      if (!down && Math.sin(a) < 0.2) a = Math.PI / 2 + U(-0.4, 0.4);
      const L = Math.exp(U(Math.log(9), Math.log(46))) * (down ? 0.7 : 1);
      const w0 = Math.min(1.6, 0.42 * widthAt(parent, l) + 0.35);
      const pts: V[] = [q], w: number[] = [w0];
      let h = a;
      const n = 3;
      for (let i = 1; i <= n; i++) {
        // straight as an arrow; the faintest bend toward the light (hanging ones droop)
        h += U(-4, 4) * D + (down ? -0.06 : 0.05) * (Math.PI / 2 * (down ? -1 : 1) - h);
        const p = pts[i - 1];
        pts.push([p[0] + (L / n) * Math.cos(h), p[1] + (L / n) * Math.sin(h)]);
        w.push(w0 * (1 - 0.7 * (i / n)));
      }
      if (segs.some(([c, e]) => crosses(pts[0], pts[n], c, e)) || lay.shootOut(pts[n])) {
        side = -side;
        continue;
      }
      segs.push([pts[0], pts[n]]);
      const id = `shao${k++}`;
      limbs.push({ id, kind: '梢', pts, w, breaks: [], tone: r() < 0.35 ? '淡' : '次' });
      // a fork: a twig off the shoot, the other way
      if (L > 22 && r() < 0.45) {
        const f = U(0.35, 0.6), { q: q2, d: d2 } = at(pts, f * plen(pts));
        const b = Math.atan2(d2[1], d2[0]) - side * U(35, 55) * D, L2 = L * U(0.3, 0.5), w2 = w0 * 0.6;
        const tw: V[] = [q2, [q2[0] + L2 * 0.5 * Math.cos(b), q2[1] + L2 * 0.5 * Math.sin(b)], [q2[0] + L2 * Math.cos(b + 0.05), q2[1] + L2 * Math.sin(b + 0.05)]];
        if (!segs.some(([c, e]) => crosses(tw[0], tw[2], c, e))) {
          segs.push([tw[0], tw[2]]);
          limbs.push({ id: `shao${k++}`, kind: '梢', pts: tw, w: [w2, w2 * 0.65, w2 * 0.3], breaks: [], tone: '淡' });
        }
      }
      side = -side;
    }
  };
  for (const s of lay.shoots) shootOn(limb(s.on), s.s0, s.s1, s.every, s.hang);

  // flowers: along the shoots and at their tips, a few on the limbs' ends; open, half open, buds — the open ones
  // beside the twig, never on it
  const blooms: Bloom[] = [];
  // a flower keeps clear of the others and of the trunk and limbs (留花: the wood is painted round it, never
  // across it)
  const wood = limbs.filter((l) => l.kind !== '梢');
  const offWood = (p: V, rad: number) =>
    wood.every((L) => {
      for (let i = 1; i < L.pts.length; i++) {
        const a = L.pts[i - 1], b = L.pts[i], d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1e-9;
        const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2));
        if (len(sub(p, [a[0] + t * d[0], a[1] + t * d[1]])) < 0.5 * L.w[i] + 0.8 * rad) return false;
      }
      return true;
    });
  // (kept clear of where each flower was seated, before a bud was set against its twig: budOff moves no other flower)
  const seats: V[] = [];
  const free = (p: V, rad: number) => offWood(p, rad) && blooms.every((b, i) => len(sub(seats[i], p)) > 0.5 * (b.spec.size + rad * 2));
  const [bud0, half0] = lay.stages ?? [0.12, 0.26];
  // (a bud's turn and how big it is drawn by a stream of their own: the tree's flowers stay where they were)
  const rb = rng(lay.seed * 7 + 31);
  const budLook = (d: V, tipward: boolean) => {
    const a = (Math.atan2(d[1], d[0]) * 180) / Math.PI + (tipward ? 0 : (rb() < 0.5 ? 1 : -1) * (15 + 35 * rb())) + (rb() - 0.5) * 20;
    return { roll: r3(a - 90), grown: r3(0.72 + 0.5 * rb()) };
  };
  const bloomAt = (p: V, d: V, size: number, side: number, bud: boolean) => {
    const off = rot(d, side * 90 * D);
    const c: V = bud ? [p[0] + d[0] * size * 0.25, p[1] + d[1] * size * 0.25] : [p[0] + off[0] * size * 0.38, p[1] + off[1] * size * 0.38];
    if (!free(c, size / 2) || lay.flowerOut(c)) return;
    const o = r();
    // (each bud its own way: along its twig at a tip, out from it at a side; bigger and smaller)
    const spec: FlowerSpec = bud || o < bud0
      ? { petals: 5, size: size * 0.55, open: 0.05, tilt: U(30, 80), spin: U(0, 360), stamens: 0, calyx: '点', seed: 100 + blooms.length, ...budLook(bud ? d : rot(d, side * 50 * D), bud) }
      : o < bud0 + half0
        ? { petals: 5, size: size * 0.85, open: U(0.35, 0.6), tilt: U(30, 70), spin: U(0, 360), stamens: 7, calyx: '点', seed: 100 + blooms.length }
        : { petals: 5, size, open: 1, tilt: U(0, 55) + (r() < 0.22 ? 115 : 0), spin: U(0, 360), stamens: r() < 0.3 ? 12 : 7, calyx: '点', seed: 100 + blooms.length };
    // (budOff: at a tip, drawn back onto the tip, whose 鼠尾 is a hair — past it the bud hung off nothing)
    const k = lay.budOff;
    const at: V = k === undefined || spec.open >= 0.15 ? c : bud ? [p[0] + d[0] * size * 0.5 * k, p[1] + d[1] * size * 0.5 * k] : [p[0] + off[0] * size * k, p[1] + off[1] * size * k];
    blooms.push({ at: [r3(at[0]), r3(at[1])], spec });
    seats.push([r3(c[0]), r3(c[1])]);
  };
  for (const L of limbs.filter((l) => l.kind === '梢')) {
    const PL = plen(L.pts);
    let side = r() < 0.5 ? 1 : -1;
    for (const f of [U(0.22, 0.38), U(0.48, 0.62), U(0.72, 0.88)]) {
      if (r() < 0.2 || PL < 12) continue;
      const { q, d } = at(L.pts, f * PL);
      bloomAt(q, d, U(9, 11), side, false);
      side = -side;
    }
    if (r() < 0.6) {
      const { q, d } = at(L.pts, PL);
      bloomAt(q, d, U(8.5, 10), 1, true);
    }
  }
  // on the old wood too, beside it (short spurs): along the limbs every 18–26 mm, now this side now that
  for (const L of lay.spurs.map(limb)) {
    const PL = plen(L.pts);
    let side = r() < 0.5 ? 1 : -1;
    for (let l = U(0.2, 0.35) * PL; l < PL; l += U(18, 26)) {
      if (r() < 0.3) continue;
      const { q, d } = at(L.pts, l), w = widthAt(L, l), size = U(8.5, 10.5);
      const n = rot(d, side * 90 * D), c: V = [q[0] + n[0] * (0.5 * w + 0.45 * size), q[1] + n[1] * (0.5 * w + 0.45 * size)];
      // bloomAt sets a flower beside its point: give it the point just off the wood
      bloomAt([c[0] - n[0] * size * 0.38, c[1] - n[1] * size * 0.38], d, size, side, r() < 0.15);
      side = -side;
    }
    const { q, d } = at(L.pts, PL);
    bloomAt(q, d, U(8.5, 10), 1, true);
  }
  if (lay.vary) varyBlooms(blooms, lay.seed);
  return { limbs, blooms };
}

// ------------------------------------------------------------------------------------------------ the strokes

/** a polyline offset sideways by `off(l)` mm (+ to the left of the way it goes) */
function offset(pts: V[], off: (i: number) => number): V[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = unit(sub(b, a));
    return [r3(p[0] - d[1] * off(i)), r3(p[1] + d[0] * off(i))];
  });
}

/** sample a list of widths at 9 even places over a stroke of `n` points */
const widths9 = (w: number[]) => Array.from({ length: 9 }, (_, k) => {
  const x = (k / 8) * (w.length - 1), i = Math.min(w.length - 2, Math.floor(x)), f = x - i;
  return r3(w[i] * (1 - f) + w[i + 1] * f);
});

interface Painted {
  /** the tree's level: trunk, limbs, shoots, bark, moss */
  tree: PlanStroke[];
  /** the flowers' level */
  flowers: PlanStroke[];
  /** dry rubs inside the trunk (擦): their centre lines and widths, for the tree level's wash pass */
  rubs: { path: V[]; w: number[] }[];
}

/** what the brush carries on the 蛤粉 level (frame/plan.ts Pigment): the white as its coarse part; 墨 as its fine,
 *  which the renderer lays over the white once dry, as a film (painting.wgsl) */
const FEN = { inkC: 2.0, inkF: 0 };
const OVER: Record<MoTone, { inkC: number; inkF: number }> = {
  焦: { inkC: 0, inkF: 3.5 }, 浓: { inkC: 0, inkF: 1.4 }, 次: { inkC: 0, inkF: 0.7 }, 淡: { inkC: 0, inkF: 0.3 }, 水: { inkC: 0, inkF: 0.08 },
};
/** when the white is down and the flowers' level dries (s), before the lines go over it */
export const FEN_DRY = 6;
/** a limb wider than this (mm) is painted as the trunk is (wet 次, its shadow side gone over dry), thinner in 浓 */
const THICK = 3.2;
/** petals falling under the long limb (x, y, turned (deg), long, wide; mm) */
const FALLING: [number, number, number, number, number][] = [[157, 61, 30, 3.6, 2.4], [172, 48, 105, 3.2, 1.7], [148, 42, -20, 3.4, 2.6]];

/** a dab of 蛤粉 to fill a petal seen as `poly` (around a flower's centre, put at cx, cy): 白云 on its side, the tuft
 *  along the petal's long way and moved a little across it — the dab most of the petal's length that way, its path
 *  the rest of its breadth less what the belly leaves (about 1.7 mm, the dabs of dq6w); a little in from the
 *  outline and out from the heart, so the petals stay five (the line goes round each, dq7w's merged into a puff) */
function fillDab(poly: V[], cx: number, cy: number): IntentJson {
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
  // the outline's spread along its two axes: an ellipse's half-axes are √2 × its rim's spread
  const m = (sxx + syy) / 2, q = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy), th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const a = Math.sqrt(2 * (m + q)), b = Math.sqrt(2 * Math.max(m - q, 0));
  const w = 1.4 * a, h = Math.max(0.1, (1.4 * b - 1.7) / 2), e: V = [-Math.sin(th), Math.cos(th)], c: V = [cx + 1.12 * mx, cy + 1.12 * my];
  return {
    path: [[r3(c[0] - h * e[0]), r3(c[1] - h * e[1])], [r3(c[0]), r3(c[1])], [r3(c[0] + h * e[0]), r3(c[1] + h * e[1])]],
    width: [r3(0.9 * w), r3(w), r3(0.9 * w)], feng: '侧', qi: '顺', shou: '提', speed: 14, tempo: 0.5,
  };
}

/** a shoot's stroke (its own stream of chance, so the rest of the tree's strokes stay as they were): its path through
 *  the shoot's joints, each span bowed to one side by a few hundredths of its length, the next mostly the other way
 *  (a joint is where the line turns); its nine widths — pressed on at the start, a little swelling at each joint,
 *  鼠尾 to the tip, each shoot its own; how much quicker or slower than the usual it goes */
function shootStroke(L: Limb, seed: number): { path: V[]; width: number[]; pace: number } {
  const r = rng(seed * 131 + 7919 + Number(L.id.slice(4)) * 17);
  const U = (a: number, b: number) => a + (b - a) * r();
  const path: V[] = [[r3(L.pts[0][0]), r3(L.pts[0][1])]];
  let side = r() < 0.5 ? 1 : -1;
  for (let i = 1; i < L.pts.length; i++) {
    const a = L.pts[i - 1], b = L.pts[i], d = sub(b, a), l = len(d), n: V = [-d[1] / (l || 1), d[0] / (l || 1)];
    const bow = side * U(0.025, 0.06) * l, f = U(0.4, 0.6);
    path.push([r3(a[0] + d[0] * f + n[0] * bow), r3(a[1] + d[1] * f + n[1] * bow)], [r3(b[0]), r3(b[1])]);
    if (r() < 0.75) side = -side;
  }
  const w0 = L.w[0], press = U(1.15, 1.4), knot = U(0.04, 0.14);
  const width = [press, 1.02, 0.92, 0.84 + knot, 0.74, 0.64 + 0.8 * knot, 0.48, 0.3, 0.1].map((k, j) => r3(w0 * k * (j > 0 && j < 8 ? U(0.92, 1.06) : 1)));
  return { path, width, pace: U(0.8, 1.25) };
}

/** how the tree is painted: 'dry' — 老干如铁, 侧锋 nearly dry in 浓 and 次 (飞白), 圈花 (the cliff's plum's way, plum.md
 *  §5.3–5.4); 'wet' — 淡墨湿笔, the trunk in wet 淡 and 次 with 浓 run into it while wet (破墨), 没骨点花 (Lu You's
 *  old plum in the rain, plum.md §1 序, §5.5) */
export type PlumStyle = 'dry' | 'wet';

/** the flowers: 圈花 in lines on the paper ('quan', the dry style's), or filled with 蛤粉 and drawn over ('fen', the
 *  wet style's) — the white by `hands` hands (a flower to a hand; `spread`, a petal to a hand), the lines by `lines`
 *  (default 8 each), once the white is dry (`fenDry` s, default FEN_DRY: when the level is set to dry); and whether
 *  petals fall under the long limb (the wet style's, by the bridge) */
export interface PaintOpts {
  flowers?: 'quan' | 'fen';
  hands?: number;
  lines?: number;
  fenDry?: number;
  spread?: boolean;
  falling?: boolean;
  /** the petals' outline over the white (default 次): half of it lies past the white, over what is behind — a grey
   *  ring round each flower against a pale sky */
  petalTone?: MoTone;
  /** how far the petals' outline is drawn in toward the heart, as a part of the way (default 0, on the petal's edge):
   *  the white (fillDab, an ellipse inside the petal) stops short of the petal's outline, so drawn on it the line lay
   *  over the sky round the white — a grey ring round each flower by night */
  petalIn?: number;
}

/** a flower's petal lines (around (0, 0)) drawn in toward its heart by the part `d` of the way: most at the rim, little
 *  near the heart */
function inset(strokes: FlowerStroke[], d: number): FlowerStroke[] {
  if (!d) return strokes;
  return strokes.map((s) => {
    if (s.part !== '瓣' && s.part !== '蕾') return s;
    const path = s.intent.path.map(([x, y]): V => [r3(x * (1 - d)), r3(y * (1 - d))]);
    return { ...s, intent: { ...s.intent, path } };
  });
}

export function paintOldPlum(p: OldPlum, seed = 7, style: PlumStyle = 'dry', opts: PaintOpts = {}): Painted {
  const wet = style === 'wet';
  const fen = opts.flowers ? opts.flowers === 'fen' : wet;
  const r = rng(seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const tree: PlanStroke[] = [];
  const rubs: Painted['rubs'] = [];
  const S = (id: string, part: Part, brush: string, tone: MoTone, intent: IntentJson, hand: string, extra: Partial<PlanStroke> = {}) =>
    tree.push({ id, part, brush, tone, intent, hand, visible: true, ...extra });

  for (const L of p.limbs) {
    const cuts = [0, ...L.breaks, L.pts.length - 1];
    if (L.kind === '干') {
      // each section in two strokes of 侧锋 side by side, each a half of the trunk, the hair's tip on the
      // outside: quick and nearly dry (the brush lab's grid at the frame's cells, 2026-10-20: 侧锋 浓 at 0.22–0.26
      // is black with 飞白, at 0.34 solid), so the bark comes out of the brush's own 飞白; the shadow side (right)
      // in 浓, the lit side in 次; dipped every other section, drier as it goes up
      for (const side of [1, -1]) {
        for (let c = 0; c + 1 < cuts.length; c++) {
          const a = cuts[c], b = Math.min(L.pts.length - 1, cuts[c + 1] + 1);
          const seg = L.pts.slice(a, b + 1), ws = L.w.slice(a, b + 1);
          if (seg.length < 2) continue;
          const hw = ws.map((w) => Math.min(11, 0.5 * w + 1.2));
          const path = offset(seg, (i) => side * (ws[i] / 2 - hw[i] / 2 + U(-0.4, 0.4)));
          S(`${L.id}-${side > 0 ? 'l' : 'r'}${c}`, '干', 'baiyun', wet ? (side > 0 ? '次' : '浓') : side > 0 ? '次' : '浓', {
            path, width: widths9(hw.map((w, i) => w * (1 + 0.15 * Math.sin(i * 1.3 + c + side)))), feng: side * 1.2, qi: '顺', shou: '提',
            speed: wet ? U(70, 110) : U(150, 210), tempo: 0.5,
          }, `gan-${side > 0 ? 'l' : 'r'}`, wet ? { sat: side > 0 ? 0.5 : 0.46, gap: 0.15 } : { sat: side > 0 ? 0.26 : 0.25, dip: c % 2 === 0, gap: 0.2 });
        }
      }
      const PL = plen(L.pts);
      if (wet) {
        // 破墨: while the trunk is wet, 浓 run into its shadow side in strokes along it, each blooming out into the
        // 淡 — from the foot up, following the base strokes up the trunk
        const runs: [number, number][] = [];
        for (let i = 0; i < Math.round(PL / 13); i++) {
          const l0 = U(0.03, 0.85) * PL;
          runs.push([l0, Math.min(PL, l0 + U(10, 20))]);
        }
        runs.sort((a, b) => a[0] - b[0]).forEach(([l0, l1], i) => {
          const pts: V[] = [];
          for (let j = 0; j <= 4; j++) {
            const l = l0 + ((l1 - l0) * j) / 4, { q, d } = at(L.pts, l), w = widthAt(L, l);
            pts.push([r3(q[0] + d[1] * (w / 2 - 2.2)), r3(q[1] - d[0] * (w / 2 - 2.2))]);
          }
          S(`${L.id}-p${i}`, '皴', 'baiyun', '浓', { path: pts, width: U(2.6, 4), feng: -0.8, qi: '顺', shou: '出', speed: U(60, 90), tempo: 0.5 }, 'pomo', { sat: 0.42, gap: 0.1, after: 1.8 });
        });
      }
      if (wet) {
        // once the trunk has dried (its level dries from 5.5 s): the bark gone over with a nearly dry brush laid on
        // its side (侧锋, 0.22: black with 飞白, the brush lab's grid) — long rubs down the shadow side and now and
        // then the lit one, the hair's tip on the outside, broken where the brush runs dry; a few short ones
        // across the bark in 次. Never a solid black shape: the dark of a wet old trunk is in its texture
        const late = { after: 7.2 };
        for (let i = 0; i < Math.round(PL / 9); i++) {
          const side = r() < 0.72 ? -1 : 1, l0 = U(0.02, 0.9) * PL, l1 = Math.min(PL, l0 + U(12, 26));
          const pts: V[] = [];
          for (let j = 0; j <= 4; j++) {
            const l = l0 + ((l1 - l0) * j) / 4, { q, d } = at(L.pts, l), w = widthAt(L, l), o = side * (w / 2 - U(1.4, 2.4));
            pts.push([r3(q[0] - d[1] * o), r3(q[1] + d[0] * o)]);
          }
          const w0 = U(3, 5);
          S(`${L.id}-ca${i}`, '皴', 'baiyun', r() < 0.6 ? '浓' : '焦', {
            path: pts, width: [r3(0.7 * w0), r3(w0), r3(w0), r3(0.85 * w0), r3(0.5 * w0)], feng: side * 1.2, qi: '顺', shou: '出', speed: U(170, 230), tempo: 0.5,
          }, 'cun', { sat: U(0.21, 0.24), dip: i % 2 === 0, gap: 0.12, ...late });
        }
        for (let i = 0; i < Math.round(PL / 16); i++) {
          const l = U(0.08, 0.92) * PL, { q, d } = at(L.pts, l), w = widthAt(L, l);
          const across = U(-0.3, 0.3) * w, len0 = U(5, 9), dir = rot(d, (U(-35, 35) + 90 * (r() < 0.5 ? 1 : 0)) * D);
          const c: V = [q[0] - d[1] * across, q[1] + d[0] * across];
          S(`${L.id}-cun${i}`, '皴', 'baiyun', '次', {
            path: [[r3(c[0] - (dir[0] * len0) / 2), r3(c[1] - (dir[1] * len0) / 2)], [r3(c[0]), r3(c[1])], [r3(c[0] + (dir[0] * len0) / 2), r3(c[1] + (dir[1] * len0) / 2)]],
            width: U(3.5, 5.5), feng: 1.3 * (r() < 0.5 ? 1 : -1), qi: '顺', shou: '出', speed: U(180, 240), tempo: 0.5,
          }, 'cun2', { sat: 0.2, dip: i % 3 === 0, gap: 0.1, ...late });
        }
        continue;
      }
      // the shadow side's edge, gone over again in 焦 here and there: short, quick, broken
      for (let i = 0; i < Math.round(PL / 14); i++) {
        const l0 = U(0.03, 0.85) * PL, l1 = Math.min(PL, l0 + U(8, 16));
        const pts: V[] = [];
        for (let j = 0; j <= 4; j++) {
          const l = l0 + ((l1 - l0) * j) / 4, { q, d } = at(L.pts, l), w = widthAt(L, l);
          pts.push([r3(q[0] + d[1] * (w / 2 - 1)), r3(q[1] - d[0] * (w / 2 - 1))]);
        }
        S(`${L.id}-e${i}`, '皴', 'baiyun', '焦', { path: pts, width: U(1.6, 2.6), feng: -0.6, qi: '顺', shou: '出', speed: U(110, 160), tempo: 0.5 }, 'cun', { sat: 0.3, dip: i % 3 === 0, gap: 0.12 });
      }
      // bark: short dry strokes across the trunk, slanting with it
      const nb = Math.round(PL / 13);
      for (let i = 0; i < nb; i++) {
        const l = U(0.05, 0.95) * PL, { q, d } = at(L.pts, l), w = widthAt(L, l);
        const across = U(-0.3, 0.3) * w, len0 = U(4, 9), tilt = U(-30, 30) * D, dir = rot(d, tilt);
        const c: V = [q[0] - d[1] * across, q[1] + d[0] * across];
        const path: V[] = [[r3(c[0] - dir[0] * len0 / 2), r3(c[1] - dir[1] * len0 / 2)], [r3(c[0]), r3(c[1])], [r3(c[0] + dir[0] * len0 / 2 + U(-0.5, 0.5)), r3(c[1] + dir[1] * len0 / 2)]];
        S(`${L.id}-cun${i}`, '皴', 'baiyun', '焦', { path, width: U(1.4, 2.4), feng: U(0.5, 1.1) * (r() < 0.5 ? 1 : -1), qi: '顺', shou: '出', speed: U(140, 200), tempo: 0.5 }, 'cun2', { sat: 0.26, dip: i % 4 === 0, gap: 0.1 });
      }
      continue;
    }
    if (L.kind === '枝') {
      // a stroke runs through two or three 折 (the brush turns at a node without lifting); between strokes it lifts
      // and comes down again a little on, turned; knots swell at the nodes
      const runs: number[] = [0];
      for (let c = 1; c < cuts.length - 1; c++) if (c % (2 + (c % 2)) === 0) runs.push(cuts[c]);
      runs.push(L.pts.length - 1);
      for (let c = 0; c + 1 < runs.length; c++) {
        const a = runs[c], b = runs[c + 1], last = c + 2 === runs.length;
        const seg = L.pts.slice(a, b + 1);
        if (seg.length < 2) continue;
        const ws = L.w.slice(a, b + 1).map((w, i) => w * (1 + (L.breaks.includes(a + i) ? 0.2 : 0) + 0.06 * Math.sin(i * 2.1 + c)));
        // (wet: where it is thick, the limb in wet 次 and its shadow side gone over dry once it has dried, below — as
        // the trunk; where it is thin, 浓 at once, quick and a little dry)
        const thick = ws.reduce((x, y) => x + y, 0) / ws.length > THICK;
        S(`${L.id}-${c}`, '枝', 'baiyun', wet ? (L.tone === '浓' && !thick ? '浓' : '次') : c > 1 && L.tone === '浓' ? '浓' : L.tone, {
          path: seg.map(([x, y]) => [r3(x), r3(y)]), width: widths9(ws), feng: ws[0] > 5 ? 0.5 : 0, qi: c === 0 ? '顺' : '藏', shou: last ? '出' : '提',
          speed: wet ? U(80, 115) : U(95, 130), tempo: 0.6,
        }, L.id === 'tuo' || L.id === 'zuo' ? 'zhi-a' : 'zhi-b', wet ? { sat: thick ? 0.36 : 0.32, gap: 0.15 } : { sat: 0.3, dip: c % 2 === 0, gap: 0.15 });
      }
      if (wet && L.tone === '浓') {
        // once dry: its thick part's shadow side (away from the light, from the upper left) gone over with a nearly
        // dry brush on its side, in runs along it with a little left between (飞白, broken), the hair's tip on the
        // outside — the lit side stays the wet 次 under it; a dark knot at a node
        const PL = plen(L.pts);
        let l0 = U(0, 3), i = 0;
        while (l0 < PL && widthAt(L, l0) > THICK) {
          const l1 = Math.min(PL, l0 + U(9, 16)), w0 = Math.max(1.4, 0.55 * widthAt(L, (l0 + l1) / 2)), pts: V[] = [];
          const dm = at(L.pts, (l0 + l1) / 2).d, right = 0.7 * dm[1] + 0.7 * dm[0] >= 0;
          for (let j = 0; j <= 3; j++) {
            const l = l0 + ((l1 - l0) * j) / 3, { q, d } = at(L.pts, l), o = widthAt(L, l) / 2 - 0.45 * w0;
            const n: V = right ? [d[1], -d[0]] : [-d[1], d[0]];
            pts.push([r3(q[0] + n[0] * o), r3(q[1] + n[1] * o)]);
          }
          S(`${L.id}-ca${i}`, '皴', 'baiyun', r() < 0.5 ? '焦' : '浓', { path: pts, width: [r3(0.6 * w0), r3(w0), r3(0.9 * w0), r3(0.5 * w0)], feng: right ? -1.15 : 1.15, qi: '顺', shou: '出', speed: U(160, 220), tempo: 0.5 }, 'cun2', { sat: U(0.22, 0.25), dip: i % 2 === 0, gap: 0.12, after: 7.2 });
          l0 = l1 + U(1, 4);
          i++;
        }
        const k = L.breaks.find((j) => j > 0 && L.w[j] > THICK);
        if (k !== undefined) {
          const q = L.pts[k], d = unit(sub(L.pts[k + 1], L.pts[k - 1])), h = 0.35 * L.w[k];
          S(`${L.id}-jie`, '节', 'baiyun', '焦', { path: [[r3(q[0] - d[0] * h), r3(q[1] - d[1] * h)], [r3(q[0]), r3(q[1])], [r3(q[0] + d[0] * h), r3(q[1] + d[1] * h)]], width: r3(0.5 * L.w[k]), feng: 0.6, qi: '藏', shou: '提', speed: 40, tempo: 0.4 }, 'cun2', { sat: 0.26, gap: 0.12, after: 7.2 });
        }
      }
      continue;
    }
    // 梢: one quick stroke from the parent, 鼠尾 out (the thicker in 白云, the thin in 叶筋) — written, not ruled: the
    // brush comes down on it (顿) and goes, bowing a little now this way now that between its joints, a little
    // swelling at each where the hand checks, thinning to the tip (straight lines of one taper read as an L-system's)
    const big = L.w[0] > 1.2, sh = shootStroke(L, seed);
    S(`${L.id}`, '梢', big ? 'baiyun' : 'yejin', L.tone, {
      path: sh.path, width: sh.width, qi: '顺', shou: '出', speed: U(110, 150) * sh.pace, tempo: 0.5,
    }, big ? 'shao-by' : `shao-yj-${Number(L.id.slice(4)) % 2}`, { sat: wet ? 0.42 : 0.4, gap: 0.12, ...(wet ? { tone: (L.tone === '淡' ? '淡' : '次') as MoTone } : {}) });
  }
  // moss: dots of 焦 in clusters on the trunk's sides and at the forks
  const trunk = p.limbs.filter((l) => l.kind === '干');
  let nd = 0;
  for (const L of trunk) {
    const PL = plen(L.pts);
    for (let c = 0; c < 4; c++) {
      const l = U(0.1, 0.9) * PL, { q, d } = at(L.pts, l), w = widthAt(L, l), side = r() < 0.5 ? 1 : -1;
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const across = side * (0.5 * w + U(-1.2, 0.3)), al = U(-3, 3);
        const c0: V = [q[0] - d[1] * across + d[0] * al, q[1] + d[0] * across + d[1] * al];
        const a = U(0, 360) * D, h = wet ? U(0.05, 0.18) : U(0.3, 0.6);
        const path: V[] = [[r3(c0[0] - h * Math.cos(a)), r3(c0[1] - h * Math.sin(a))], [r3(c0[0] + h * Math.cos(a)), r3(c0[1] + h * Math.sin(a))]];
        S(`tai${nd++}`, '苔', 'yejin', '焦', { path, width: wet ? U(0.5, 0.95) : U(0.8, 1.3), qi: '顺', shou: '提', speed: wet ? 40 : 50, tempo: 0.25 }, `tai-${c % 3}`, { sat: wet ? 0.32 : 0.28, gap: 0.08, after: wet ? 7.5 : 4 });
      }
    }
  }
  const flowers: PlanStroke[] = [];
  if (fen) {
    // 白梅 in the rain, as 马麟 painted the plum (《层叠冰绡图》: 淡墨细线写瓣, 厚施白粉; DESIGN.md §2.3): each petal
    // filled with 蛤粉 (fillDab), eight hands; once the white is dry (FEN_DRY: the level dries then), drawn over it
    // with 叶筋(细) — the petals' outline in 淡, the heart in 次, stamens, anthers and sepals in 焦 — eight hands, each
    // flower to the hand with the fewest strokes so far. Against the grey sky the white carries the flower; low in
    // the mist, where white is on white, the line does. And a few petals falling, the wind taking them left.
    const dl = new Array(opts.hands ?? 8).fill(0), gl = new Array(opts.lines ?? opts.hands ?? 8).fill(0);
    const pick = (load: number[], n: number) => {
      const h = load.indexOf(Math.min(...load));
      load[h] += n;
      return h;
    };
    const over = (part: Part, n: string, i: number, hand: string, intent: IntentJson): PlanStroke => {
      const t: MoTone = part === '瓣' || part === '蕾' ? (opts.petalTone ?? '次') : part === '心' ? '次' : '焦';
      const k = part === '英' ? 0.65 : part === '蒂' ? 0.8 : 1;
      const w = k === 1 ? intent.width : typeof intent.width === 'number' ? r3(intent.width * k) : intent.width.map((x) => r3(x * k));
      return { id: `gou${i}-${n}`, part, brush: 'yejin-xi', tone: t, ink: OVER[t], sat: part === '英' || part === '蒂' ? 0.25 : 0.3, visible: true, hand, gap: 0.06, after: (opts.fenDry ?? FEN_DRY) + 1.4, intent: { ...intent, width: w } };
    };
    p.blooms.forEach((b, i) => {
      const f = b.spec, [cx, cy] = b.at, shapes = flowerShadow(f);
      // (a flower's petals by one hand; or, `spread`, each petal by whichever hand is freest)
      const hand = opts.spread ? '' : `fen-${pick(dl, shapes.length)}`;
      // (a bud's white in two dabs, its body and its point: budWhite)
      if (f.open < 0.15) {
        const h = hand || `fen-${pick(dl, 2)}`;
        budWhite(f).forEach((d, n) => flowers.push({
          id: `fen${i}-${n}`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.4, visible: true, hand: h, gap: 0.06,
          intent: { path: d.path.map(([x, y]): V => [r3(x + cx), r3(y + cy)]), width: d.width, feng: '侧', qi: '顺', shou: d.tip ? '出' : '提', speed: 14, tempo: 0.5 },
        }));
      } else
        shapes.forEach((poly, n) => flowers.push({ id: `fen${i}-${n}`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.4, visible: true, hand: hand || `fen-${pick(dl, 1)}`, gap: 0.1, intent: fillDab(poly, cx, cy) }));
      const lines = placeFlower(inset(flowerStrokes(f), opts.petalIn ?? 0), cx, cy), gou = `gou-${pick(gl, lines.length)}`;
      lines.forEach((s, n) => flowers.push(over(s.part, `${n}`, i, gou, s.intent)));
    });
    // falling: a petal each, turned as it tumbles (an ellipse), its edge drawn round all but where it broke off
    if (opts.falling ?? wet) FALLING.forEach(([x, y, a, l, w], k) => {
      const poly: V[] = Array.from({ length: 40 }, (_, j) => {
        const t = (j / 40) * 2 * Math.PI;
        return [0.5 * l * Math.cos(t) * Math.cos(a * D) - 0.5 * w * Math.sin(t) * Math.sin(a * D), 0.5 * l * Math.cos(t) * Math.sin(a * D) + 0.5 * w * Math.sin(t) * Math.cos(a * D)];
      });
      const i = 100 + k;
      flowers.push({ id: `fen${i}-0`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.4, visible: true, hand: `fen-${pick(dl, 1)}`, gap: 0.1, intent: fillDab(poly, x, y) });
      const rim = Array.from({ length: 15 }, (_, j) => poly[(j * 2 + 3 + 2 * k) % 40]).map(([px, py]): [number, number] => [r3(x + px), r3(y + py)]);
      flowers.push(over('瓣', '0', i, `gou-${pick(gl, 1)}`, { path: rim, width: [0.22, 0.3, 0.38, 0.3, 0.22], qi: '露', shou: '出', speed: 40, tempo: 0.5 }));
    });
    return { tree, flowers, rubs };
  }
  // flowers: 叶筋(细), sixteen hands taking the flowers in turn, 次 rings, 焦 stamens and calyx
  const load = new Array(16).fill(0);
  p.blooms.forEach((b, i) => {
    const fs = flowerStrokes(b.spec), h = load.indexOf(Math.min(...load)), hand = `hua-${h}`;
    load[h] += fs.length;
    placeFlower(fs, b.at[0], b.at[1]).forEach((s, n) =>
      flowers.push({ id: `hua${i}-${n}`, part: s.part, brush: 'yejin-xi', tone: s.tone, ...(s.part === '英' || s.part === '蒂' ? { sat: 0.25 } : {}), visible: true, hand, gap: 0.08, intent: s.intent }),
    );
  });
  return { tree, flowers, rubs };
}

/** snow along the old wood (plum.md §8.4: 树露三分,雪露七分): lumps on top of the trunk and the limbs wherever they
 *  lie flat enough to hold it — 蛤粉 laid wet with the big brush on its side, the lump's lower edge a little over
 *  the bark, thicker where the wood is level; for the 蛤粉 level, by `hands` hands. `broken`: lying as snow lies — in
 *  short pieces with the bark showing between them, thin here, heaped into a lump there (all along each limb in
 *  pieces of one width, it read as a white piping) */
export function snowOn(p: OldPlum, seed = 13, hands = 4, broken: boolean | 'line' = false): PlanStroke[] {
  if (broken === 'line') return snowLine(p, seed, hands);
  const r = rng(seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  for (const L of p.limbs) {
    if (L.kind === '梢') continue;
    const PL = plen(L.pts);
    for (let l = U(0, 5); l < PL - 4; l += broken ? U(3, 13) : U(1.5, 6)) {
      const l1 = Math.min(PL, l + (broken ? U(4, 15) : U(9, 22))), pts: V[] = [], ws: number[] = [];
      // (broken: how thick this piece lies, and whether it heaps up somewhere along it)
      const load = broken ? (r() < 0.3 ? U(0.35, 0.6) : U(0.75, 1.3)) : 1, heap = broken && r() < 0.35 ? 1 + Math.floor(3 * r()) : -1;
      let flat = 0, wide = 0;
      for (let j = 0; j <= 4; j++) {
        const s = l + ((l1 - l) * j) / 4, { q, d } = at(L.pts, s), w = widthAt(L, s);
        const level = 1 - Math.abs(d[1]), up: V = d[0] >= 0 ? [-d[1], d[0]] : [d[1], -d[0]];
        const sw = (0.3 + 0.45 * level) * w + 0.5, o = w / 2 + 0.3 * sw;
        // (a heap stands up off the wood)
        const lift = j === heap ? 0.35 * sw : 0;
        pts.push([r3(q[0] + up[0] * (o + lift)), r3(q[1] + up[1] * (o + lift))]);
        ws.push(r3(sw * U(0.7, 1.25) * load * (j === heap ? U(1.6, 2.1) : 1)));
        flat += level / 5;
        wide += w / 5;
      }
      l = l1;
      // an upright stretch, or wood too thin, holds none
      if (flat < 0.45 || wide < 1.8) continue;
      ws[0] *= 0.5;
      ws[4] *= 0.4;
      out.push({
        id: `xue${n}`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.42, visible: true, hand: `xue-${n % hands}`, gap: 0.1,
        intent: { path: pts, width: ws, feng: '侧', qi: '顺', shou: '提', speed: U(40, 70), tempo: 0.5 },
      });
      n++;
    }
  }
  return out;
}

/** snow as a line along the wood's upper edge (留白 by 蛤粉): a stroke of the brush's tip over the bark's top edge, as
 *  thick as the wood is level and wide, broken where the bark shows through, heavier where a limb forks off (the snow
 *  lodges there); never a heap (lumps along the limbs read as cotton balls) */
function snowLine(p: OldPlum, seed: number, hands: number): PlanStroke[] {
  const r = rng(seed * 3 + 11);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  const forks = p.limbs.map((L) => L.pts[0]);
  let n = 0;
  for (const L of p.limbs) {
    if (L.kind === '梢') continue;
    const PL = plen(L.pts);
    for (let l = U(0, 4); l < PL - 3; ) {
      const l1 = Math.min(PL, l + U(6, 24)), load = r() < 0.25 ? U(0.45, 0.7) : U(0.8, 1.2);
      const k = Math.max(4, Math.min(9, Math.ceil((l1 - l) / 2.5) + 1));
      const pts: V[] = [], ws: number[] = [];
      let flat = 0, wide = 0;
      for (let j = 0; j < k; j++) {
        const s = l + ((l1 - l) * j) / (k - 1), { q, d } = at(L.pts, s), w = widthAt(L, s);
        const level = 1 - Math.abs(d[1]), up: V = d[0] >= 0 ? [-d[1], d[0]] : [d[1], -d[0]];
        // (where a limb leaves this one, more of it)
        const fork = forks.some((f) => f !== L.pts[0] && len(sub(f, q)) < 6) ? 1.6 : 1;
        const sw = ((0.1 + 0.26 * level) * w + 0.35) * load * fork * U(0.85, 1.15), o = w / 2 - 0.25 * sw;
        pts.push([r3(q[0] + up[0] * o), r3(q[1] + up[1] * o)]);
        ws.push(r3(sw));
        flat += level / k;
        wide += w / k;
      }
      l = l1 + (r() < 0.3 ? U(4, 9) : U(1, 3.5));
      if (flat < 0.4 || wide < 1.4) continue;
      ws[0] = r3(0.35 * ws[0]);
      ws[k - 1] = r3(0.3 * ws[k - 1]);
      out.push({
        id: `xue${n}`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.4, visible: true, hand: `xue-${n % hands}`, gap: 0.08,
        intent: { path: pts, width: ws, qi: '露', shou: '出', speed: U(60, 90), tempo: 0.5 },
      });
      n++;
    }
  }
  return out;
}

/** where the flowers lie (for the branches behind them to leave room: 留花): their petals' outlines on the sheet */
export function bloomShadows(p: OldPlum): V[][] {
  return p.blooms.flatMap((b) => flowerShadow(b.spec).map((poly) => poly.map(([x, y]): V => [x + b.at[0], y + b.at[1]])));
}
