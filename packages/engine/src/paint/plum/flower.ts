// 圈花 (画笔 B5; plum.md §5.4): a plum flower drawn the manual's way (《芥子园画传·梅谱》畫花式、千葉花式、
// 花鬚蕊蒂式, pp.10–11) from a parametric flower in 3D, seen from any side.
//
// The flower: five obovate petals (a 消寒花 adds an inner ring of four) on a cone that opens with the stage,
// each a little cupped; a heart; stamens (鬚) in a cone about the axis, each tipped with an anther (英); five
// sepals (蒂) behind, turned back. It is seen along the sheet's −z after turning its axis away from the viewer
// by `tilt` (0 正面 facing, 90 侧面 the cup upright, 180 背面), then rolled in the sheet.
//
// What is drawn (plum.md §5.4):
//   - each petal's outline as seen: its projection, less what petals in front of it hide (by depth), less the
//     part near the heart (the ring is left open there); cut into one or two arcs — at the tip when it would
//     turn past ~200°, and wherever a front petal hides it; each arc comes in 露 and goes out 出, heavier on
//     the petal's outer and lower side, light at the turn;
//   - the heart (心): a small open ring, seen from the front;
//   - the stamens radiating from the heart, each ended by an anther dot (英): 7 (华光: the middle one long,
//     without an anther) or ~12 (the manual's 正面全放 have 8–14), hidden behind petals as they are;
//   - the sepals (蒂): 點蒂 — a dab of 焦墨 each, pointed, with a short stalk (丁) seen from the side — or, for
//     a flower that will be powdered and rouged (消寒花), 鉤蒂: each sepal outlined (千葉花式: "攢萼花可着粉染脂,
//     用故蒂雙鉤,不點墨").
// Brushes and inks (plum.md §5.6): 叶筋 throughout (as the lab paints it: 叶筋(细), brush.ts YEJIN_XI, upright); 次 for petals, heart and 鉤蒂, 焦 for stamens, anthers and
// 點蒂.
//
// Units: mm. Sheet frame x right, y up; the flower's strokes come out around its centre (0, 0).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { rng } from './qishou';
import type { IntentJson, Part } from './plan';
import type { MoTone } from '../ink';

type V2 = [number, number];
type V3 = [number, number, number];

export interface FlowerSpec {
  /** outer petals (5), and an inner ring (4 for a 消寒花; 0 for none) */
  petals: number;
  inner?: number;
  /** across the open flower, petal tip to petal tip (mm; the manual's are 11–13) */
  size: number;
  /** 0 a closed bud … 1 full open (the cone's half-angle from 16° to 76°) */
  open: number;
  /** the axis turned from the viewer (deg: 0 正面, 90 侧面, 180 背面), the flower turned about its axis (deg),
   *  and rolled in the sheet (deg) */
  tilt: number;
  spin: number;
  roll?: number;
  /** stamens: 0, 7 (the middle one long and bare), or about 12 */
  stamens: number;
  /** 點 (dabs of 焦) or 鉤 (outlined) sepals; none */
  calyx: '点' | '钩' | null;
  seed: number;
  /** a bud drawn this much bigger or smaller than its size (its place on the tree kept by `size`; default 1) */
  grown?: number;
}

export interface FlowerStroke {
  part: Part;
  tone: MoTone;
  intent: IntentJson;
}

const D = Math.PI / 180;
const addv = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const crossv = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));

/** a petal: where it leaves the receptacle, its directions (along, across, its face's normal), its size */
interface Petal {
  base: V3;
  d: V3;
  e: V3;
  n: V3;
  L: number;
  W: number;
  cup: number;
  /** the outline in 3D (closed, by t ∈ [0, 2π): t = 0 at the base, π at the tip) and how far out each point is
   *  (u / L) */
  rim: V3[];
  u: number[];
}

const RIM = 160;

function makePetal(phi: number, alpha: number, r0: number, L: number, W: number, cup: number, z0: number): Petal {
  const radial: V3 = [Math.cos(phi), Math.sin(phi), 0];
  const e: V3 = [-Math.sin(phi), Math.cos(phi), 0];
  const d: V3 = norm(addv(mul(radial, Math.sin(alpha)), [0, 0, Math.cos(alpha)]));
  const n = norm(crossv(d, e)); // toward the axis' side (the petal's inner face)
  const base: V3 = [r0 * Math.cos(phi), r0 * Math.sin(phi), z0];
  const rim: V3[] = [], u: number[] = [];
  for (let k = 0; k < RIM; k++) {
    const t = (2 * Math.PI * k) / RIM;
    const x = (1 - Math.cos(t)) / 2; // 0 base … 1 tip
    const v = (W / 2) * Math.sin(t) * (0.12 + 0.88 * Math.pow(x, 0.3));
    const uu = L * x;
    // cupped across (the edges toward the inner face), and a little along
    const lift = cup * ((v / (W / 2)) ** 2) * 0.5 * W + 0.08 * cup * L * x * x;
    rim.push(addv(addv(base, addv(mul(d, uu), mul(e, v))), mul(n, lift)));
    u.push(x);
  }
  return { base, d, e, n, L, W, cup, rim, u };
}

/** the flower's frame on the sheet: its axis turned from the viewer by tilt, then rolled */
function viewer(tilt: number, roll: number) {
  const ct = Math.cos(tilt * D), st = Math.sin(tilt * D), cr = Math.cos(roll * D), sr = Math.sin(roll * D);
  // Rx(−tilt): the axis (0, 0, 1) → (0, sin, cos): up on the sheet as it turns away
  return (p: V3): V3 => {
    const y = p[1] * ct + p[2] * st, z = -p[1] * st + p[2] * ct, x = p[0];
    return [x * cr - y * sr, x * sr + y * cr, z];
  };
}

/** is 2D point q inside polygon P */
function inside(q: V2, P: V2[]) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (P[i][1] > q[1] !== P[j][1] > q[1] && q[0] < ((P[j][0] - P[i][0]) * (q[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
}

/** a polyline resampled every `step` mm */
function every(p: V2[], step: number): V2[] {
  const out: V2[] = [p[0]];
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    acc += seg;
    if (acc >= step || i === p.length - 1) {
      out.push(p[i]);
      acc = 0;
    }
  }
  return out;
}
const lenOf = (p: V2[]) => p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The strokes of one flower, in order (petals, heart, stamens, anthers, sepals), around (0, 0). */
/** the flower's petals in 3D (outer ring, then inner), the view, and the seed's stream for what follows */
function build(f: FlowerSpec) {
  const r = rng(f.seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const see = viewer(f.tilt, f.roll ?? 0);
  const R = f.size / 2;
  const alpha = (16 + 60 * f.open) * D;
  // nearly round petals, overlapping their neighbours a little (畫花式)
  const L = R * 0.86, W = L * 1.25, r0 = R * 0.12;
  const petals: Petal[] = [];
  for (let i = 0; i < f.petals; i++)
    petals.push(makePetal(f.spin * D + (2 * Math.PI * i) / f.petals + U(-6, 6) * D, alpha + U(-5, 5) * D, r0, L * U(0.94, 1.04), W * U(0.94, 1.06), 0.18 + 0.25 * (1 - f.open), 0));
  if (f.inner)
    for (let i = 0; i < f.inner; i++)
      petals.push(makePetal(f.spin * D + (2 * Math.PI * (i + 0.5)) / f.inner + U(-8, 8) * D, alpha * 0.5, r0 * 0.6, L * 0.68, W * 0.72, 0.3, 0.45));
  return { U, see, petals, r0, L };
}

export function flowerStrokes(f: FlowerSpec): FlowerStroke[] {
  if (f.open < 0.15) return budStrokes(f);
  const { U, see, petals, r0, L } = build(f);
  // each petal seen: its outline on the sheet, with depth (toward the viewer +)
  const seen = petals.map((p) => p.rim.map(see));
  const poly = seen.map((s) => s.map((q) => [q[0], q[1]] as V2));
  const planes = petals.map((p) => ({ o: see(p.base), n: see(p.n) }));
  // a petal's depth where it covers q: on its plane (a little cupped: the plane is close enough to order them)
  const depthAt = (j: number, q: V2) => {
    const { o, n } = planes[j];
    if (Math.abs(n[2]) < 1e-3) return Math.max(...seen[j].map((p) => p[2]));
    return o[2] - (n[0] * (q[0] - o[0]) + n[1] * (q[1] - o[1])) / n[2];
  };
  // the receptacle (the cup the petals and sepals grow from): a disc about the axis hides what is behind it
  const axis = see([0, 0, 1]), rr = r0 + 0.3 * L;
  const disc: V2[] = Array.from({ length: 24 }, (_, k) => {
    const q = see([rr * Math.cos((k / 24) * 2 * Math.PI), rr * Math.sin((k / 24) * 2 * Math.PI), 0]);
    return [q[0], q[1]];
  });
  const hiddenBy = (q: V2, z: number, skip: number) => {
    for (let j = 0; j < petals.length; j++) if (j !== skip && inside(q, poly[j]) && depthAt(j, q) > z + 0.05) return true;
    if (Math.abs(axis[2]) > 1e-3 && inside(q, disc) && -(axis[0] * q[0] + axis[1] * q[1]) / axis[2] > z + 0.05) return true;
    return false;
  };
  const centre = see([0, 0, 0]);
  const out: FlowerStroke[] = [];
  // the petals, front ones first (the painter draws the near petals whole, then the ones behind up to them)
  const order = petals.map((_, i) => i).sort((a, b) => Math.max(...seen[b].map((p) => p[2])) - Math.max(...seen[a].map((p) => p[2])));
  const wMin = 0.22, wMax = 0.5;
  for (const i of order) {
    const s = seen[i], P = petals[i];
    const cx = s.reduce((a, q) => a + q[0], 0) / s.length, cy = s.reduce((a, q) => a + q[1], 0) / s.length;
    // visible and away from the heart (the ring stays open there)
    const vis = s.map((q, k) => P.u[k] > (i >= f.petals ? 0.3 : 0.24) && !hiddenBy([q[0], q[1]], q[2], i));
    // the runs, cut at the tip when one would turn too far: the run is read from just after a hidden point
    let start = vis.findIndex((v) => !v);
    if (start < 0) start = 0;
    const runs: number[][] = [];
    let cur: number[] = [];
    for (let k = 1; k <= RIM; k++) {
      const idx = (start + k) % RIM;
      if (vis[idx]) cur.push(idx);
      else if (cur.length) {
        runs.push(cur);
        cur = [];
      }
    }
    if (cur.length) runs.push(cur);
    for (const run of runs) {
      // past ~200° of turning the run is cut at the tip (t = π, index RIM/2)
      const pieces: number[][] = [];
      const turn = (run.length / RIM) * 360;
      const tipAt = run.indexOf(RIM / 2);
      if (turn > 250 && tipAt > 4 && tipAt < run.length - 4) pieces.push(run.slice(0, tipAt + 2), run.slice(tipAt - 1));
      else pieces.push(run);
      for (const piece of pieces) {
        const pts = piece.map((k) => [s[k][0], s[k][1]] as V2);
        if (lenOf(pts) < 0.8) continue;
        // heavier outside and below: how far out on the petal, and how much the edge faces down
        const heavy = piece.map((k) => {
          const q = s[k], ny = q[1] - cy, nx = q[0] - cx, h = Math.hypot(nx, ny) || 1;
          return Math.min(1, 0.55 * Math.pow(P.u[k], 1.5) + 0.45 * Math.max(0, -ny / h));
        });
        const path = every(pts, 0.6);
        const ws = Array.from({ length: 9 }, (_, j) => {
          const k = Math.round((j / 8) * (heavy.length - 1));
          return r3(wMin + (wMax - wMin) * heavy[k]);
        });
        // drawn outward from the heart's side where it can be: the end nearer the centre first
        const d0 = Math.hypot(path[0][0] - centre[0], path[0][1] - centre[1]), d1 = Math.hypot(path[path.length - 1][0] - centre[0], path[path.length - 1][1] - centre[1]);
        const fwd = d0 <= d1;
        const p2 = (fwd ? path : [...path].reverse()).map(([x, y]) => [r3(x), r3(y)] as V2);
        out.push({ part: '瓣', tone: '次', intent: { path: p2, width: fwd ? ws : [...ws].reverse(), qi: '露', shou: '出', speed: 40, tempo: 0.5 } });
      }
    }
  }
  // the heart: an open ring, where it can be seen
  const heartR = 0.55 * (f.size / 12);
  const ring: V2[] = [];
  for (let k = 0; k <= 22; k++) {
    const a = (f.spin + 40) * D + (k / 22) * 1.75 * Math.PI;
    const q = see([heartR * Math.cos(a), heartR * Math.sin(a), 0.15]);
    if (!hiddenBy([q[0], q[1]], q[2], -1)) ring.push([r3(q[0]), r3(q[1])]);
  }
  if (lenOf(ring) > 1.2 && f.open > 0.4) out.push({ part: '心', tone: '次', intent: { path: ring, width: 0.3, qi: '露', shou: '提', speed: 25, tempo: 0.5 } });
  // the stamens: a cone about the axis (the 华光 seven: one long in the middle without an anther)
  const ns = f.open > 0.3 ? f.stamens : 0;
  const heads: { at: V2; z: number }[] = [];
  for (let i = 0; i < ns; i++) {
    const mid = ns === 7 && i === 0;
    const az = mid ? U(0, 360) * D : f.spin * D + (2 * Math.PI * i) / (ns - (ns === 7 ? 1 : 0)) + U(-12, 12) * D;
    // (inside the petals' cone, shorter while it opens)
    const beta = mid ? U(8, 14) * D : Math.min(U(26, 50) + 10 * f.open, 0.8 * (16 + 60 * f.open)) * D;
    const len = (mid ? U(4.2, 4.8) : U(3.0, 4.4)) * (f.size / 12) * (0.55 + 0.45 * f.open);
    const dir: V3 = [Math.sin(beta) * Math.cos(az), Math.sin(beta) * Math.sin(az), Math.cos(beta)];
    const from: V3 = [0.25 * Math.cos(az), 0.25 * Math.sin(az), 0.3];
    // sampled along and kept while seen
    const pts: V2[] = [];
    let z = 0;
    for (let k = 0; k <= 8; k++) {
      const q = see(addv(from, mul(dir, (len * k) / 8)));
      if (hiddenBy([q[0], q[1]], q[2], -1)) {
        if (pts.length) break;
        continue;
      }
      pts.push([r3(q[0]), r3(q[1])]);
      z = q[2];
    }
    if (pts.length >= 2 && lenOf(pts) > 0.6)
      out.push({ part: '鬚', tone: '焦', intent: { path: pts, width: [0.3, 0.27, 0.22], qi: '露', shou: '出', speed: 35, tempo: 0.5 } });
    // the anther, if its tip is seen
    const tip = see(addv(from, mul(dir, len)));
    if (!mid && !hiddenBy([tip[0], tip[1]], tip[2], -1)) heads.push({ at: [tip[0], tip[1]], z });
  }
  for (const h of heads) {
    const a = U(0, 2 * Math.PI), l = U(0.25, 0.45);
    const p: V2[] = [[r3(h.at[0] - 0.5 * l * Math.cos(a)), r3(h.at[1] - 0.5 * l * Math.sin(a))], [r3(h.at[0] + 0.5 * l * Math.cos(a)), r3(h.at[1] + 0.5 * l * Math.sin(a))]];
    out.push({ part: '英', tone: '焦', intent: { path: p, width: U(0.42, 0.55), qi: '顺', shou: '提', speed: 60, tempo: 0.3 } });
  }
  // the sepals, behind the petals, turned back; and the stalk
  if (f.calyx) {
    const sl = (f.calyx === '钩' ? 0.2 : 0.15) * f.size, sw = (f.calyx === '钩' ? 0.12 : 0.1) * f.size;
    const sepals = Array.from({ length: 5 }, (_, i) => {
      const phi = f.spin * D + (2 * Math.PI * (i + 0.5)) / 5 + U(-6, 6) * D;
      const a = (100 + 35 * f.open) * D;
      const d: V3 = [Math.sin(a) * Math.cos(phi), Math.sin(a) * Math.sin(phi), Math.cos(a)];
      const e: V3 = [-Math.sin(phi), Math.cos(phi), 0];
      const base: V3 = [0.3 * Math.cos(phi), 0.3 * Math.sin(phi), -0.35];
      // a pointed ovate: widest a third of the way out
      const rim: V3[] = [];
      for (let k = 0; k <= 24; k++) {
        const t = (2 * Math.PI * k) / 24, x = (1 - Math.cos(t)) / 2, v = (sw / 2) * Math.sin(t) * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 0.8);
        rim.push(addv(base, addv(mul(d, sl * x), mul(e, v))));
      }
      return { base, d, rim };
    });
    for (const sp of sepals) {
      const tip3 = addv(sp.base, mul(sp.d, sl)), b = see(sp.base), t = see(tip3), m = see(addv(sp.base, mul(sp.d, 0.5 * sl)));
      // seen if its middle and its outer part are not behind a petal
      const m3 = see(addv(sp.base, mul(sp.d, 0.8 * sl)));
      if (hiddenBy([m[0], m[1]], m[2], -1) || hiddenBy([m3[0], m3[1]], m3[2], -1)) continue;
      if (Math.hypot(t[0] - b[0], t[1] - b[1]) < 0.35 * sl && f.tilt < 150) continue; // end-on, behind the cup
      if (f.calyx === '点')
        out.push({ part: '蒂', tone: '焦', intent: { path: [[r3(b[0]), r3(b[1])], [r3(m[0]), r3(m[1])], [r3(t[0]), r3(t[1])]], width: [0.8 * (f.size / 12), 0.75 * (f.size / 12), 0.3], qi: '顺', shou: '出', speed: 25, tempo: 0.5 } });
      else {
        const loop = sp.rim.map(see).map((q) => [r3(q[0]), r3(q[1])] as V2);
        out.push({ part: '蒂', tone: '次', intent: { path: every(loop, 0.4), width: 0.28, qi: '露', shou: '提', speed: 25, tempo: 0.5 } });
      }
    }
    // the stalk (丁), seen from the side
    const s0 = see([0, 0, -0.5]), s1 = see([0, 0, -0.5 - 0.11 * f.size]);
    if (Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) > 0.45 && !hiddenBy([s1[0], s1[1]], s1[2], -1))
      out.push({ part: '蒂', tone: f.calyx === '点' ? '焦' : '次', intent: { path: [[r3(s0[0]), r3(s0[1])], [r3(s1[0]), r3(s1[1])]], width: f.calyx === '点' ? 0.6 : 0.4, qi: '顺', shou: '提', speed: 20, tempo: 0.5 } });
  }
  return out;
}

/** a flower's strokes moved to (x, y) on the sheet */
export function placeFlower(strokes: FlowerStroke[], x: number, y: number): FlowerStroke[] {
  return strokes.map((s) => ({ ...s, intent: { ...s.intent, path: s.intent.path.map(([a, b]) => [r3(a + x), r3(b + y)] as V2) } }));
}

/** the outline of a flower's petals as seen (for a twig to leave room for it, 留花): its petals' projected
 *  polygons around (0, 0) */
export function flowerShadow(f: FlowerSpec): V2[][] {
  if (f.open < 0.15) {
    const R = 0.36 * f.size * (f.grown ?? 1), roll = (f.roll ?? 0) * D;
    return [Array.from({ length: 32 }, (_, k) => {
      const [x, y] = budAt(R, (k / 32) * 360);
      return [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)] as V2;
    })];
  }
  const { see, petals } = build(f);
  return petals.map((p) => p.rim.map(see).map((q) => [q[0], q[1]] as V2));
}

/** a bud's outline at angle a (degrees, 90 its tip): round, drawn to a point at the top — a plum bud, not a ball */
function budAt(R: number, a: number): V2 {
  const c = Math.cos(a * D), sn = Math.sin(a * D), up = Math.max(sn, 0);
  return [R * c * (1 - 0.35 * up ** 1.5), R * sn + 0.42 * R * up ** 4];
}

/** 含蕊 (a closed bud, plum.md §5.4): "a small circle, or two or three arcs" — round, drawn to a point at its top, two
 *  or three strokes and never closed: an arc down its shadow side from the point, a shorter one up the other from
 *  its foot, and (on most) a petal's edge across it toward the point; the sepals a dot or two of 焦 at its foot, to
 *  one side, unlike — on some only a speck shows — and on some a short stalk. Seen from the side, its stalk down
 *  (rolled by f.roll). (A closed ring with two even dots under it read as a cotton ball, a lamb; the sepals hung
 *  below the ball with a long stalk: a bell, its clapper) */
function budStrokes(f: FlowerSpec): FlowerStroke[] {
  const r = rng(f.seed), U = (a: number, b: number) => a + (b - a) * r();
  const R = 0.36 * f.size * (f.grown ?? 1), roll = (f.roll ?? 0) * D;
  const at = (x: number, y: number): V2 => [r3(x * Math.cos(roll) - y * Math.sin(roll)), r3(x * Math.sin(roll) + y * Math.cos(roll))];
  const outline = (a0: number, a1: number, n = 12) =>
    Array.from({ length: n }, (_, k) => {
      const [x, y] = budAt(R, a0 + ((a1 - a0) * k) / (n - 1));
      return at(x, y);
    });
  const out: FlowerStroke[] = [];
  // the shadow side (left or right): from the point down round it, heavier toward its foot; the other side a short
  // arc up from the foot, stopping short of the point (the white goes on round to it)
  const s = r() < 0.5 ? 1 : -1, k = Math.min(1.2, Math.max(0.8, R / 3.4));
  const a0 = 90 + s * U(4, 14), a1 = 90 + s * U(150, 205);
  out.push({ part: '蕾', tone: '次', intent: { path: outline(a0, a1), width: [0.22, 0.36, 0.48, 0.44, 0.24].map((w) => r3(w * k)), qi: '露', shou: '出', speed: 30, tempo: 0.5 } });
  if (r() < 0.8) {
    const b0 = -90 - s * U(10, 30), b1 = 90 - s * U(45, 70);
    out.push({ part: '蕾', tone: '次', intent: { path: outline(b0, b0 + (b1 - b0) * U(0.45, 0.8), 8), width: [0.2, 0.32, 0.22], qi: '露', shou: '出', speed: 34, tempo: 0.5 } });
  }
  // a petal's edge across it, up toward the point
  if (r() < 0.75) {
    const ex = s * U(0, 0.25) * R;
    const edge = Array.from({ length: 8 }, (_, j): V2 => {
      const u = j / 7;
      return at(ex + s * (0.5 - u) * 0.8 * R, -0.25 * R + 0.5 * R * Math.sin(Math.PI * u * 0.8) + 0.45 * R * u);
    });
    out.push({ part: '蕾', tone: '次', intent: { path: edge, width: [0.2, 0.28, 0.14], qi: '露', shou: '出', speed: 30, tempo: 0.5 } });
  }
  // the sepals: a dot of 焦 at its foot, off to one side, pointed up its side; most with a second, smaller, the other
  // side and lower; some only a speck
  const speck = r() < 0.2, main = -90 + s * U(18, 42), big = speck ? U(0.35, 0.5) : U(0.75, 1.05);
  const dot = (a: number, size: number, turn: number) => {
    const [ax, ay] = budAt(0.92 * R, a - turn * 16), [mx, my] = budAt(R, a), [bx, by] = budAt(0.9 * R, a + turn * 20);
    out.push({ part: '蒂', tone: '焦', intent: { path: [at(ax, ay), at(mx, my), at(bx, by)], width: [r3(0.75 * size), r3(0.95 * size), r3(0.3 * size)], qi: '顺', shou: '出', speed: 25, tempo: 0.5 } });
  };
  dot(main, big, s);
  if (!speck && r() < 0.7) dot(-90 - s * U(5, 30), U(0.4, 0.65), -s);
  if (!speck && r() < 0.55) out.push({ part: '蒂', tone: '焦', intent: { path: [at(0, -R), at(U(-0.15, 0.15) * R, -R - U(0.6, 1.1))], width: r3(U(0.35, 0.5)), qi: '顺', shou: '提', speed: 20, tempo: 0.5 } });
  return out;
}

/** a bud's white (the 蛤粉 style, frame/oldplum.ts): two dabs, not one round stamp — its body, low and round, and a
 *  pointed one up along its axis to the tip, a little to one side; around (0, 0), its tip toward its roll */
export function budWhite(f: FlowerSpec): { path: V2[]; width: number[]; tip: boolean }[] {
  const r = rng(f.seed + 11), U = (a: number, b: number) => a + (b - a) * r();
  const R = 0.36 * f.size * (f.grown ?? 1), roll = (f.roll ?? 0) * D;
  const at = (x: number, y: number): V2 => [r3(x * Math.cos(roll) - y * Math.sin(roll)), r3(x * Math.sin(roll) + y * Math.cos(roll))];
  const s = r() < 0.5 ? 1 : -1;
  return [
    // the body: across it, low, the tuft laid along its height
    { path: [at(-0.32 * R, -0.28 * R), at(0, -0.2 * R), at(0.32 * R, -0.28 * R)], width: [r3(1.2 * R), r3(1.35 * R), r3(1.15 * R)], tip: false },
    // up to the point
    { path: [at(s * 0.12 * R, -0.3 * R), at(s * U(0.02, 0.1) * R, 0.4 * R), at(0, 1.25 * R)], width: [r3(1.05 * R), r3(0.9 * R), r3(0.22 * R)], tip: true },
  ];
}
