// 坡石: the near bank the old plum stands on (定妆 断桥孤梅; films/busuanzi-yongmei/docs/paint/frames.md), painted the 南宋 way (马远,
// 夏圭: 一角 — the corner held by a boulder, the tree out of it, the rest of the sheet left to the mist) — rocks and
// a slope of earth, all of it quick dry 侧锋 in 淡 and 次 with 浓 on the edges that face the dark:
//   石  each rock: its outline 勾 in 侧锋 (浓), turning at its corners without lifting (折); its planes split by a
//       fold or two; 斧劈皴 — broad quick sweeps down the planes' shadow sides, the tip on the fold. The big one
//       holds the corner, the old trunk rising from behind its right shoulder; a smaller one at the water
//   坡  the earth between, its top edge a stroke or two, the tip along the edge (crisp) and the belly below
//   苔  dots of 焦 in clusters on the rocks' tops and where the slope meets the trunk (叶筋: small)
//   草  dry grass at the rocks' edges, bent left by the wind (the rain slants that way)
// Every stroke keeps off the trunk (the tree is painted on the same level, in front).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { MoTone } from '@runzhi/engine/paint/ink';
import type { IntentJson, Part, PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { V2 } from '@runzhi/engine/paint/frame/swath';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const D = Math.PI / 180;

export interface RockSpec {
  /** its silhouette from its left foot over the top to its right foot */
  pts: V2[];
  /** which of its points are the top's left and right corners (left of the first the lit side, right of the second
   *  the shadow side) */
  corners: [number, number];
  /** its folds (top → down); the first splits the lit plane from the shadow one */
  folds: V2[][];
  /** how big it is: its strokes' widths and its sweeps grow with it */
  k: number;
}

export interface BankSpec {
  /** the slope's top edge, left → right, in runs (each run one stroke; a run stops where the trunk stands) */
  slope: V2[][];
  rocks: RockSpec[];
  /** where the moss gathers */
  moss: V2[];
  /** grass: where each tuft roots, and how many blades */
  grass: [number, number, number][];
  /** the trunk's foot: x from, to (strokes keep off it) */
  trunk: [number, number];
  seed: number;
}

export const BANK: BankSpec = {
  slope: [[[53.5, 17], [60, 15.5], [68, 14.5]]],
  rocks: [
    {
      pts: [[-3, -3], [-3, 25], [2, 31.5], [9, 36.5], [18, 38.5], [26, 35.5], [31, 30], [34, 22], [35.5, 12], [35, -3]],
      corners: [2, 5],
      folds: [[[18, 38.5], [20.5, 27], [19, 15], [20.5, 2]], [[9, 36.5], [7.5, 29], [9, 21]]],
      k: 1.35,
    },
    {
      pts: [[64, -3], [64.5, 7], [69, 14.5], [81, 18], [87.5, 14.5], [96, 10.5], [100.5, 3], [102, -3]],
      corners: [2, 4],
      folds: [[[81, 18], [82.5, 9], [81.5, -2]]],
      k: 1,
    },
  ],
  moss: [[13, 37.5], [27, 34], [55, 16.5], [76, 17.5], [92, 11.5], [3, 32]],
  grass: [[25, 35.5, 5], [31.5, 29.5, 3], [57, 16.5, 3], [4, 32.5, 4], [86, 15, 3]],
  trunk: [35, 53],
  seed: 61,
};

/** the sheet under the bank (for the 染 under it): the big rock to its shoulder, the slope behind the trunk, the
 *  small rock */
export function bankShape(b: BankSpec = BANK): V2[] {
  const [A, B] = b.rocks;
  return [[-3, -3], ...A.pts.slice(1, -2), [40, 19], ...b.slope[0], ...B.pts.slice(2)];
}

/** the silhouette's height at x (its highest crossing) */
export function topAt(R: V2[], x: number) {
  let y = -1e9;
  for (let i = 1; i < R.length; i++) {
    const [ax, ay] = R[i - 1], [bx, by] = R[i];
    if ((x - ax) * (x - bx) > 0 || ax === bx) continue;
    y = Math.max(y, ay + ((x - ax) / (bx - ax)) * (by - ay));
  }
  return y;
}

export function paintBank(b: BankSpec = BANK): PlanStroke[] {
  const r = rng(b.seed);
  const U = (a: number, c: number) => a + (c - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const S = (part: Part, brush: string, tone: MoTone, hand: string, intent: IntentJson, extra: Partial<PlanStroke> = {}) =>
    out.push({ id: `an${n++}`, part, brush, tone, hand, visible: true, gap: 0.15, intent: { ...intent, path: intent.path.map(([x, y]): V2 => [r3(x), r3(y)]) }, ...extra });
  // a line pushed down (−) or up (+) along its normal, by d mm
  const shift = (pts: V2[], d: number): V2[] =>
    pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [p[0] - (dy / l) * d, p[1] + (dx / l) * d];
    });

  // 石: angular blocks, lit from the upper left. The lit side a thin broken line of 次; the top edge in 浓 侧锋, the
  // tip on the edge; the shadow side 浓 and broad, the tip outside (going round the rock clockwise, outside is to the
  // left of the way the brush goes: feng > 0)
  b.rocks.forEach((rk, ri) => {
    const [c0, c1] = rk.corners, R = rk.pts, k = rk.k, hand = 'shi';
    const lit = R.slice(0, c0 + 1), cut = Math.max(1, Math.floor(lit.length / 2));
    S('皴', 'baiyun', '次', hand, { path: lit.slice(0, cut + 1), width: [1.2 * k, 1.5 * k, 1.1 * k], feng: 0.5, qi: '顺', shou: '出', speed: U(150, 190), tempo: 0.5 }, { sat: 0.3 });
    S('皴', 'baiyun', '次', hand, { path: lit.slice(cut), width: [1.0 * k, 1.4 * k, 1.2 * k], feng: 0.5, qi: '露', shou: '出', speed: U(150, 190), tempo: 0.5 }, { sat: 0.3, dip: false, gap: 0.08 });
    S('皴', 'baiyun', '浓', hand, { path: R.slice(c0, c1 + 1), width: [2.4 * k, 3.2 * k, 3.0 * k], feng: 1.15, qi: '藏', shou: '提', speed: U(120, 150), tempo: 0.6 }, { sat: 0.28 });
    S('皴', 'baiyun', '浓', hand, { path: R.slice(c1), width: [3.4 * k, 4.2 * k, 3.8 * k, 3.0 * k], feng: 1.2, qi: '顺', shou: '出', speed: U(140, 170), tempo: 0.5 }, { sat: 0.28, gap: 0.08 });
    rk.folds.forEach((f, i) => S('皴', 'baiyun', i ? '淡' : '次', hand, { path: f, width: [2.4 * k, 2.0 * k, 1.4 * k], feng: 1.1, qi: '顺', shou: '出', speed: U(160, 200), tempo: 0.5 }, { sat: 0.3, gap: 0.1 }));
    // 斧劈皴: a few broad quick sweeps of the brush's side from under the top edge, cut down the planes — three on
    // the shadow plane (right of the first fold), overlapping, steeper than its edge; one pale on the lit plane
    const fx = rk.folds[0][0][0], x1 = R[c1 + 1][0];
    const sweeps: [V2, number, MoTone, number][] = [];
    for (let j = 0; j < 3; j++) {
      const x = fx + 2 + ((x1 - fx - 6) * (j + 0.2)) / 3 + U(-1, 1);
      sweeps.push([[x, topAt(R, x) - U(0.8, 2)], U(8, 10) * k, (['浓', '淡', '次'] as MoTone[])[j], -72 + U(-8, 8)]);
    }
    sweeps.push([[R[c0][0] + 4 * k, topAt(R, R[c0][0] + 4 * k) - 2], 7 * k, '淡', -100]);
    sweeps.forEach(([p, w, tone, deg], j) => {
      const L = U(10, 14) * k, a = deg * D;
      const path: V2[] = [p, [p[0] + 0.5 * L * Math.cos(a), p[1] + 0.5 * L * Math.sin(a)], [p[0] + L * Math.cos(a - 0.08), p[1] + L * Math.sin(a - 0.08)]];
      S('皴', 'baiyun', tone, 'cun-shi', { path, width: [w, w * 0.9, w * 0.55], feng: 1.35, qi: '顺', shou: '出', speed: U(240, 300), tempo: 0.4 }, { sat: 0.23, dip: j % 2 === 0, gap: 0.1 });
    });
  });
  // 坡: the earth's top edge between them — the tip along the edge (the hair's tip is to the left of the way the
  // brush goes for feng > 0: going right, that is up), the belly below; then, paler, the ground under it
  b.slope.forEach((run) => {
    const w = 7;
    S('皴', 'baiyun', '次', 'cun-shi', { path: shift(run, -w / 2 + 1), width: [w * 0.7, w, w * 0.9, w * 0.6], feng: 1.25, qi: '顺', shou: '出', speed: U(170, 210), tempo: 0.5 }, { sat: 0.26, gap: 0.2 });
    const sub = run.map(([x, y]): V2 => [x + U(-1.5, 1.5) + 2, y]);
    S('皴', 'baiyun', '淡', 'cun-shi', { path: shift(sub, -(w - 1) - U(0, 2)), width: [w * 0.6, w * 0.9, w * 0.5], feng: 1.2, qi: '顺', shou: '出', speed: U(200, 250), tempo: 0.5 }, { sat: 0.24, gap: 0.12 });
  });
  // the trunk's foot: a root out each side, gripping (浓, dry, 侧锋, the tip on the root's top) — the left one over
  // the big rock's shoulder
  const [t0, t1] = b.trunk;
  S('干', 'baiyun', '浓', 'shi', { path: [[t0 + 2.5, 17], [t0 - 2, 19.5], [t0 - 7, 23.5]], width: [4.5, 3.2, 1.6], feng: 1.0, qi: '顺', shou: '出', speed: U(120, 150), tempo: 0.5 }, { sat: 0.36, gap: 0.12 });
  S('干', 'baiyun', '浓', 'shi', { path: [[t1 - 2.5, 14.5], [t1 + 2.5, 12], [t1 + 8, 10]], width: [4.2, 3, 1.4], feng: 1.0, qi: '顺', shou: '出', speed: U(120, 150), tempo: 0.5 }, { sat: 0.36, gap: 0.12, dip: false });
  // 苔: clusters of three to six dots, 焦
  b.moss.forEach((c, i) => {
    const k = 3 + Math.floor(r() * 4);
    for (let j = 0; j < k; j++) {
      const p: V2 = [c[0] + U(-3.5, 3.5), c[1] + U(-0.6, 1.4)], a = U(0, 180) * D, h = U(0.05, 0.2);
      S('苔', 'yejin', '焦', `tai-${i % 3}`, { path: [[p[0] - h * Math.cos(a), p[1] - h * Math.sin(a)], [p[0] + h * Math.cos(a), p[1] + h * Math.sin(a)]], width: U(0.55, 1.05), qi: '顺', shou: '提', speed: 40, tempo: 0.25 }, { sat: 0.32, gap: 0.08, dip: j === 0 });
    }
  });
  // 草: dry blades at the rocks' edges, from the root out, leaning left and bending further as they go (the wind
  // off the water), long and short, a few broken short
  b.grass.forEach(([x0, y0, nb], gi) => {
    for (let j = 0; j < nb; j++) {
      const a = (90 + U(6, 42)) * D, L = U(3.5, 10) * (j === 0 ? 1.2 : 1), x = x0 + U(-2, 2), bend = U(8, 24) * D;
      const path: V2[] = [[x, y0], [x + 0.5 * L * Math.cos(a), y0 + 0.5 * L * Math.sin(a)], [x + 0.5 * L * Math.cos(a) + 0.5 * L * Math.cos(a + bend), y0 + 0.5 * L * Math.sin(a) + 0.5 * L * Math.sin(a + bend)]];
      S('梢', 'yejin', r() < 0.4 ? '焦' : '浓', 'cao', { path, width: [0.75, 0.5, 0.12], qi: '顺', shou: '出', speed: U(100, 150), tempo: 0.5 }, { sat: 0.4, gap: 0.08 });
    }
  });
  return out;
}
