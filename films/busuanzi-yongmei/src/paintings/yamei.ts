// 犹有花枝俏 (定妆; films/busuanzi-yongmei/docs/paint/frames.md; films/busuanzi-yongmei/docs/DESIGN.md「犹有花枝俏」to「只把春来报」; brush/plum.md §8.6): the
// plum on the cliff's top, where 犹's push ends — the 九九消寒图. The night of the winter solstice under the full
// moon: an old plum out of a crack in the cliff's shoulder (the rock lower right, snow along its top), its trunk
// like iron (老干如铁) leaning out over the void, its long limb reaching away toward the valley (马远's 拖枝), a
// limb hanging toward the depth, new shoots straight up (新枝如箭); snow on the old wood (雪露七分); nine flowers
// of the 消寒图, each of nine petals (复瓣: five, and four inside; plum.md §13), white (蛤粉) drawn over in fine lines
// (马麟《层叠冰绡图》); the tree's other flowers still closed. The sky night-grey with 花青, darkest overhead,
// paler to the right where the moon is (off the sheet) and down into the void, the valley's mist.
// Each night (the film's 'days') a petal is dyed her red (胭朱: 胭脂 warmed with a little 朱砂), over its white — the
// lowest flower's first, its outer five before its inner four, the eighty-first on the highest flower, where the
// first sun lands: in moonlight a deep, greyed red (the rods, painting.wgsl look), at sunrise red.
// A sheet of 320 × 180 mm in five levels:
//   hua   the flowers and the snow, 0.08 mm: 蛤粉, the flowers' lines in 墨 over it once dry
//   ran   the rouge, 0.1 mm: 胭脂 over the white, a dab into each petal on its day
//   shu   the tree, 0.15 mm (oldplum.ts, the dry style: the trunk in 侧锋 nearly dry, 中锋 limbs, shoots, moss)
//   shi   the rock, 0.2 mm: a wash, its top left white for the snow; 斧劈 in dry strokes; the crack; moss
//   tian  the sky and the void, 0.4 mm: 墨 (the fine part) with 花青 (the coarse part), clouds run in wet
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { MO } from '@runzhi/engine/paint/ink';
import { flowerShadow } from '@runzhi/engine/paint/plum/flower';
import type { PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import { growPlum, paintOldPlum, snowOn, type OldPlum } from './oldplum';
import type { Box, FramePlan, LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { redFlower } from './rouge';
import { dabs, fbm, field, polygonSdf, region, vnoise, type V2 } from '@runzhi/engine/paint/frame/swath';

const SHEET = { w: 320, h: 180 };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
/** a tone's ink all in its fine part, as dark as it was (the renderer's coarse part absorbs this many times more) —
 *  for a level whose coarse part is another pigment */
const INK_COARSE = 2.2;
const fineOf = ([c, f]: V2) => f + INK_COARSE * c;
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------------------------------------ the rock

/** the shoulder's top, left → right: out of the void at the bottom, rising in steps to the right and off the sheet */
const ROCK_TOP: V2[] = [
  [116, -4], [128, 6], [140, 12], [152, 15], [160, 23], [174, 28], [186, 36], [196, 45], [210, 50], [224, 57], [234, 67],
  [250, 73], [262, 85], [278, 94], [290, 107], [304, 115], [324, 128],
];
export function rockTop(x: number) {
  if (x <= ROCK_TOP[0][0]) return ROCK_TOP[0][1] - (ROCK_TOP[0][0] - x);
  let i = 1;
  while (i < ROCK_TOP.length - 1 && ROCK_TOP[i][0] < x) i++;
  const [ax, ay] = ROCK_TOP[i - 1], [bx, by] = ROCK_TOP[i], f = clamp01((x - ax) / (bx - ax));
  return ay + (by - ay) * f + 1.6 * (fbm(x / 9, 0.5, 501, 3) - 0.5) + 0.6 * (vnoise(x / 2.2, 1.5, 502) - 0.5);
}
/** how deep the snow lies on the rock's top (mm) */
const snowDepth = (x: number) => 3.5 + 3.5 * fbm(x / 14, 2.5, 503, 3);

/** where the plum comes out of the rock (a crack in the shoulder's face, under the snow) */
const ROOT: V2 = [240, 50];

function rockPoly(): V2[] {
  const pts: V2[] = [];
  for (let x = ROCK_TOP[0][0]; x <= SHEET.w + 2; x += 1.5) pts.push([x, rockTop(x)]);
  pts.push([SHEET.w + 2, -2], [ROCK_TOP[0][0], -2]);
  return pts;
}

/** the rock's wash: night on the shoulder's face, seen against the moon (its face in shade) — dark, darkest just under
 *  the snow and where it falls away left into the void; its top left white, the snow */
function rockWash(): WashPlan {
  return {
    id: 'shi', t0: 0.3,
    lay: (m, g) =>
      region(m, g, {
        sdf: polygonSdf(g, rockPoly()), feather: 1.2, rag: 0.8, ragScale: 4,
        sat: (x, y) => {
          const d = rockTop(x) - y, s = snowDepth(x);
          return 0.62 * smooth(s, s + 1.8, d);
        },
        ink: (x, y) => {
          const d = rockTop(x) - y - snowDepth(x);
          const k = (0.95 + 0.7 * smooth(12, 2, d) + 0.5 * smooth(170, 130, x)) * (0.75 + 0.5 * fbm(x / 10, y / 10, 511, 3));
          return ink('次', k);
        },
        dir: -35, width: 9, speed: 160, t0: 0.3, front: 30, vary: [0.15, 0.3], varyScale: 6, seed: 512,
      }),
  };
}

/** 斧劈: once the wash is dry, the face cut with the brush on its side, nearly dry, in 浓 — short strokes pulled down
 *  and to the left as the rock's planes lie, densest under the snow; the crack the plum comes out of; moss */
function rockStrokes(): PlanStroke[] {
  const r = rng(521);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const S = (part: PlanStroke['part'], brush: string, tone: keyof typeof MO, hand: string, path: V2[], width: number | number[], speed: number, sat: number, extra: Partial<PlanStroke['intent']> = {}, more: Partial<PlanStroke> = {}) =>
    out.push({
      id: `shi${n++}`, part, brush, tone, hand, visible: true, sat, gap: 0.1, after: 4.2,
      intent: { path: path.map(([x, y]): V2 => [r3(x), r3(y)]), width, qi: '顺', shou: '出', speed, tempo: 0.5, ...extra },
      ...more,
    });
  const dipped = new Set<string>();
  for (let i = 0; i < 34; i++) {
    // where: along the top, under the snow, more of them toward the top
    const x = U(130, 318), top = rockTop(x) - snowDepth(x), depth = Math.pow(r(), 1.8) * Math.min(48, top - 2);
    const y = top - 1.5 - depth;
    if (y < 3) continue;
    const a = (U(-125, -100) * Math.PI) / 180, l = U(9, 24) * (1 - 0.4 * (depth / 48)), w = U(4.5, 8);
    const b: V2 = [x + l * Math.cos(a), y + l * Math.sin(a)];
    const mid: V2 = [(x + b[0]) / 2 + U(-1.2, 1.2), (y + b[1]) / 2];
    // (a hand dips before its first stroke, then every third)
    const hand = `fu-${i % 4}`, dip = !dipped.has(hand) || i % 3 === 0;
    dipped.add(hand);
    S('皴', 'baiyun', r() < 0.35 ? '焦' : '浓', hand, [[x, y], mid, b], [r3(0.8 * w), r3(w), r3(0.55 * w)], U(150, 210), U(0.24, 0.29), { feng: 1.2 * (r() < 0.75 ? 1 : -1) }, { dip });
  }
  // the crack: from the root down the face, in 焦, broken
  const crack: V2[] = [[ROOT[0] + 1, ROOT[1] - 2], [ROOT[0] - 3, ROOT[1] - 11], [ROOT[0] - 1.5, ROOT[1] - 19], [ROOT[0] - 6, ROOT[1] - 29], [ROOT[0] - 4, ROOT[1] - 38]];
  S('线', 'yejin', '焦', 'lie', crack.slice(0, 3), [0.9, 1.5, 1.1, 0.5], 60, 0.32);
  S('线', 'yejin', '焦', 'lie', crack.slice(2), [0.8, 1.3, 0.9, 0.3], 60, 0.32);
  // moss: dots of 焦 just under the snow, in threes and fives
  for (const [i, x] of [150, 196, 268, 300].entries()) {
    const y0 = rockTop(x) - snowDepth(x) - 1;
    const k = 3 + 2 * Math.floor(r() * 2);
    for (let q = 0; q < k; q++) {
      const d: V2 = [x + U(-4, 4), y0 + U(-1.6, 0.4)], h = U(0.1, 0.25), a = U(0, Math.PI);
      S('苔', 'yejin', '焦', `tai-${i % 3}`, [[d[0] - h * Math.cos(a), d[1] - h * Math.sin(a)], [d[0] + h * Math.cos(a), d[1] + h * Math.sin(a)]], U(0.6, 1.1), 40, 0.32, { qi: '顺', shou: '提', tempo: 0.25 }, { dip: q === 0, gap: 0.06, after: 6 });
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the plum

/** the plum laid on the sheet: the trunk out of the crack, leaning up and left; the long limb out over the void,
 *  falling a little as it goes; a branch rising from the trunk's top; a younger limb up off the long one; a limb
 *  hanging off it toward the depth; a dead stub where the old top broke */
export function growCliffPlum(): OldPlum {
  const inRock = (p: V2, m: number) => p[1] < rockTop(p[0]) + m;
  const p = growPlum({
    seed: 1962,
    wood: [
      { id: 'gan', kind: '干', pts: [ROOT, [232, 64], [226, 77], [214, 88], [205, 94]], w: [14, 12.5, 11, 9.5, 8], tone: '焦', step: 5, amp: 1.8 },
      { id: 'ku', kind: '干', pts: [[227, 76], [234, 91], [230, 104], [235, 115]], w: [6, 5, 4, 2.6], tone: '焦', step: 4, amp: 1.3 },
      {
        id: 'tuo', kind: '枝', pts: [[207, 93], [186, 97], [167, 90], [148, 94], [128, 85], [110, 89], [92, 80], [76, 83], [62, 75], [50, 77]],
        w: [7, 6, 5, 4.2, 3.4, 2.7, 2.1, 1.6, 1.2, 0.8], tone: '浓', step: 6, amp: 0.9,
      },
      { id: 'shang', kind: '枝', pts: [[212, 90], [204, 110], [210, 128], [201, 146], [206, 163]], w: [5, 4, 3, 2, 1.1], tone: '浓', step: 6, amp: 0.8 },
      { id: 'yang', kind: '枝', pts: [[150, 93], [141, 111], [146, 127], [137, 142]], w: [3, 2.4, 1.7, 1], tone: '次', step: 5, amp: 0.6 },
      { id: 'xia', kind: '枝', pts: [[121, 87], [113, 72], [105, 63], [100, 50]], w: [2.6, 2, 1.5, 0.9], tone: '浓', step: 5, amp: 0.6 },
    ],
    shoots: [
      { on: 'tuo', s0: 0.12, s1: 0.97, every: 15, hang: 0.25 },
      { on: 'shang', s0: 0.25, s1: 0.92, every: 14, hang: 0 },
      { on: 'yang', s0: 0.3, s1: 0.9, every: 12, hang: 0 },
      { on: 'xia', s0: 0.3, s1: 0.9, every: 12, hang: 0.5 },
    ],
    spurs: ['tuo', 'shang', 'yang', 'xia'],
    shootOut: (p) => p[1] > 172 || p[1] < 16 || p[0] < 8 || p[0] > 312 || inRock(p, 4),
    flowerOut: (p) => p[1] > 170 || p[1] < 14 || p[0] < 8 || inRock(p, 7),
    // most still closed on the solstice night; the buds sitting on their twigs
    stages: [0.45, 0.3],
    budOff: 0.1,
  });
  // (no shoot in 淡: against the night sky's grey a pale twig was gone, its buds hanging in the air)
  return { ...p, limbs: p.limbs.map((L) => (L.kind === '梢' && L.tone === '淡' ? { ...L, tone: '次' } : L)) };
}

/** the nine flowers of the 消寒图 (plum.md §8.6, §13): open flowers spread over the tree — the one nearest the
 *  middle of its flowers, then each next the farthest from those taken — made 消寒花 (five petals and four inside,
 *  the sepals outlined for the powder and the rouge: flower.ts); the tree's other open flowers half closed again.
 *  Returns their indices in the order of their days: the lowest first, the highest last */
function xiaohan(p: OldPlum): number[] {
  const cand = p.blooms.map((_, i) => i).filter((i) => p.blooms[i].spec.open >= 0.99);
  const mid: V2 = [cand.reduce((s, i) => s + p.blooms[i].at[0], 0) / cand.length, cand.reduce((s, i) => s + p.blooms[i].at[1], 0) / cand.length];
  const d = (i: number, q: V2) => Math.hypot(p.blooms[i].at[0] - q[0], p.blooms[i].at[1] - q[1]);
  const pick = [cand.reduce((a, b) => (d(a, mid) <= d(b, mid) ? a : b))];
  while (pick.length < Math.min(9, cand.length)) {
    const far = (i: number) => Math.min(...pick.map((j) => d(i, p.blooms[j].at)));
    pick.push(cand.filter((i) => !pick.includes(i)).reduce((a, b) => (far(a) >= far(b) ? a : b)));
  }
  // (each its own: facing, three-quarter, side on, from behind with its sepals, one not yet full open; the biggest
  // twice the smallest — nine of one size, all facing, read as one stamp)
  pick.forEach((i, j) => {
    const b = p.blooms[i], [tilt, open, k, roll] = NINE_LOOK[j];
    b.spec = { ...b.spec, size: r3(b.spec.size * k), open, tilt, roll, inner: 4, calyx: '钩', stamens: tilt > 120 ? 0 : tilt > 60 ? 5 : 7 };
  });
  for (const i of cand) if (!pick.includes(i)) p.blooms[i].spec = { ...p.blooms[i].spec, size: r3(p.blooms[i].spec.size * 0.85), open: 0.45 };
  // (the buds near the nine opened a little or turned side on, smaller than they — three to five together, a stem's
  // worth; a bud far from all of them let go, the space left)
  const rv = rng(1979);
  const nearNine = (b: (typeof p.blooms)[number]) => Math.min(...pick.map((j) => Math.hypot(b.at[0] - p.blooms[j].at[0], b.at[1] - p.blooms[j].at[1])));
  const gone = new Set<number>();
  p.blooms.forEach((b, i) => {
    if (pick.includes(i) || b.spec.open >= 0.15) return;
    const dn = nearNine(b), u = rv();
    if (dn > 21) gone.add(i);
    else if (u < 0.3) b.spec = { ...b.spec, petals: 5, size: r3(6 + 2 * rv()), open: r3(0.4 + 0.15 * rv()), tilt: r3(25 + 40 * rv()), roll: r3(80 * rv() - 40), stamens: 5, calyx: '点' };
    else if (u < 0.5) b.spec = { ...b.spec, petals: 5, size: r3(6.5 + 1.5 * rv()), open: 1, tilt: r3(75 + 20 * rv()), roll: r3(90 * rv() - 45), stamens: 5, calyx: '点' };
  });
  // (and every flower not open drawn in against its wood: smaller and closed, where an open one was seated beside its
  // twig it hung in the air off it)
  p.blooms.forEach((b, i) => {
    if (b.spec.open >= 0.99 || pick.includes(i)) return;
    let best = { d: 1e9, q: b.at as V2, w: 0 };
    for (const L of p.limbs)
      for (let j = 1; j < L.pts.length; j++) {
        const a = L.pts[j - 1], c = L.pts[j], dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy || 1e-9;
        const t = clamp01(((b.at[0] - a[0]) * dx + (b.at[1] - a[1]) * dy) / l2), q: V2 = [a[0] + t * dx, a[1] + t * dy];
        const dd = Math.hypot(b.at[0] - q[0], b.at[1] - q[1]);
        if (dd < best.d) best = { d: dd, q, w: L.w[j] };
      }
    const want = 0.5 * best.w + 0.22 * b.spec.size;
    if (best.d <= want || best.d < 1e-6) return;
    const k = want / best.d;
    b.at = [r3(best.q[0] + (b.at[0] - best.q[0]) * k), r3(best.q[1] + (b.at[1] - best.q[1]) * k)];
  });
  // (the buds let go out of the tree's list, the nine's indices kept to it)
  const keep = p.blooms.map((_, i) => i).filter((i) => !gone.has(i));
  p.blooms = keep.map((i) => p.blooms[i]);
  return pick.map((i) => keep.indexOf(i)).sort((a, b) => p.blooms[a].at[1] - p.blooms[b].at[1]);
}

/** the nine's looks, in the order they are picked: tilt (deg: 0 facing, 90 side on, 180 from behind), how open, size
 *  (× the tree's), roll in the sheet (deg) */
const NINE_LOOK: [number, number, number, number][] = [
  [6, 1, 1.5, 0], [48, 1, 1.0, -30], [84, 1, 1.12, 35], [152, 1, 0.92, -20], [18, 1, 1.32, 10],
  [58, 0.62, 0.78, 40], [0, 1, 1.6, 0], [100, 1, 0.95, -40], [34, 0.85, 1.2, 15],
];

// ------------------------------------------------------------------------------------------------ the sky

/** the night sky, 烘染: grey from the top (墨 fine, a breath of 花青 coarse), paling to the right toward the moon and
 *  down into the void's mist; down to the rock's top, so the snow is left between; then the clouds run in while it
 *  is wet, long banks lying aslant */
function skyWashes(): WashPlan[] {
  const above = (x: number, y: number) => y > rockTop(x) + 0.4 * (vnoise(x / 2.5, 7.5, 531) - 0.5);
  const tone = (x: number, y: number) => (0.3 + 0.85 * smooth(10, 178, y) + 0.3 * smooth(260, 60, x) * smooth(70, 170, y)) * (0.85 + 0.3 * fbm(x / 20, y / 20, 532, 3));
  return [
    {
      id: 'tian', t0: 0.3,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => (above(x, y) ? 0.7 : 0),
          ink: (x, y) => [0.05 * (0.7 + 0.6 * fbm(x / 30, y / 30, 533, 3)), fineOf(ink('淡', tone(x, y)))],
          t: (x, y) => 0.3 + (180 - y) / 90 + x / 600,
        }),
    },
    {
      id: 'yun', t0: 1.6,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => {
            if (!above(x, y) || y < 70) return 0;
            const c = fbm(x / 70 + y / 160, y / 15, 534, 4);
            return 0.95 * smooth(0.52, 0.66, c);
          },
          ink: (x, y) => [0.04, fineOf(ink('淡', 1.3 * tone(x, y) * (0.8 + 0.4 * fbm(x / 9, y / 9, 535, 3))))],
          t: (x) => 1.6 + x / 300,
        }),
    },
  ];
}

// ------------------------------------------------------------------------------------------------ the plan

/** when the flowers' white is down and their level dries (s), before the lines go over it */
const FEN_DRY_HERE = 9.5;

/** the box round strokes and dabs, with a margin, inside the sheet */
function boxOf(pts: V2[], margin: number): Box {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  x0 = Math.max(0, x0 - margin);
  y0 = Math.max(0, y0 - margin);
  x1 = Math.min(SHEET.w, x1 + margin);
  y1 = Math.min(SHEET.h, y1 + margin);
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

/** how much larger a petal's dye is laid than the ellipse fitted to it (yameiPlan: then cut to the petal) */
const DYE_TO_EDGE = 1.35;

/** a cell's share inside any of the shapes (sheet mm), going to none over `past` mm outside them */
function within(g: { W: number; H: number; x0: number; y0: number; cell: number }, shapes: V2[][], past: number): Float32Array {
  const out = new Float32Array(g.W * g.H);
  for (const P of shapes) {
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    const cx0 = Math.max(0, Math.floor((Math.min(...xs) - past - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((Math.max(...xs) + past - g.x0) / g.cell));
    const cy0 = Math.max(0, Math.floor((Math.min(...ys) - past - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((Math.max(...ys) + past - g.y0) / g.cell));
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const x = g.x0 + (cx + 0.5) * g.cell, y = g.y0 + (cy + 0.5) * g.cell;
        let inside = false, d = Infinity;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          const [ax, ay] = P[j], [bx, by] = P[i];
          if (by > y !== ay > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
          const ex = bx - ax, ey = by - ay, s = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
          d = Math.min(d, Math.hypot(x - ax - s * ex, y - ay - s * ey));
        }
        const v = inside ? 1 : smooth(past, 0, d), k = cy * g.W + cx;
        if (v > out[k]) out[k] = v;
      }
  }
  return out;
}

export interface YameiOpts {
  /** when the k-th petal (1 … 81) is dyed, on the rouge level's clock (s); default every 0.25 s from 0.3 */
  dyeAt?: (k: number) => number;
}

/** the rock's body for the film's card (paint/frame/body.ts): it hides the sky behind it, its snow too */
export function yameiBody() {
  return (x: number, y: number): [number, number] => [smooth(0.2, -0.2, y - rockTop(x)), 0];
}

/** the nine flowers of the 消寒图 on the sheet, the lowest first (the film's snow lands on each as it opens:
 *  films/busuanzi-yongmei/src/choreo.ts) */
export function yameiNine(): V2[] {
  const p = growCliffPlum();
  return xiaohan(p).map((i) => [p.blooms[i].at[0], p.blooms[i].at[1]]);
}

/** the middle of the nine flowers on the sheet (where the push lands: films/busuanzi-yongmei/src/painted.ts) */
export function yameiAnchor(): V2 {
  const p = growCliffPlum(), nine = xiaohan(p);
  return [r3(nine.reduce((s, i) => s + p.blooms[i].at[0], 0) / 9), r3(nine.reduce((s, i) => s + p.blooms[i].at[1], 0) / 9)];
}

export function yameiPlan(o: YameiOpts = {}): FramePlan {
  const plum = growCliffPlum();
  const nine = xiaohan(plum);
  // the white by eight hands (the nine flowers' eighty-one petals and the rest take some eight seconds), the lines
  // by six once it is dry; the snow by two
  const painted = paintOldPlum(plum, 11, 'dry', { flowers: 'fen', hands: 8, lines: 6, fenDry: FEN_DRY_HERE, spread: true, petalTone: '淡', petalIn: 0.11 });
  const flowers = [...snowOn(plum, 13, 2, 'line'), ...painted.flowers];
  const dyeAt = o.dyeAt ?? ((k: number) => 0.3 + 0.25 * (k - 1));
  // each night a petal dyed her red, 没骨 (rouge.ts): the whole petal and a little past it, into the damp round the
  // white, its edge a little ragged — just past the white (less, the white's rim showed round the red as a grey
  // ring by night; more, it lay over the sky round the flower, a grey halo at dawn, a cut-out's edge); the pale wash
  // after the petals kept inside the flower (laid across all of it, it ringed it the same way); once a flower's nine are all
  // dyed, clear water dropped into its heart while it is wet, the red pushed out from it — the heart paler, the light
  // through it (a deeper dot there, by night each flower was a dark clot)
  // (the solstice's flower the one nearest the middle of the nine — where the push lands, the frame's middle — so its
  // first petals, taking the red a night at a time, are seen; the rest the lowest first, the highest last. The lowest
  // first, the first days went by on a flower at the frame's edge)
  const at9 = nine.map((i) => plum.blooms[i].at), mid9: V2 = [at9.reduce((s, q) => s + q[0], 0) / 9, at9.reduce((s, q) => s + q[1], 0) / 9];
  const off = (i: number) => Math.hypot(plum.blooms[i].at[0] - mid9[0], plum.blooms[i].at[1] - mid9[1]);
  const first = nine.reduce((a, b) => (off(a) <= off(b) ? a : b));
  let k0 = 0;
  const red = [first, ...nine.filter((i) => i !== first)].map((i) => {
    const b = plum.blooms[i], polys = flowerShadow(b.spec), k = k0;
    k0 += polys.length;
    return redFlower(polys, b.at, b.spec.size, 0, 5200 + nine.indexOf(i), { ink: 3.0, k: 1.1, rag: 0.16, fill: 0.62, at: (j) => dyeAt(k + j + 1), heartAfter: 0.15, heart: 0 });
  });
  const rouge = red.flatMap((f) => f.petals), hearts = red.flatMap((f) => (f.heart ? [f.heart] : []));
  // (the dye laid out to the white's edge and kept to it: each petal's dab larger and fuller, then cut to the nine
  // flowers' petals and a hair past them, where the white ran — the dab a fitted ellipse, the petal not, so a dab
  // inside it left a rim of white round the red, opaque against the night, a sticker's edge; a larger one uncut lay
  // over the sky round the flower)
  const shapes = nine.flatMap((i) => flowerShadow(plum.blooms[i].spec).map((poly) => poly.map(([x, y]): V2 => [x + plum.blooms[i].at[0], y + plum.blooms[i].at[1]])));
  const big = rouge.map((d) => ({ ...d, long: r3(d.long * DYE_TO_EDGE), wide: r3(d.wide * DYE_TO_EDGE) }));
  const ran: WashPlan = {
    id: 'ran', t0: Math.min(...rouge.map((d) => d.t)),
    lay: (m, g) => {
      const end = dabs(m, g, big, 0.4), keep = within(g, shapes, 0.3);
      for (let k = 0; k < keep.length; k++) m[4 * k] *= keep[k];
      return end;
    },
  };
  const xin: WashPlan = { id: 'ran-xin', t0: Math.min(...hearts.map((d) => d.t)), lay: (m, g) => dabs(m, g, hearts, 0.6) };
  const rock = rockStrokes();
  const levels: LevelPlan[] = [
    {
      id: 'hua', pigment: '蛤粉', box: boxOf(flowers.flatMap((s) => s.intent.path), 4), cell: 0.08, start: 0, strokes: flowers, washes: [], solute: 0,
      dry: { start: FEN_DRY_HERE, ramp: 1.2 }, endAfter: 1,
    },
    {
      id: 'ran', pigment: '蛤粉', fine: '胭朱', box: boxOf(rouge.flatMap((d): V2[] => [[d.x - d.long, d.y - d.long], [d.x + d.long, d.y + d.long]]), 3), cell: 0.1, start: 0, solute: 0,
      strokes: [], washes: [ran, xin], dry: { start: 0.6, ramp: 1 }, endAfter: 2.5,
    },
    { id: 'shu', box: boxOf(painted.tree.flatMap((s) => s.intent.path), 6), cell: 0.15, start: 0, strokes: painted.tree, washes: [], settle: { wait: 2, ramp: 2, hold: 1 } },
    { id: 'shi', box: { x0: 110, y0: 0, w: SHEET.w - 110, h: 140 }, cell: 0.2, start: 0, strokes: rock, washes: [rockWash()], dry: { start: 3, ramp: 1.5 }, bind: 2, end: 14 },
    { id: 'tian', pigment: '花青', fine: '墨', box: { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h }, cell: 0.4, start: 0, strokes: [], washes: skyWashes(), dry: { start: 5, ramp: 3 }, end: 12 },
  ];
  return {
    id: 'yamei', label: '花枝俏',
    caption: '犹有花枝俏:崖顶的梅,冬至夜,月下。老干如铁从冰崖的石缝里斜出,长枝探向深谷,新枝如箭;枝上积雪;九朵消寒花,各九瓣(外五内四),蛤粉白描;其余是蕾。每一夜染一瓣胭脂:月下是黑的,日出是红的(第一版)',
    sheet: SHEET, dur: 30,
    // (its strokes named y:…, apart from the other frames' — the compiled strokes are kept by name)
    levels: levels.map((l) => ({ ...l, strokes: l.strokes.map((st) => ({ ...st, id: `y:${st.id}` })) })),
  };
}
