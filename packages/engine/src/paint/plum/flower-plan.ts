// 圈花, 点花, 生枝 (画笔 B5; plum.md §5.4–5.5, §9): the flower shots of the plum lab.
//
//   圈花  eight flowers drawn the manual's way (flower.ts), 叶筋, at the page's 11–13 mm: 正面 (12 and 7
//         stamens), 侧面, 背面, half open, a bud, and a 消寒花 (5 + 4 petals, 鉤蒂) from the front and behind;
//   点花  the boneless flower: five dabs of 淡墨 with 白云 (羊毫 has no calibration yet), then its stamens and
//         anthers in 焦 with 叶筋 — and the five dabs alone beside it;
//   生枝  三花全放 (p.12): a twig growing up with three open flowers in a 品 triangle; the twig is painted with
//         room left for the flowers (留花) — broken where a flower lies over it.
//
// Sheet mm, x right, y up. No parameter properties or enums here: the tools run this file under Node's type
// stripping.

import type { ShotPlan } from './lab-plan';
import type { IntentJson, PlanStroke } from './plan';
import { flowerShadow, flowerStrokes, placeFlower, type FlowerSpec, type FlowerStroke } from './flower';
import { runOn } from './qishou';

type V = [number, number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** a flower's strokes as planned: 叶筋, one hand. The brush is 叶筋(细) held upright (brush.ts YEJIN_XI;
 *  calib-yejin-xi.json at alt 0): held as the twigs are (17° off upright, 9 segments) its contact trails the
 *  handle 6 mm and a 3 mm petal arc comes out as a wide loop, and every touch of its 1.1 mm last segment is a
 *  blot (B5-LOG) */
function flowerPlan(strokes: FlowerStroke[], hand: string, gap = 0.08): PlanStroke[] {
  // (the anthers and sepals a little dry: a full brush of 焦 pools at every dot and bleeds into a ball)
  return strokes.map((s, n) => ({ id: `${hand}-${n}`, part: s.part, brush: 'yejin-xi', tone: s.tone, ...(s.part === '英' || s.part === '蒂' ? { sat: 0.25 } : {}), visible: true, hand, gap, intent: s.intent }));
}

/** the 圈花 sheet's flowers, four by two in cells of 22 mm */
export const QUAN_CELL = 22;
export const QUAN: { spec: FlowerSpec; name: string }[] = [
  { name: '正面 · 鬚十二', spec: { petals: 5, size: 12, open: 1, tilt: 8, spin: 90, stamens: 12, calyx: '点', seed: 1 } },
  { name: '正面 · 鬚七', spec: { petals: 5, size: 12, open: 1, tilt: 10, spin: 90, stamens: 7, calyx: '点', seed: 5 } },
  { name: '侧面', spec: { petals: 5, size: 12, open: 0.7, tilt: 65, spin: 90, stamens: 12, calyx: '点', seed: 2 } },
  { name: '背面', spec: { petals: 5, size: 12, open: 1, tilt: 172, spin: 90, stamens: 12, calyx: '点', seed: 3 } },
  { name: '半放', spec: { petals: 5, size: 11, open: 0.4, tilt: 40, spin: 70, stamens: 7, calyx: '点', seed: 7 } },
  { name: '蕊', spec: { petals: 5, size: 8, open: 0.05, tilt: 60, spin: 90, stamens: 0, calyx: '点', seed: 4 } },
  { name: '消寒花 · 正', spec: { petals: 5, inner: 4, size: 13, open: 1, tilt: 22, spin: 90, stamens: 12, calyx: '钩', seed: 6 } },
  { name: '消寒花 · 背', spec: { petals: 5, inner: 4, size: 13, open: 1, tilt: 165, spin: 90, stamens: 12, calyx: '钩', seed: 8 } },
];

export function quanCells(): V[] {
  return QUAN.map((_, k) => [(k % 4) * QUAN_CELL + QUAN_CELL / 2, (1 - Math.floor(k / 4)) * QUAN_CELL + QUAN_CELL / 2]);
}

export function flowerShot(): ShotPlan {
  const cells = quanCells();
  const strokes = QUAN.flatMap((q, k) => flowerPlan(placeFlower(flowerStrokes(q.spec), cells[k][0], cells[k][1]), `quan-${k}`));
  return {
    id: 'quan', label: '圈花',
    caption: '圈花(梅谱 pp.10–11):正面、侧面、背面、半放、蕊、消寒花 —— 叶筋;瓣与心次墨,鬚、英、點蒂焦墨,消寒花鉤蒂',
    sheet: { x0: -1, y0: -1, w: 4 * QUAN_CELL + 2, h: 2 * QUAN_CELL + 2 }, view: { cx: 2 * QUAN_CELL, cy: QUAN_CELL, field: 4 * QUAN_CELL + 4 },
    cell: 0.07, strokes,
    names: QUAN.map((q, k) => ({ at: [cells[k][0] - QUAN_CELL / 2 + 0.8, cells[k][1] + QUAN_CELL / 2 - 1.2] as V, text: q.name })),
  };
}

/** 点花: five dabs of 淡墨 about a centre, each a short stroke out along its petal (plum.md §5.5) */
export function dianDabs(cx: number, cy: number, size: number, spin: number, seed: number, hand = `dian-${seed}`): PlanStroke[] {
  const out: PlanStroke[] = [];
  let r = seed;
  const U = (a: number, b: number) => {
    r = (r * 16807) % 2147483647;
    return a + ((b - a) * r) / 2147483647;
  };
  for (let i = 0; i < 5; i++) {
    const a = ((spin + 72 * i + U(-7, 7)) * Math.PI) / 180, k = size / 12;
    const r0 = 2.1 * k, r1 = r0 + U(0.7, 1.1) * k, w = U(3.7, 4.2) * k;
    // 侧锋, the hair laid along the radius and moved a little across it: the belly's side makes the petal.
    // 中锋 along the radius (either way) leaves the lying tuft's point at both ends: a five-rayed star
    const rm = (r0 + r1) / 2, h = 1.1 * k, ta = [-Math.sin(a), Math.cos(a)];
    const path: V[] = [-1, 0, 1].map((t) => [r3(cx + rm * Math.cos(a) + t * h * ta[0]), r3(cy + rm * Math.sin(a) + t * h * ta[1])]);
    const intent: IntentJson = { path, width: [r3(w * 0.8), r3(w * 0.85), r3(w * 0.8)], feng: '侧', qi: '顺', shou: '提', speed: 14, tempo: 0.5 };
    // (淡 with less water than its own: a full brush of it floods a halo 5 mm round the flower)
    out.push({ id: `dian-${seed}-${i}`, part: '点瓣', brush: 'baiyun', tone: '淡', sat: 0.35, visible: true, hand, gap: 0.1, intent });
  }
  return out;
}

export function dianhuaShot(): ShotPlan {
  // the flower with its stamens: the dabs (白云), then 鬚、英 in 焦 with 叶筋 once the dabs have settled
  const spec: FlowerSpec = { petals: 5, size: 12, open: 1, tilt: 8, spin: 90, stamens: 7, calyx: null, seed: 11 };
  const fine = placeFlower(flowerStrokes(spec).filter((s) => s.part === '鬚' || s.part === '英'), 12, 10);
  const strokes = [
    ...dianDabs(12, 10, 12, 90, 3),
    ...flowerPlan(fine, 'dian-xu').map((p, n) => (n === 0 ? { ...p, after: 6.4 } : p)),
    ...dianDabs(34, 10, 12, 80, 7),
  ];
  return {
    id: 'dian', label: '点花', caption: '点花(没骨):白云淡墨五点为瓣;左:再以叶筋焦墨点鬚、英 —— 右:只五点',
    sheet: { x0: -1, y0: -1, w: 48, h: 22 }, view: { cx: 23, cy: 10, field: 50 }, cell: 0.07, strokes,
  };
}

// ——— 生枝 ———

function inside(q: V, poly: V[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function distTo(q: V, poly: V[]) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], ab: V = [b[0] - a[0], b[1] - a[1]], L2 = ab[0] * ab[0] + ab[1] * ab[1] || 1e-9;
    const t = Math.min(1, Math.max(0, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1]) / L2));
    d = Math.min(d, Math.hypot(q[0] - a[0] - t * ab[0], q[1] - a[1] - t * ab[1]));
  }
  return d;
}

/** 留花: a twig stroke broken where flowers lie over it (with `room` mm beyond its own half width): the
 *  pieces left, each a stroke of its own — the twig resumes past a flower 藏 and stops short of one 回 */
export function leaveRoom(p: PlanStroke, shadows: V[][], room = 0.5, minLen = 4, step = 2.5, cut: { qi: IntentJson['qi']; shou: IntentJson['shou'] } = { qi: '藏', shou: '回' }): PlanStroke[] {
  const path = p.intent.path, wid = p.intent.width;
  const W = (s: number) => {
    if (typeof wid === 'number') return wid;
    const x = s * (wid.length - 1), i = Math.min(wid.length - 2, Math.floor(x));
    return wid[i] + (wid[i + 1] - wid[i]) * (x - i);
  };
  const L: number[] = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const total = L[L.length - 1], n = Math.max(2, Math.ceil(total / 0.2));
  const at = (l: number): V => {
    let i = 1;
    while (i < L.length - 1 && L[i] < l) i++;
    const f = (l - L[i - 1]) / (L[i] - L[i - 1] || 1);
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f];
  };
  const free: boolean[] = [];
  for (let k = 0; k <= n; k++) {
    const s = k / n, q = at(s * total), m = W(s) / 2 + room;
    free.push(!shadows.some((poly) => inside(q, poly) || distTo(q, poly) < m));
  }
  const runs: [number, number][] = [];
  let a = -1;
  for (let k = 0; k <= n; k++) {
    if (free[k] && a < 0) a = k;
    if ((!free[k] || k === n) && a >= 0) {
      runs.push([a, free[k] ? k : k - 1]);
      a = -1;
    }
  }
  if (runs.length === 1 && runs[0][0] === 0 && runs[0][1] === n) return [p];
  const out: PlanStroke[] = [];
  for (const [k0, k1] of runs) {
    const s0 = k0 / n, s1 = k1 / n;
    if ((s1 - s0) * total < minLen) continue;
    const m = Math.max(2, Math.ceil(((s1 - s0) * total) / step));
    const pts: V[] = Array.from({ length: m + 1 }, (_, j) => at((s0 + ((s1 - s0) * j) / m) * total).map(r3) as V);
    const ws = Array.from({ length: 9 }, (_, j) => r3(W(s0 + ((s1 - s0) * j) / 8)));
    out.push({
      ...p, id: `${p.id}-${out.length}`, gap: out.length ? 0.12 : p.gap,
      intent: { ...p.intent, path: pts, width: ws, qi: k0 === 0 ? p.intent.qi : cut.qi, shou: k1 === n ? p.intent.shou : cut.shou },
    });
  }
  return out;
}

/** 三花全放 (p.12, the right leaf's lower left): a twig growing up from the lower left, broken once (折),
 *  three small twigs off it; three open flowers in a 品 on it, two below and one above, close enough to
 *  overlap (the front one whole, the ones behind it cut where it lies over them), a bud near the tip */
export const SHENGZHI_FLOWERS: { spec: FlowerSpec; at: V }[] = [
  { at: [25.5, 62], spec: { petals: 5, size: 13.5, open: 1, tilt: 12, spin: 80, stamens: 12, calyx: '点', seed: 21 } },
  { at: [14, 61], spec: { petals: 5, size: 12.5, open: 1, tilt: 30, spin: 100, stamens: 12, calyx: '点', seed: 22, roll: 20 } },
  { at: [20.5, 72.5], spec: { petals: 5, size: 12.5, open: 0.9, tilt: 22, spin: 95, stamens: 7, calyx: '点', seed: 23, roll: -10 } },
  { at: [33.5, 96], spec: { petals: 5, size: 7, open: 0.05, tilt: 60, spin: 90, stamens: 0, calyx: '点', seed: 24, roll: -25 } },
];

function twig(): PlanStroke[] {
  const B = (id: string, part: PlanStroke['part'], path: V[], width: number[], qi: IntentJson['qi'], shou: IntentJson['shou'], speed: number): PlanStroke => ({
    id: `shengzhi-${id}`, part, brush: 'baiyun', tone: '浓', sat: 0.4, visible: true, hand: 'shengzhi-zhi', intent: { path: shou === '出' ? runOn(path) : path, width, qi, shou, speed, tempo: 0.5 },
  });
  return [
    // the main stroke from the foot, 折 where it turns (behind the flowers)
    B('a', '枝', [[2, 4], [6, 14], [10, 25], [14, 36], [17, 46], [19.5, 55]], [2.6, 2.5, 2.35, 2.2, 2.05, 1.9, 1.8, 1.7, 1.7], '藏', '顿', 70),
    B('b', '枝', [[19.5, 55], [22, 64], [25.5, 74], [29, 84], [32, 92.5]], [1.6, 1.5, 1.35, 1.2, 1.05, 0.9, 0.75, 0.6, 0.45], '藏', '出', 85),
    // small twigs (梢): left low, right below the flowers, left above them
    B('c', '梢', [[8.6, 21], [4, 28], [0.5, 36], [-1.5, 42]], [1.1, 1.0, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.28], '露', '出', 90),
    B('d', '梢', [[17.4, 42], [23, 44], [30, 47], [36, 51]], [1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.32, 0.26], '露', '出', 90),
    B('e', '梢', [[27.2, 80], [23.5, 86], [21.5, 92], [21, 98]], [0.9, 0.8, 0.7, 0.6, 0.52, 0.44, 0.36, 0.3, 0.25], '露', '出', 90),
  ];
}

export function shengzhiShot(): ShotPlan {
  // the flowers as seen (flowerShadow sees them as flowerStrokes does), where they sit
  const shadowOf = (f: (typeof SHENGZHI_FLOWERS)[number]) => flowerShadow(f.spec).map((poly) => poly.map(([x, y]) => [x + f.at[0], y + f.at[1]] as V));
  const shadows = SHENGZHI_FLOWERS.flatMap(shadowOf);
  const branch = twig().flatMap((p) => leaveRoom(p, shadows));
  // the flowers front to back: each cut where the ones before it lie over it (its outline stops at theirs)
  const flowers = SHENGZHI_FLOWERS.flatMap((f, k) => {
    const front = SHENGZHI_FLOWERS.slice(0, k).flatMap(shadowOf);
    const plan = flowerPlan(placeFlower(flowerStrokes(f.spec), f.at[0], f.at[1]), `shengzhi-${k}`);
    const cut = front.length ? plan.flatMap((p) => leaveRoom(p, front, 0.15, 0.6, 0.4, { qi: '露', shou: '出' })) : plan;
    return cut.map((p, n) => (n === 0 ? { ...p, after: 0.3 + 0.4 * k } : p));
  });
  return {
    id: 'shengzhi', label: '生枝',
    caption: '生枝 · 三花全放(梅谱 p.12):枝白云浓墨,遇花即断(留花);花叶筋,三花成品字、前掩后,梢头一蕊',
    sheet: { x0: -12, y0: -2, w: 62, h: 108 }, view: { cx: 19, cy: 52, field: 66 }, cell: 0.07,
    strokes: [...branch, ...flowers],
  };
}
