// 生 (画笔 B5; plum.md §4, §5.2, §9): 起手式 grown by rule — the manual's 2–5-stroke twigs (《芥子园画传·梅谱》
// p.5: 上發, 下垂, 左橫, 右橫), sampled from a seed. A twig is a main chain from its base to its tip, broken
// into strokes at its 折 (a turn at a node), and children that leave it, each one stroke from its parent to
// its tip; a child may have a child.
//
// The grammar (plum.md §4, §5.2, from the manual and Y02's measurements of p.5):
//   - drawn from the base to the tip (发枝如羽飞): 上發 upward, 下垂 downward; 左橫 grows from a base on the
//     left out to the right, 右橫 from the right to the left (as the manual's figures do);
//   - the main stroke comes in 藏 (a round head); at a 折 it stops 顿 (a node) and the next stroke comes in 藏 a
//     little to the side, turned 15–40°;
//   - a child's head is on its parent (inside its width), 顺 or 露;
//   - every tip ends in 鼠尾 (收 出);
//   - no opposite branching: two children of one parent are at least 22 mm apart (Y02: 34 mm, 22 parent
//     widths), and 12 parent-widths on one side, 14 on opposite sides (枝不可对发; Y02 found the sides
//     alternate only half the time, so they are not forced to);
//   - no crossings at all (p.5 has none; elsewhere the manual's are oblique, 女 not 十), nor a stroke
//     running alongside another within two widths (贯枝);
//   - children leave at 12–62° (Y02's joints on p.5, taken with the directions as drawn: median 36°), at
//     20–85% of their parent, 35–80% of its length;
//   - widths are visible widths, as the woodblock shows them: the main stroke 2.0–3.0 mm at its head, strokes
//     thinning toward the tip, children 60–90% of their parent where they leave it;
//   - each stroke bends a little, toward the light for 上發 and the ground for 下垂.
// Speeds: the main chain 50–85 mm/s (枝), children 80–110 (梢).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { ShotPlan } from './lab-plan';
import type { IntentJson, PlanStroke } from './plan';

export type Way = '上發' | '下垂' | '左橫' | '右橫';

export interface TwigStroke {
  id: string;
  /** the stroke it leaves (a child), or continues (after a 折) */
  parent: string | null;
  kind: '主' | '折' | '子';
  path: [number, number][];
  /** visible width, mm, 17 samples over s */
  width: number[];
  qi: IntentJson['qi'];
  shou: IntentJson['shou'];
  speed: number;
}

export interface Twig {
  way: Way;
  seed: number;
  strokes: TwigStroke[];
}

/** a small fast seeded generator (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type V = [number, number];
const D = Math.PI / 180;
const ang = (v: V) => Math.atan2(v[1], v[0]);

/** a gently bent stroke: from p, heading a (rad), length L, turning by `turn` (rad) along it, n points */
function arc(p: V, a: number, L: number, turn: number, n = 6): V[] {
  const out: V[] = [p];
  let q = p;
  for (let k = 1; k < n; k++) {
    const step = L / (n - 1), h = a + (turn * (k - 0.5)) / (n - 1);
    q = [q[0] + step * Math.cos(h), q[1] + step * Math.sin(h)];
    out.push(q);
  }
  return out;
}

export function polyLen(p: V[]) {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return L;
}

/** the point and heading at fraction s of a polyline's length */
export function along(p: V[], s: number): { at: V; dir: V } {
  const L = polyLen(p) * Math.min(Math.max(s, 0), 1);
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (acc + seg >= L || i === p.length - 1) {
      const f = seg ? Math.min(1, (L - acc) / seg) : 0, d: V = [(p[i][0] - p[i - 1][0]) / (seg || 1), (p[i][1] - p[i - 1][1]) / (seg || 1)];
      return { at: [p[i - 1][0] + f * (p[i][0] - p[i - 1][0]), p[i - 1][1] + f * (p[i][1] - p[i - 1][1])], dir: d };
    }
    acc += seg;
  }
  return { at: p[0], dir: [1, 0] };
}

/** where two segments cross (strictly inside both), as fractions along each, or null */
export function segCross(a: V, b: V, c: V, d: V): [number, number] | null {
  const r: V = [b[0] - a[0], b[1] - a[1]], s: V = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null;
}

/** the least distance from p to a polyline */
function distTo(p: V, q: V[]) {
  let m = Infinity;
  for (let i = 1; i < q.length; i++) {
    const a = q[i - 1], b = q[i], ab: V = [b[0] - a[0], b[1] - a[1]], L2 = ab[0] ** 2 + ab[1] ** 2 || 1;
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2));
    m = Math.min(m, Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1]));
  }
  return m;
}

/** a stroke's visible width over s: a head (藏: a little swollen) then a body thinning toward the tip, with a
 *  slow wobble (the woodblock's are never even) */
function widthProfile(r: () => number, w: number, head: boolean, taper: number): number[] {
  const ph = r() * 6.28, f = 1.5 + r() * 1.5, amp = 0.04 + 0.04 * r();
  return Array.from({ length: 17 }, (_, k) => {
    const s = k / 16;
    const body = 1 - taper * s;
    const swell = head ? 0.22 * Math.exp(-((s / 0.06) ** 2)) : 0;
    return Math.round(w * (body + swell) * (1 + amp * Math.sin(ph + f * 6.28 * s)) * 1000) / 1000;
  });
}

const WAYS: Way[] = ['上發', '下垂', '左橫', '右橫'];

/** One twig of `n` strokes (2–5), grown from a seed; its base at the origin. Retries (the seed's stream
 *  goes on) until the rules hold. */
export function growTwig(way: Way, n: number, seed: number): Twig {
  const r = rng(seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  for (let attempt = 0; attempt < 400; attempt++) {
    // the main stroke's heading, and which way strokes bend: toward the light (上發), the ground (下垂)
    const base = way === '上發' ? 90 : way === '下垂' ? -90 : way === '左橫' ? 0 : 180;
    const lean = way === '上發' || way === '下垂' ? U(-38, 38) : U(-28, 28);
    const a0 = (base + lean) * D;
    const up = way === '上發' ? 1 : way === '下垂' ? -1 : r() < 0.5 ? 0.5 : -0.5;
    // the turn (sign and share) that brings heading a toward `up`
    const toward = (a: number) => Math.sign(Math.cos(a)) * up || (r() < 0.5 ? 1 : -1);
    const strokes: TwigStroke[] = [];
    const L0 = U(45, 85), W0 = U(2.0, 3.0);
    const zhe = n >= 3 && r() < 0.4;
    const main = arc([0, 0], a0, L0, toward(a0) * U(4, 18) * D);
    strokes.push({ id: 'a', parent: null, kind: '主', path: main, width: widthProfile(r, W0, true, U(0.25, 0.4)), qi: '藏', shou: zhe ? '顿' : '出', speed: Math.round(U(50, 75)) });
    if (zhe) {
      // on from the node: back 1 mm, a little to the side, turned 15–40°
      const e = along(main, 1), side = r() < 0.5 ? 1 : -1, turn = side * U(15, 40) * D;
      const a1 = ang(e.dir) + turn, p: V = [e.at[0] - e.dir[0] - e.dir[1] * 0.3 * W0 * side, e.at[1] - e.dir[1] + e.dir[0] * 0.3 * W0 * side];
      const W1 = strokes[0].width[16] * U(0.85, 1.0);
      strokes.push({ id: 'b', parent: 'a', kind: '折', path: arc(p, a1, U(25, 50), toward(a1) * U(3, 12) * D), width: widthProfile(r, W1, true, U(0.3, 0.45)), qi: '藏', shou: '出', speed: Math.round(U(60, 85)) });
    }
    // children: on the main chain (or, the fifth stroke sometimes, on a child); a place is tried a few times
    let ok = true;
    while (strokes.length < n && ok) {
      const chain = strokes.filter((s) => s.kind !== '子');
      const kids = strokes.filter((s) => s.kind === '子');
      let placedOk = false;
      for (let tries = 0; tries < 24 && !placedOk; tries++) {
        const onKid = strokes.length === 4 && kids.length > 0 && r() < 0.5;
        const par = onKid ? kids[Math.floor(r() * kids.length)] : chain[Math.floor(r() * chain.length)];
        const Lp = polyLen(par.path), s = U(0.2, 0.85), at = along(par.path, s);
        const wp = par.width[Math.round(s * 16)];
        const side = r() < 0.5 ? 1 : -1;
        // the rules on siblings: far enough apart, never a pair at one node
        let free = true;
        for (const sib of strokes.filter((q) => q.parent === par.id)) {
          const d = Math.hypot(sib.path[0][0] - at.at[0], sib.path[0][1] - at.at[1]);
          const sibSide = Math.sign((sib.path[1][0] - sib.path[0][0]) * -at.dir[1] + (sib.path[1][1] - sib.path[0][1]) * at.dir[0]);
          if (d < (sibSide === side ? 12 : 14) * wp || d < 22) free = false;
        }
        if (!free) continue;
        const a = ang(at.dir) + side * U(12, 62) * D;
        const L = Math.max(10, Lp * U(0.35, 0.8)), W = wp * U(0.6, 0.9);
        // its head on the parent: from just inside the parent's edge on its side
        const p: V = [at.at[0] - at.dir[1] * side * 0.25 * wp, at.at[1] + at.dir[0] * side * 0.25 * wp];
        strokes.push({
          id: 'cdef'[kids.length], parent: par.id, kind: '子', path: arc(p, a, L, toward(a) * U(0, 14) * D),
          width: widthProfile(r, W, false, U(0.3, 0.5)), qi: r() < 0.5 ? '顺' : '露', shou: '出', speed: Math.round(U(80, 110)),
        });
        placedOk = true;
      }
      if (!placedOk) ok = false;
    }
    if (!ok || strokes.length !== n) continue;
    // no crossings, nothing alongside another (away from where they join)
    const related = (p: TwigStroke, q: TwigStroke) => p.parent === q.id || q.parent === p.id;
    for (let i = 0; i < strokes.length && ok; i++)
      for (let j = i + 1; j < strokes.length && ok; j++) {
        const P = strokes[i].path, Q = strokes[j].path;
        for (let a = 1; a < P.length && ok; a++)
          for (let b = 1; b < Q.length && ok; b++) {
            if (related(strokes[i], strokes[j]) && (a === 1 || b === 1)) continue;
            if (segCross(P[a - 1], P[a], Q[b - 1], Q[b])) ok = false;
          }
        // alongside: the far half of one within two widths of the other (away from where they join)
        if (ok) {
          const join = related(strokes[i], strokes[j]) ? (strokes[i].parent === strokes[j].id ? strokes[i] : strokes[j]).path[0] : null;
          for (const [p, q] of [[strokes[i], strokes[j]], [strokes[j], strokes[i]]])
            for (const v of p.path.slice(Math.floor(p.path.length / 2))) {
              const wq = Math.max(...q.width);
              if (join && Math.hypot(v[0] - join[0], v[1] - join[1]) < 4 + 3 * wq) continue;
              if (distTo(v, q.path) < 2 * wq) ok = false;
            }
        }
      }
    if (!ok) continue;
    // it fits a cell of the grid
    const xs = strokes.flatMap((s) => s.path.map((p) => p[0])), ys = strokes.flatMap((s) => s.path.map((p) => p[1]));
    if (Math.max(...xs) - Math.min(...xs) > 84 || Math.max(...ys) - Math.min(...ys) > 84) continue;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    for (const s of strokes) s.path = s.path.map(([x, y]) => [r3(x), r3(y)]);
    return { way, seed, strokes };
  }
  throw new Error(`growTwig: no ${way} twig of ${n} strokes from seed ${seed}`);
}

/** the lab's twenty: five of each way, 2–5 strokes */
export function labTwigs(): Twig[] {
  return Array.from({ length: 20 }, (_, i) => growTwig(WAYS[i % 4], 2 + ((i * 7 + Math.floor(i / 4)) % 4), 1000 + i));
}

/** the twig moved so its box sits centred in a cell at (cx, cy) */
function placed(t: Twig, cx: number, cy: number): TwigStroke[] {
  const xs = t.strokes.flatMap((s) => s.path.map((p) => p[0])), ys = t.strokes.flatMap((s) => s.path.map((p) => p[1]));
  const dx = cx - (Math.max(...xs) + Math.min(...xs)) / 2, dy = cy - (Math.max(...ys) + Math.min(...ys)) / 2;
  return t.strokes.map((s) => ({ ...s, path: s.path.map(([x, y]) => [Math.round((x + dx) * 1000) / 1000, Math.round((y + dy) * 1000) / 1000] as V) }));
}

/** cells of 88 mm: a shot paints five twigs, three over two */
export const SHENG_CELL = 88;
export function shengCells() {
  return [[0, 1], [1, 1], [2, 1], [0.5, 0], [1.5, 0]].map(([c, r]) => [c * SHENG_CELL + SHENG_CELL / 2, r * SHENG_CELL + SHENG_CELL / 2] as V);
}

/** a twig's strokes as planned (白云, 浓墨 a little dry, visible widths) */
export function twigStrokes(t: Twig, strokes: TwigStroke[] = t.strokes, prefix = `sheng-${t.seed}`): PlanStroke[] {
  return strokes.map((s) => ({
    id: `${prefix}-${s.id}`, part: s.kind === '子' ? '梢' : '枝', brush: 'baiyun', tone: '浓', sat: 0.4, visible: true, hand: prefix,
    intent: { path: s.shou === '出' ? runOn(s.path) : s.path, width: s.width, qi: s.qi, shou: s.shou, speed: s.speed, tempo: 0.5 },
  }));
}

/** a 出's path run on a tenth of its length past where the trace should end: the hand lifts over the last
 *  ~18% and the tip leaves the paper before the end of it (B5, V3; tools/plum/y02.ts does the same) */
export function runOn(path: V[]): V[] {
  const a = path[path.length - 2], b = path[path.length - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = 0.1 * polyLen(path);
  return [...path, [Math.round((b[0] + ((b[0] - a[0]) * e) / d) * 1000) / 1000, Math.round((b[1] + ((b[1] - a[1]) * e) / d) * 1000) / 1000]];
}

export function qishouShot(k: number): ShotPlan {
  const twigs = labTwigs().slice(5 * k, 5 * k + 5), cells = shengCells();
  const strokes = twigs.flatMap((t, i) => twigStrokes(t, placed(t, cells[i][0], cells[i][1])));
  return {
    id: `sheng-${'abcd'[k]}`, label: `生 · ${'一二三四'[k]}`,
    caption: `起手式生成(种子 ${twigs.map((t) => t.seed).join('、')}):${twigs.map((t) => `${t.way}${t.strokes.length}笔`).join(' · ')}`,
    sheet: { x0: -2, y0: -2, w: 3 * SHENG_CELL + 4, h: 2 * SHENG_CELL + 4 },
    view: { cx: 1.5 * SHENG_CELL, cy: SHENG_CELL, field: 3 * SHENG_CELL + 6 },
    strokes,
    names: twigs.map((t, i) => ({ at: [cells[i][0] - SHENG_CELL / 2 + 3, cells[i][1] + SHENG_CELL / 2 - 3] as V, text: `${t.way}${t.strokes.length}笔 #${t.seed}` })),
  };
}
