// 断桥: the broken stone bridge (定妆 断桥孤梅; films/busuanzi-yongmei/docs/paint/frames.md) — a single arch seen a little from the side,
// its crown fallen, far off in the mist, so written in a few strokes (写意), not drawn: the arch a wet stroke of the
// brush's side a half, its tip along the opening and its belly soft over the face, lifted off at the break (笔断意连);
// the deck a quick dry stroke; the face a grey wash, deeper and paler by turns and run down into the water; the
// arch's opening left paper; its reflection a few broken flat strokes. (Drawn as 界画 — the ring's edges and its
// joints in thin lines, the courses ruled across the face, grass dotted on the piers — it was the film's most
// cartoon-like thing.) The break is an old one, not a cut: the crown fell, then the fill over each haunch after it,
// so the deck stops well back from the gap and the masonry under it is broken back in steps, ragged, down to the
// ring, whose last stones stand out further into the gap (breakProfile), the two halves unlike (the left fell
// further); the broken faces a darker grey than the face (the wash `duan`, duanqiao.ts), the left half's seen with
// its thickness (THICK); the fallen crown in a heap in the water under the gap.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { MoTone } from '@runzhi/engine/paint/ink';
import type { IntentJson, PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { V2 } from '@runzhi/engine/paint/frame/swath';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const D = Math.PI / 180;

export interface BridgeSpec {
  /** the arch's centre at the water, its inner radius and the ring's depth (mm) */
  c: V2;
  r: number;
  ring: number;
  /** the deck's height over the crown, and where it meets the banks (x, y) each side */
  deck: number;
  left: V2;
  right: V2;
  /** the gap: from and to (x) at the ring; and where the deck broke off, each side (x: further back, the fill over the
   *  haunches fell after the crown) */
  gap: [number, number];
  fall: [number, number];
}

export const BRIDGE: BridgeSpec = { c: [256, 44], r: 19, ring: 3.2, deck: 2.8, left: [216, 55], right: [298, 53.5], gap: [244.2, 259.6], fall: [237.6, 263.8] };

/** how many courses the fill over each haunch broke back in (the left half fell further: more of them) */
export const BREAK_STEPS: [number, number] = [4, 3];
/** where the fill's steps end in a broken end's outline (breakProfile): the ring's back; after it the ring's own end */
export const ringBack = (P: V2[]) => P.length - 4;

/** a half's broken end (dir −1 the left half, its break facing right; +1 the right half): its outline from the deck's
 *  top down to the arch's inner edge, top → bottom — the fill over the haunch broken back from the gap course by
 *  course, unevenly (犬牙: a stone left standing proud on its bed here, a course broken short there, the beds off the
 *  level), down to the ring's back; then the ring's own broken end, its last stone out into the gap — the right
 *  half's dropped a little at its joint, about to go. The halves differ (a gap cut clean and even read as a hole in
 *  the picture): the left broke back further and lower, the right still reaches past the crown */
export function breakProfile(b: BridgeSpec, dir: number, seed = 41): V2[] {
  const r = rng(seed + (dir > 0 ? 7 : 0));
  const U = (a: number, c: number) => a + (c - a) * r();
  const ro = b.r + b.ring, toGap = -dir;
  const xTop = dir < 0 ? b.fall[0] : b.fall[1], xRing = dir < 0 ? b.gap[0] : b.gap[1];
  const ringAt = (rad: number, x: number) => b.c[1] + Math.sqrt(Math.max(0, rad * rad - (x - b.c[0]) ** 2));
  const yTop = deckY(b, xTop) + 0.25, yRing = ringAt(ro, xRing);
  const pts: V2[] = [[xTop, yTop]];
  const n = BREAK_STEPS[dir < 0 ? 0 : 1];
  const wy = Array.from({ length: n }, (_, i) => U(0.6, 1.5) * (i === 0 ? 1.3 : 1)), wx = Array.from({ length: n }, () => U(0.5, 1.4));
  const sy = wy.reduce((s, v) => s + v, 0), sx = wx.reduce((s, v) => s + v, 0);
  let x = xTop, y = yTop;
  for (let i = 0; i < n; i++) {
    const dy = ((yTop - yRing) * wy[i]) / sy, dx = (Math.abs(xRing - xTop) * wx[i]) / sx;
    y -= dy;
    // (the stone's end a little off the plumb, the course's bed a little off the level)
    pts.push([x + toGap * U(-0.2, 0.3), y + U(0, 0.25)]);
    // a stone left standing proud on its bed: up its side, across its broken top (askew), down its far side
    if (i < n - 1 && r() < 0.65) {
      const a = x + toGap * dx * U(0.3, 0.5), w = dx * U(0.25, 0.4), h = Math.min(U(0.8, 1.5), yTop - y - 0.3);
      pts.push([a, y + U(-0.1, 0.1)], [a + toGap * U(0, 0.15), y + h], [a + toGap * w, y + h * U(0.6, 1.1)], [a + toGap * (w + U(0, 0.15)), y + U(-0.05, 0.1)]);
    }
    x += toGap * dx;
    pts.push([x + toGap * U(-0.1, 0.15), y + U(-0.2, 0.1)]);
  }
  // the ring's end: its last stone out into the gap, its broken face uneven, down to the arch's inner edge
  const out = dir > 0 ? U(1.4, 2.0) : U(0.4, 0.8), sag = dir > 0 ? U(0.5, 0.8) : 0;
  const xOut = xRing + toGap * out, yIn = ringAt(b.r, xRing + toGap * 0.4);
  pts.push([xOut, yRing - U(0.5, 0.9) - sag], [xOut - toGap * U(0.1, 0.4), yRing - U(1.8, 2.4) - 1.6 * sag], [xRing + toGap * U(0.2, 0.6), yIn - 0.8 * sag]);
  return pts.map(([px, py]): V2 => [r3(px), r3(py)]);
}

/** the deck's top at x: a hump over the arch, easing to the banks */
export function deckY(b: BridgeSpec, x: number) {
  const crown = b.c[1] + b.r + b.ring + b.deck;
  const half = x < b.c[0] ? b.c[0] - b.left[0] : b.right[0] - b.c[0];
  const end = x < b.c[0] ? b.left[1] : b.right[1];
  const u = Math.min(1, Math.abs(x - b.c[0]) / half);
  return crown + (end - crown) * u * u;
}

interface Out {
  strokes: PlanStroke[];
  /** the face (spandrels) as polygons, for its wash; the vault's opening; the broken ends' outlines (breakProfile:
   *  the left half's, the right's) */
  face: V2[][];
  vault: V2[];
  breaks: V2[][];
  /** the left half's broken face as it is seen (THICK), a polygon */
  thick: V2[];
}

/** how the bridge's thickness goes back (mm on the sheet): seen a little from the left and above, a broken face that
 *  looks right (the left half's) shows, between its front outline and that outline moved by this */
const THICK: V2 = [1.5, 0.9];
/** the arch's paler load: between 次 and 淡 (MO), for the far stone in the mist */
const ARCH_PALE = { inkC: 0.16, inkF: 0.04 };
/** where the arch springs from the water: the brush held there, its ink pooled (a breath deeper than ARCH_PALE) */
const ARCH_FOOT = { inkC: 0.18, inkF: 0.045 };

export function paintBridge(b: BridgeSpec = BRIDGE, seed = 37): Out {
  const r = rng(seed);
  const U = (a: number, c: number) => a + (c - a) * r();
  const strokes: PlanStroke[] = [];
  let n = 0;
  const S = (part: PlanStroke['part'], brush: string, tone: MoTone, path: V2[], width: number | number[], speed: number, hand: string, sat: number, extra: Partial<IntentJson> = {}, more: Partial<PlanStroke> = {}) =>
    strokes.push({
      id: `qiao${n++}`, part, brush, tone, hand, visible: true, sat, gap: 0.12,
      intent: { path: path.map(([x, y]): V2 => [r3(x), r3(y)]), width, qi: '顺', shou: '出', speed, tempo: 0.6, ...extra },
      ...more,
    });
  const arc = (rad: number, a0: number, a1: number, k: number): V2[] =>
    Array.from({ length: k }, (_, i) => {
      const a = (a0 + ((a1 - a0) * i) / (k - 1)) * D;
      return [b.c[0] + rad * Math.cos(a), b.c[1] + rad * Math.sin(a)];
    });
  // the gap's angles on the ring
  const ga = (x: number, rad: number) => Math.acos(Math.max(-1, Math.min(1, (x - b.c[0]) / rad))) / D;
  const [gl, gr] = b.gap, ro = b.r + b.ring;
  const sides: { dir: number; x: number }[] = [{ dir: -1, x: gl }, { dir: 1, x: gr }];
  const prof = sides.map(({ dir }) => breakProfile(b, dir));

  // 写意: the arch a half at a time in wet strokes of the brush's side — its tip along the opening (the arch's light
  // opening crisp), its belly out over the face (soft, run into the face's wash), off the true circle a little and
  // only outward, never into the opening. The halves unlike: the left one long stroke from its foot round to the
  // break, the brush running dry as it goes (飞白 near the top); the right in two, broken off midway and taken up
  // again a little out of line without dipping, its upper part thinner. Each lifted off at the break, its tail toward
  // the other's: the brush broken, the arch's intent carried over the gap (笔断意连). At each foot the brush pressed
  // and held, wetter: the ink pools there and runs down into the water. (Two even strokes a half close on the circle
  // read as two brackets and a bar.) Its own random stream: the deck's and the rest's strokes as they were
  const ra = rng(seed + 211);
  const V = (a: number, c: number) => a + (c - a) * ra();
  for (let i = 0; i < 8; i++) r();
  for (const [k, { dir, x }] of sides.entries()) {
    const a0 = dir < 0 ? 181 : -1, aEnd = ga(x, ro) - dir * V(1, 3), rm = b.r + 0.58 * b.ring;
    // (`out(t)` mm out from the circle along the stroke: the left half's belly, the right's spring)
    const along = (a1: number, a2: number, n: number, out: (t: number) => number) =>
      arc(rm, a1, a2, n).map(([px, py], i): V2 => {
        const o = out(i / (n - 1)), ux = px - b.c[0], uy = py - b.c[1], l = Math.hypot(ux, uy);
        return [px + (o * ux) / l + 0.12 * Math.sin(i * 1.7 + k), py + (o * uy) / l + 0.1 * Math.cos(i * 2.1 + k)];
      });
    // (going up the left half the opening is to the right of the way: the tip there is feng < 0; the right half's, > 0)
    const feng = dir < 0 ? -1.15 : 1.15;
    if (dir < 0)
      S('皴', 'baiyun', '次', along(a0 - 1, aEnd, 9, (t) => 0.7 * Math.sin(Math.PI * t) + 0.25 * (1 - t)), [3.9, 3.6, 3.3, 3.0, 2.6, 2.1, 1.4], V(170, 200), 'qiao-a', 0.36, { feng, qi: '顺', shou: '出', tempo: 0.45 }, { gap: 0.2, ink: ARCH_PALE });
    else {
      const aCut = a0 + (aEnd - a0) * V(0.4, 0.46);
      S('皴', 'baiyun', '次', along(a0 + 1, aCut - 4, 5, (t) => 0.6 * (1 - t) + 0.2), [4.0, 3.8, 3.3, 2.6], V(140, 160), 'qiao-a', 0.32, { feng, qi: '顺', shou: '提', tempo: 0.5 }, { gap: 0.2, ink: ARCH_PALE });
      S('皴', 'baiyun', '次', along(aCut + 3, aEnd, 6, (t) => 0.45 + 0.25 * t), [2.0, 2.6, 2.4, 1.9, 1.2], V(190, 220), 'qiao-a', 0.26, { feng, qi: '露', shou: '出', tempo: 0.45 }, { gap: 0.35, dip: false, ink: ARCH_PALE });
    }
    // the foot: pressed and held, wet, from a little up the ring down past the water line
    const af = a0 - dir * 12, fx = b.c[0] + (rm + 0.4) * Math.cos(af * D), fy = b.c[1] + (rm + 0.4) * Math.sin(af * D), ex = b.c[0] + dir * (rm + 0.9);
    S('皴', 'baiyun', '次', [[fx, fy], [ex - dir * 0.2, b.c[1] + 0.6], [ex + dir * 0.3, b.c[1] - 1.4]], dir < 0 ? [3.6, 4.6, 3.4] : [3.2, 4.2, 3.6], V(50, 70), 'qiao-a', 0.42, { feng: -feng, qi: '藏', shou: '提', tempo: 0.6 }, { gap: 0.25, ink: ARCH_FOOT });
  }
  // the deck: one quick dry stroke of 次 a half, from the bank to where it broke off — its hairs parting into 飞白
  // along the way; its tip along the top
  for (const { dir } of sides) {
    const xb = dir < 0 ? b.left[0] + U(1, 3) : b.right[0] - U(1, 3), xf = dir < 0 ? b.fall[0] - U(0, 0.4) : b.fall[1] + U(0, 0.4);
    const path = Array.from({ length: 8 }, (_, i): V2 => {
      const x2 = xb + ((xf - xb) * i) / 7;
      return [x2, deckY(b, x2) - 0.45 + 0.08 * Math.sin(i * 2.3 + dir)];
    });
    S('皴', 'baiyun', '次', path, [0.9, 1.3, 1.2, 1.0, 0.7], U(200, 240), 'qiao-c', 0.26, { feng: dir < 0 ? 0.9 : -0.9, qi: '顺', shou: '出', tempo: 0.4 });
  }
  // the abutments: a dry stroke of 淡 down into each bank, fading
  for (const [p, dir] of [[b.left, -1], [b.right, 1]] as [V2, number][])
    S('皴', 'baiyun', '淡', [[p[0] + dir * 1, p[1] - 0.5], [p[0] + dir * 2.5, p[1] - 5], [p[0] + dir * 4, b.c[1] + 1]], [2.6, 3.2, 2.2], U(120, 160), 'qiao-d', 0.26, { feng: -dir * 1.1 });
  // the broken ends (breakProfile): each a short dry stroke of 浓 down its steps, the brush's side catching on them —
  // ragged, not outlined; the broken face's grey is the wash's (duan, duanqiao.ts)
  sides.forEach(({ dir }, k) => {
    const P = prof[k], kb = ringBack(P);
    S('皴', 'baiyun', '次', P.slice(0, kb + 1), [0.9, 1.2, 1.0, 0.7], 90, 'qiao-b', 0.22, { feng: dir < 0 ? 0.8 : -0.8, qi: '藏', shou: '出', tempo: 0.5 });
  });
  // the fallen crown in the water under the gap: a few dabs of 淡 on their sides, a dark dab of 浓 at the heap's foot
  for (const [cx, cy, l, h] of [[246.4, 44, 5.0, 2.6], [251.6, 44.2, 3.6, 1.8], [256.2, 43.9, 2.6, 1.2]] as [number, number, number, number][])
    S('苔', 'baiyun', '次', [[cx - l / 2, cy + h / 2], [cx, cy + h / 2 + U(-0.15, 0.15)], [cx + l / 2, cy + h / 2 - 0.2]], [0.9 * h, h, 0.7 * h], 40, 'qiao-e', 0.32, { feng: 0.8, shou: '提' });
  S('皴', 'baiyun', '浓', [[242.6, 44.2], [247.5, 43.9], [252.5, 44.1]], [0.7, 1.0, 0.5], 140, 'qiao-c', 0.26, { feng: 0.7, qi: '露', shou: '出' });
  // the arch in the water: four broken flat strokes of 淡 under the feet, the brush's side laid along, as the water's
  // own (paintWater) — each its own length, height and weight, none under another, none paired across the opening.
  // (A stroke under each half at each depth, with the wash's strips, read as rows of grey bars.) Each: middle (x, y
  // mm down from the water line), length, width
  for (const [xa, dy, l, w] of [[238.6, 2.6, 6.5, 1.1], [271.2, 4.6, 8.5, 0.95], [242.4, 8.9, 3.2, 0.75], [275.4, 13.2, 4.6, 0.65]] as [number, number, number, number][]) {
    const y = b.c[1] - dy, tilt = U(-0.04, 0.04);
    S('皴', 'baiyun', '淡', [[xa - l / 2, y - tilt * l], [xa, y + U(-0.1, 0.1)], [xa + l / 2, y + tilt * l]], [0.6 * w, w, 0.45 * w], U(200, 250), 'shui-2', 0.22, { feng: 0.9, qi: '露' });
  }
  // the face: the spandrels between the ring and the deck, left and right of the gap — from the bank along the deck
  // to the break, down its broken steps to the ring's back, and along the ring back to the bank
  const deck = (x0: number, x1: number): V2[] => Array.from({ length: 12 }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / 11;
    return [x, deckY(b, x)];
  });
  const face =(xb: number, P: V2[]): V2[] => {
    const kb = ringBack(P), xr = P[kb][0], ring: V2[] = [];
    for (let i = 0; i <= 16; i++) {
      const x = xr + ((xb - xr) * i) / 16, dx = x - b.c[0];
      ring.push([x, Math.abs(dx) < ro ? b.c[1] + Math.sqrt(ro * ro - dx * dx) : b.c[1]]);
    }
    return [...deck(xb, P[0][0]), ...P.slice(1, kb), ...ring];
  };
  const vault: V2[] = [...arc(b.r, 180, 0, 33)];
  // (the left half's broken face, seen: between its front outline and its back edge)
  const thick: V2[] = [...prof[0], ...prof[0].map(([x, y]): V2 => [x + THICK[0], y + THICK[1]]).reverse()];
  return { strokes, face: [face(b.left[0] - 3, prof[0]), face(b.right[0] + 3, prof[1])], vault, breaks: prof, thick };
}

// ------------------------------------------------------------------------------------------------ the water

/** the water: a few long flat strokes of 淡墨, the brush's side laid along it and drawn quick, so its hairs part
 *  (飞白) — each its own length, height and weight, one or two broken where the light lies on the water; none in
 *  step with another. (Rows of fine parallel waves, 马远's 水图 in groups, read as a pattern: the ruled lines of a
 *  print.) Each: from, to (x), height, width (mm), tone */
export function paintWater(b: BridgeSpec = BRIDGE, seed = 53): PlanStroke[] {
  const r = rng(seed);
  const U = (a: number, c: number) => a + (c - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const lines: [number, number, number, number, MoTone][] = [
    [116, 168, 31.5, 1.1, '淡'],
    [150, 201, 21.8, 1.5, '淡'],
    [199, 233, 40.2, 0.9, '次'],
    [270, 314, 39.0, 1.0, '淡'],
    [229, 289, 27.4, 1.3, '淡'],
    [176, 219, 12.5, 1.7, '淡'],
  ];
  lines.forEach(([x0, x1, y, w, tone], i) => {
    // (a little aslant, a little bowed; broken once where it is long)
    const tilt = U(-0.012, 0.012), cut = x1 - x0 > 40 && r() < 0.7 ? x0 + (x1 - x0) * U(0.4, 0.6) : null;
    const parts: [number, number][] = cut ? [[x0, cut - U(1.5, 3)], [cut + U(1, 2.5), x1]] : [[x0, x1]];
    parts.forEach(([a, c], j) => {
      const at = (x: number): V2 => [r3(x), r3(y + tilt * (x - x0) + 0.25 * Math.sin(((x - a) / (c - a)) * Math.PI) * (i % 2 ? 1 : -1))];
      out.push({
        id: `shui${n++}`, part: '皴', brush: 'baiyun', tone, hand: `shui-${i % 3}`, visible: true, sat: 0.2, gap: 0.12, dip: j === 0,
        intent: { path: [at(a), at(a + 0.35 * (c - a)), at(a + 0.7 * (c - a)), at(c)], width: [0.6 * w, w, 0.9 * w, 0.4 * w], feng: 0.9, qi: '露', shou: '出', speed: U(240, 300), tempo: 0.4 },
      });
    });
  });
  return out;
}
/** the far banks, at the bridge's feet: low and flat, a stroke or two of 淡 侧锋 each, their tops crisp. (Dots of far
 *  grass on them, at the bridge's feet, read as rivets on its piers) */
export function paintFarBanks(b: BridgeSpec = BRIDGE, seed = 71): PlanStroke[] {
  const r = rng(seed);
  const U = (a: number, c: number) => a + (c - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const banks: { line: V2[]; w: number }[] = [
    // under the bridge's left end, reaching back left
    { line: [[176, 44], [190, 46.5], [204, 47.5], [217, 46]], w: 4.5 },
    { line: [[196, 43], [210, 43.5], [224, 41.5]], w: 3.2 },
    // under its right end, running off the sheet
    { line: [[290, 45], [302, 46.5], [314, 46], [322, 44]], w: 4.5 },
    { line: [[296, 42], [310, 42.5], [322, 41]], w: 3 },
  ];
  banks.forEach(({ line, w }, i) => {
    out.push({
      id: `yuanan${n++}`, part: '皴', brush: 'baiyun', tone: '淡', hand: 'yuanan', visible: true, sat: 0.34, gap: 0.12, dip: i % 2 === 0,
      intent: { path: line.map(([x, y]): V2 => [r3(x), r3(y - w / 2 + 0.6)]), width: [w * 0.6, w, w * 0.9, w * 0.5], feng: 1.2, qi: '顺', shou: '出', speed: U(160, 210), tempo: 0.5 },
    });
  });
  return out;
}

/** 零落: petals off the old plum — a few falling from the long limb's end, a few more drifting on the water toward
 *  the bridge, each on the water with a ring of a ripple under it; a dab of 淡 each (叶筋 laid on its side: the
 *  petal is the hair's footprint), flattened on the water (seen across it) */
export function paintPetals(seed = 83): PlanStroke[] {
  const r = rng(seed);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const dab = (p: V2, along: V2, w: number) =>
    out.push({
      id: `ban${n++}`, part: '点瓣', brush: 'yejin', tone: '淡', sat: 0.32, visible: true, hand: 'luoban', gap: 0.12,
      intent: { path: [[r3(p[0] - along[0]), r3(p[1] - along[1])], [r3(p[0] + along[0]), r3(p[1] + along[1])]], width: r3(w), feng: '侧', qi: '顺', shou: '提', speed: 12, tempo: 0.4 },
    });
  // falling, tumbling: any way round
  for (const p of [[187, 55.5], [195.5, 48], [182, 42.5]] as V2[]) {
    const a = U(0, Math.PI);
    dab(p, [0.4 * Math.cos(a), 0.4 * Math.sin(a)], U(1.4, 1.8));
  }
  // on the water: lying flat (a short upright path, the hair across it: wide and low), a ripple's arc under each
  for (const p of [[151, 30.6], [164.5, 30.2], [172, 27.6], [186.5, 19.4], [206, 25.2], [215.5, 24.4]] as V2[]) {
    dab(p, [0.05, 0.22], U(1.5, 1.9));
    const h = U(1.6, 2.2);
    out.push({
      id: `ban${n++}`, part: '线', brush: 'yejin-xi', tone: '淡', sat: 0.36, visible: true, hand: 'shui-2', gap: 0.1,
      intent: { path: [[r3(p[0] - h), r3(p[1] - 0.45)], [r3(p[0]), r3(p[1] - 0.75)], [r3(p[0] + h), r3(p[1] - 0.5)]], width: [0.12, 0.2, 0.12], qi: '露', shou: '出', speed: 40, tempo: 0.5 },
    });
  }
  return out;
}
