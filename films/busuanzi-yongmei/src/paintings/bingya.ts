// 百丈冰 (定妆 v3; films/busuanzi-yongmei/docs/paint/frames.md; films/busuanzi-yongmei/docs/DESIGN.md「已是悬崖百丈冰」): the film's stillest frame — the
// whole cliff under the full moon, seen against it (逆光, 李可染: the face toward us in shade; the light only on
// what turns to the moon — the tops, the ledges, the right edge of each pillar of rock).
// On the picture's axis the fall, frozen: from the notch between the two shoulders down the face into the mist,
// widening; a curtain of ice columns, the paper left white (留白) with 花青 in their shade and their upright ridges
// (冰棱) drawn fine; where the curtain bulges over the rock, and over the notch's lip, icicles hang onto the dark.
// Either side the rock: pillars split by clefts, stepped where ledges run across, built up in layers of dabs
// (积墨; 雨点皴, 范宽 — upright, round at the head where the tip came down, falling like rain; small, as 范宽's are
// on his two metres: they merge into the rock's grain, never read one by one), each layer once the last is dry and
// only where the rock is darker than the last: the light left to breathe between (透气), the darkest dark beside
// the ice. The sky night-grey with 花青; the moon left in it, the clouds drawn back from it
// (烘云托月). At the foot, mist; in it the broken bridge, so small it is nearly not there. On the right shoulder of
// the notch a tiny ink dot — the plum.
// A sheet of 320 × 180 mm in five levels:
//   xi        the fine things, 0.12 mm: the ice's ridges, the plum, the bridge
//   ya        the rock, 0.15 mm: a wash, then four layers of dabs as each dries, then the brush — the clefts, the
//             rock's edge against the ice, moss
//   qing      花青, 0.3 mm: the ice in shade, the icicles, a breath over the rock (the night is cool)
//   qing-sky  花青, 0.4 mm: a breath over the sky
//   tian      the sky, 0.4 mm: grey, the moon left white, clouds run in while it is wet
//
// The same place at dusk (variant 'dusk'; films/busuanzi-yongmei/docs/shots/v4.md: the film opens on it, 陆游's 已是黄昏独自愁, and ends
// on the same composition in the morning's colour): 浅绛 — light ink, 赭石 where the low sun lies on the rock, 花青 in
// its shade and in the evening's mist at the foot; the fall still water, a white thread drawn with a few long lines;
// the rock in 披麻 (long thin strokes down the face) instead of the night's 雨点; the sky grey-blue, a breath of 胭脂
// low over the ridge, the full moon already up; no plum on the top. By the bridge's near end, 陆游's plum: an old tree
// a few millimetres high, its limb over the water, a few flowers in 蛤粉 (驿外断桥边，寂寞开无主) — nearly not there.
//   lu-fen  its flowers, 蛤粉, 0.05 mm        ya    the rock, 0.15 mm: a wash, two layers of 披麻, the brush
//   lu      its wood, 0.04 mm                 zhe   赭石, 0.3 mm: the light on the rock
//   xi      the fall's lines, the bridge      qing  花青, 0.3 mm: the shade, the mist at the foot
//   xia     胭脂, 0.4 mm: the glow low in the sky          tian  花青 and 墨, 0.4 mm: the sky, the moon left white
// For the film (opts.film) the sky's levels cover the sheet and beyond, the cliff's body hiding them behind it
// (bodyOf; films/busuanzi-yongmei/src/stage.ts): the sky is a card far behind the cliff, and a camera that moves sees behind the
// ridge.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { MO } from '@runzhi/engine/paint/ink';
import type { PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { Box, FramePlan, LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { dabs, fbm, field, vnoise, type Dab, type Grid, type V2 } from '@runzhi/engine/paint/frame/swath';

const SHEET = { w: 320, h: 180 };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
/** a tone's ink all in its fine part, as dark as it was (the renderer's coarse part absorbs this many times more) —
 *  for a level whose coarse part is another pigment */
const INK_COARSE = 2.2;
const fineOf = ([c, f]: V2) => f + INK_COARSE * c;

/** night: the moonlit cliff of 已是悬崖百丈冰; dusk: the film's first painting (above) */
export type Variant = 'night' | 'dusk';
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bump = (y: number, c: number, s: number) => Math.exp(-(((y - c) / s) ** 2));

// ------------------------------------------------------------------------------------------------ the shape

/** the rock face's ribs: noise stretched up the face, wandering, creased where it crosses its middle — 0 down in the
 *  cleft between two ribs (a narrow crease), rising to a rounded crest; the broadest of them, the ones the clefts
 *  are drawn along */
const crease = (v: number) => Math.abs(2 * v - 1);
const warp = (x: number, y: number) => x + 7 * (fbm(y / 55, x / 90, 350, 3) - 0.5);
const ribs = (x: number, y: number) => crease(vnoise(warp(x, y) / 20, y / 62, 351));
/** at dusk, lit from the front, the ribs run longer (披麻: long ridges down an earthy face): stretched up the face
 *  so their creases do not close into loops */
const ribsDusk = (x: number, y: number) => crease(vnoise(warp(x, y) / 20, y / 170, 351));
const ribsOf = (v: 'night' | 'dusk') => (v === 'night' ? ribs : ribsDusk);

/** the skyline: the left wall rising to its shoulder, the notch where the fall comes over, the right shoulder,
 *  then stepping down to the right (room for the moon) */
const TOP_PTS: V2[] = [
  [-2, 121], [10, 127], [24, 125], [38, 134], [52, 140], [64, 137], [78, 145], [92, 149], [106, 155], [118, 161], [130, 166], [140, 164],
  [149, 157], [155, 152], [160, 150.5], [166, 151.5], [172, 156], [182, 162], [194, 166.5], [206, 162], [218, 157], [230, 147],
  [242, 134], [254, 122], [266, 112], [280, 104], [296, 98], [322, 91],
];
export function topY(x: number) {
  let i = 1;
  while (i < TOP_PTS.length - 1 && TOP_PTS[i][0] < x) i++;
  const [ax, ay] = TOP_PTS[i - 1], [bx, by] = TOP_PTS[i], f = clamp01((x - ax) / (bx - ax)), base = ay + (by - ay) * f;
  // the lip of the notch worn smooth by the water
  const worn = x > 146 && x < 175 ? 0.25 : 1;
  // (a nick where a cleft between the ribs reaches the top)
  return base + worn * (2.2 * (fbm(x / 8, 0.5, 301, 3) - 0.5) + 0.9 * (vnoise(x / 2, 1.5, 302) - 0.5) - 2.6 * smooth(0.22, 0, ribs(x, base)));
}

/** the frozen fall: its left and right edges at height y — 23 mm across at the lip, widening down the face, then
 *  spreading into the cone at its foot; where it bulges out over the rock, icicles hang from it */
const AXIS = 160;
const halfW = (y: number) => 11.5 + 19.5 * smooth(151, 45, y) + 7 * smooth(45, 16, y);
const BULGE_L: [number, number, number][] = [[118, 5, 3.5], [58, 6, 3]], BULGE_R: [number, number, number][] = [[101, 6, 3], [64, 7, 3.5]];
export function iceL(y: number) {
  let x = AXIS - halfW(y) + 4.5 * (fbm(y / 24, 1.5, 310, 3) - 0.5) + 1.6 * (vnoise(y / 5, 2.5, 313) - 0.5) + 2.5 * bump(y, 84, 7);
  for (const [c, s, a] of BULGE_L) x -= a * bump(y, c, s);
  return x;
}
export function iceR(y: number) {
  let x = AXIS + halfW(y) + 4.5 * (fbm(y / 24, 4.5, 311, 3) - 0.5) + 1.6 * (vnoise(y / 5, 5.5, 314) - 0.5) - 2.5 * bump(y, 128, 5);
  for (const [c, s, a] of BULGE_R) x += a * bump(y, c, s);
  return x;
}
/** the ice's columns: their boundaries as shares of its width (0 the left edge … 1 the right), wandering; how deep
 *  each is set back (its shade and its boundary's line: some columns barely there, so they are not a row of pipes) */
const COLS = 9;
const COL_K = Array.from({ length: COLS + 1 }, (_, j) => vnoise(j * 1.7, 3.5, 315));
const U_COL = Array.from({ length: COLS + 1 }, (_, j) => (j === 0 || j === COLS ? j / COLS : j / COLS + 0.035 * (vnoise(j, 0.5, 312) - 0.5)));
export function colEdge(j: number, y: number) {
  const L = iceL(y), R = iceR(y);
  const u = j === 0 || j === COLS ? U_COL[j] : U_COL[j] + 0.009 * Math.sin(y / 7 + 1.7 * j) + 0.009 * (vnoise(y / 4, j, 322) - 0.5);
  return L + (R - L) * u;
}

/** icicles: where the curtain bulges over the rock and over the notch's lip, a fringe hanging from it onto the dark
 *  (each a long narrow cone, root up) */
interface Icicle {
  x: number;
  y: number;
  len: number;
  w: number;
}
const ICICLES: Icicle[] = (() => {
  const r = rng(331), U = (a: number, b: number) => a + (b - a) * r();
  const out: Icicle[] = [];
  // under a bulge: from its outermost reach back toward where the edge is below it
  const fringe = (side: number, y0: number, n: number) => {
    const e = side < 0 ? iceL(y0) : iceR(y0);
    for (let i = 0; i < n; i++) out.push({ x: e - side * (0.5 + 1.15 * i + U(-0.25, 0.25)), y: y0 + U(-0.6, 0.4), len: U(3.5, 9.5), w: U(0.8, 1.5) });
  };
  for (const [c] of BULGE_L) fringe(-1, c, 4);
  for (const [c] of BULGE_R) fringe(1, c, 4);
  // the lip: the curtain's top corners hang over the shoulders' rock
  for (const side of [-1, 1]) {
    const e = side < 0 ? iceL(150) : iceR(150);
    for (let i = 0; i < 5; i++) {
      const x = e + side * (0.4 + 1.25 * i + U(-0.2, 0.2));
      out.push({ x, y: topY(x) - U(0.2, 0.9), len: U(4, 11) * (1 - 0.12 * i), w: U(0.9, 1.6) });
    }
  }
  return out;
})();
function inIcicle(x: number, y: number) {
  for (const c of ICICLES) {
    if (y > c.y || y < c.y - c.len || Math.abs(x - c.x) > c.w) continue;
    if (Math.abs(x - c.x) < 0.5 * c.w * Math.pow((y - (c.y - c.len)) / c.len, 0.7)) return true;
  }
  return false;
}

/** the ledges: short, aslant, between the clefts — a step in the face, its top turned to the moon (no snow on them:
 *  white bars across the rock read as shelves) */
const LEDGES: V2[][] = [
  [[16, 104], [24, 103.2], [33, 101.5]], [[58, 119], [67, 118.2], [77, 116.4]], [[82, 73], [91, 72.4], [100, 71.1]], [[36, 60], [45, 59.3], [54, 58.4]],
  [[106, 131], [113, 130.6], [121, 129.6]], [[207, 98], [215, 98.1], [224, 97.1]], [[251, 79], [260, 78.1], [270, 76.4]], [[228, 52], [237, 51.4], [247, 50.1]],
  [[274, 58], [283, 57.2], [292, 56.6]],
].map((L) => L.map(([x, y]): V2 => [x, y + 0.4 * (vnoise(x / 3, y, 520) - 0.5)]));
function ledgeAt(L: V2[], x: number) {
  for (let i = 1; i < L.length; i++)
    if (x <= L[i][0]) return L[i - 1][1] + ((x - L[i - 1][0]) / (L[i][0] - L[i - 1][0])) * (L[i][1] - L[i - 1][1]);
  return L[L.length - 1][1];
}

/** the mist at the foot: 1 clear … 0 gone */
const mist = (x: number, y: number) => smooth(16, 46, y + 10 * (fbm(x / 22, y / 22, 304, 3) - 0.5));

/** the face's relief (mm toward us): upright ribs of every breadth (ridged noise stretched up the face,
 *  wandering); stepping back above each ledge (its top faces up); rounding back under the top; falling away into the
 *  fall's gully */
function relief(x: number, y: number, iceD: number, dusk = false) {
  const wx = warp(x, y);
  let h = dusk
    ? 6 * ribsDusk(x, y) + 3 * crease(vnoise(wx / 10, y / 70, 352)) + 1.2 * crease(vnoise(wx / 4.2, y / 30, 353)) + 0.5 * vnoise(x / 1.6, y / 8, 354)
    : 6 * ribs(x, y) + 3 * crease(vnoise(wx / 10, y / 26, 352)) + 1.2 * crease(vnoise(wx / 4.2, y / 11, 353)) + 0.5 * vnoise(x / 1.6, y / 4, 354);
  for (const L of dusk ? [] : LEDGES) {
    if (x < L[0][0] - 2 || x > L[L.length - 1][0] + 2 || Math.abs(y - L[0][1]) > 6) continue;
    h -= 2 * smooth(-1.2, 1.2, y - ledgeAt(L, x)) * smooth(L[0][0] - 4, L[0][0] + 2, x) * smooth(L[L.length - 1][0] + 4, L[L.length - 1][0] - 2, x);
  }
  h -= 5 * smooth(-8, 0, y - topY(x));
  h -= 4 * Math.exp(-Math.max(0, iceD) / 7);
  return h;
}
/** the moon's light, from up and to the right and a little behind the cliff: the face toward us turned from it */
const LIGHT = (() => {
  const v = [0.6, 0.72, -0.12], l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

/** how dark the rock is (0 lit … 1 black), seen against the moon: dark wherever the face is turned from it, lit only
 *  where it turns up or right (the crests of the ribs' right sides, the ledges' tops, under the top); the clefts
 *  between the broad ribs black; darker under the crown (against the sky), under a ledge, and beside the ice (李可染:
 *  the darkest dark at the brightest light); big masses darker and lighter */
function rockDark(x: number, y: number, iceD: number, under: number) {
  const e = 0.35, h = relief(x, y, iceD);
  const nx = -(relief(x + e, y, iceD) - h) / e, ny = -(relief(x, y + e, iceD) - h) / e, nl = Math.hypot(nx, ny, 1);
  const lit = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) / nl);
  const cleft = 0.3 * smooth(0.12, 0, ribs(x, y));
  const crown = 0.12 * Math.exp(-Math.max(0, topY(x) - y) / 14);
  const byIce = 0.3 * Math.exp(-Math.max(0, iceD) / 6);
  const mass = 0.24 * (fbm(x / 38, y / 52, 505, 3) - 0.5);
  return clamp01(0.62 - 1.25 * lit ** 0.8 + cleft + crown + byIce + mass + 0.25 * under);
}

/** the setting sun's light: low, from behind us and to the left */
const LIGHT_DUSK = (() => {
  const v = [-0.55, 0.22, 0.8], l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

/** how dark the rock is at dusk: the face toward us lit by the low sun, the sides turned from it in shade, the clefts
 *  dark; lighter throughout than the night's (浅绛 is light). No ledges: lit from the front their steps read as
 *  rulers and loops, not shelves */
function rockDarkDusk(x: number, y: number, iceD: number) {
  const e = 0.35, h = relief(x, y, iceD, true);
  const nx = -(relief(x + e, y, iceD, true) - h) / e, ny = -(relief(x, y + e, iceD, true) - h) / e, nl = Math.hypot(nx, ny, 1);
  const lit = Math.max(0, (nx * LIGHT_DUSK[0] + ny * LIGHT_DUSK[1] + LIGHT_DUSK[2]) / nl);
  const cleft = 0.35 * smooth(0.12, 0, ribsDusk(x, y));
  const mass = 0.2 * (fbm(x / 38, y / 52, 505, 3) - 0.5);
  return clamp01(0.78 - 0.8 * lit + cleft + mass);
}

/** what is at p: the sky, ice (with its column and where in it: s 0 … 1 left to right; an icicle's column is −2),
 *  snow (the rim along the top), or rock — how dark, and how far from the ice (mm, along x) */
interface At {
  kind: 'sky' | 'ice' | 'snow' | 'rock';
  dark: number;
  iceD: number;
  col: number;
  s: number;
}
const SKY: At = { kind: 'sky', dark: 0, iceD: 1e9, col: -1, s: 0 };
function what(x: number, y: number, v: Variant = 'night'): At {
  const top = topY(x);
  if (y > top) return SKY;
  const L = iceL(y), R = iceR(y);
  if (x > L && x < R) {
    let j = 0;
    while (j < COLS - 1 && colEdge(j + 1, y) <= x) j++;
    const a = colEdge(j, y), b = colEdge(j + 1, y);
    return { kind: 'ice', dark: 0, iceD: 0, col: j, s: (x - a) / (b - a) };
  }
  // the snow along the top: a rim, thicker in drifts (seen edge on, lit by the moon behind it); the icicles (at dusk
  // neither: the fall is water)
  if (v === 'night' && y > top - (0.5 + 1.8 * smooth(0.45, 0.75, fbm(x / 6, 2.5, 305, 3)))) return { ...SKY, kind: 'snow' };
  if (v === 'night' && inIcicle(x, y)) return { kind: 'ice', dark: 0, iceD: 0, col: -2, s: 0 };
  let under = 0;
  for (const Ld of LEDGES) {
    if (x < Ld[0][0] - 1 || x > Ld[Ld.length - 1][0] + 1 || Math.abs(y - Ld[0][1]) > 10) continue;
    const yl = ledgeAt(Ld, x);
    if (y < yl) under = Math.max(under, (1 - smooth(0, 5, yl - y)) * smooth(Ld[0][0] - 1, Ld[0][0] + 3, x) * smooth(Ld[Ld.length - 1][0] + 1, Ld[Ld.length - 1][0] - 3, x));
  }
  const iceD = x <= L ? L - x : x - R;
  return { kind: 'rock', dark: v === 'night' ? rockDark(x, y, iceD, under) : rockDarkDusk(x, y, iceD), iceD, col: -1, s: 0 };
}

/** what is at p, for the paint laid over the sheet later (泼彩: pocai.ts): sky, ice, snow or rock, and how dark */
export function kindAt(x: number, y: number): { kind: At['kind']; dark: number } {
  const w = what(x, y);
  return { kind: w.kind, dark: w.dark };
}

/** what() over a grid's cells, made once per grid (the passes share it) */
interface Atlas {
  kind: Uint8Array;
  dark: Float32Array;
  col: Int16Array;
  s: Float32Array;
}
const atlases = new Map<string, Atlas>();
const KIND = { sky: 0, ice: 1, snow: 2, rock: 3 } as const;
function atlasOf(g: Grid, v: Variant = 'night'): Atlas {
  const key = `${v}:${g.W}x${g.H}@${g.x0},${g.y0},${g.cell}`;
  let a = atlases.get(key);
  if (a) return a;
  const n = g.W * g.H;
  a = { kind: new Uint8Array(n), dark: new Float32Array(n), col: new Int16Array(n), s: new Float32Array(n) };
  for (let cy = 0; cy < g.H; cy++)
    for (let cx = 0; cx < g.W; cx++) {
      const k = cy * g.W + cx, w = what(g.x0 + (cx + 0.5) * g.cell, g.y0 + (cy + 0.5) * g.cell, v);
      a.kind[k] = KIND[w.kind];
      a.dark[k] = w.dark;
      a.col[k] = w.col;
      a.s[k] = w.s;
    }
  atlases.set(key, a);
  return a;
}
const cellAt = (g: Grid, x: number, y: number) => Math.floor((y - g.y0) / g.cell) * g.W + Math.floor((x - g.x0) / g.cell);

// ------------------------------------------------------------------------------------------------ the rock

/** 积墨: the layers of dabs, each once the last has dried — from (how dark the rock must be for it to come there:
 *  the first wherever there is shade, each next only where darker), its ink, the dabs' length and width (mm), how
 *  close its strands of dabs run (mm), how wet */
type Layer = { t0: number; from: number; tone: keyof typeof MO; k: [number, number]; long: [number, number]; wide: [number, number]; sp: number; sat: number; ang?: number };
const LAYERS: Record<Variant, Layer[]> = {
  night: [
    { t0: 6, from: 0.14, tone: '次', k: [0.55, 0.5], long: [0.8, 1.9], wide: [0.4, 0.7], sp: 0.8, sat: 0.44 },
    { t0: 10.5, from: 0.4, tone: '次', k: [0.9, 0.7], long: [0.7, 1.6], wide: [0.38, 0.62], sp: 0.75, sat: 0.42 },
    { t0: 15, from: 0.56, tone: '浓', k: [0.5, 0.5], long: [0.6, 1.3], wide: [0.35, 0.55], sp: 0.72, sat: 0.38 },
    { t0: 19.5, from: 0.72, tone: '浓', k: [0.8, 0.6], long: [0.5, 1.1], wide: [0.33, 0.5], sp: 0.7, sat: 0.36 },
  ],
  // 披麻: long thin strokes down the face, two layers, light
  dusk: [
    { t0: 6, from: 0.1, tone: '淡', k: [1.4, 1.6], long: [4, 9], wide: [0.22, 0.36], sp: 1.2, sat: 0.44, ang: 0.1 },
    { t0: 10.5, from: 0.34, tone: '次', k: [0.7, 0.8], long: [3, 7], wide: [0.2, 0.32], sp: 1.4, sat: 0.4, ang: 0.09 },
    { t0: 14.5, from: 0.55, tone: '次', k: [0.9, 0.9], long: [2, 5], wide: [0.2, 0.3], sp: 1.6, sat: 0.38, ang: 0.08 },
  ],
};

/** a layer's dabs: down the face in strands a dab's width or so apart (the brush works down), each dab there with a
 *  chance that grows as the rock passes the layer's darkness; in clumps, the light left between */
export function layerDabs(i: number, v: Variant = 'night'): Dab[] {
  const L = LAYERS[v][i], r = rng(600 + 11 * i + (v === 'night' ? 0 : 5000)), U = (a: number, b: number) => a + (b - a) * r();
  const out: Dab[] = [];
  for (let x0 = -1; x0 < SHEET.w + 1; x0 += L.sp) {
    const x = x0 + U(-0.35, 0.35) * L.sp;
    let y = topY(x) - U(0.5, 3);
    while (y > 12) {
      const long = U(L.long[0], L.long[1]), cy = y - long / 2, cx = x + 0.3 * Math.sin(cy / 6 + x0) + U(-0.15, 0.15);
      const w = what(cx, cy, v);
      if (w.kind === 'rock') {
        const p = smooth(L.from, L.from + 0.22, w.dark) * mist(cx, cy) * (0.55 + 0.45 * smooth(0.3, 0.65, vnoise(cx / 3.5, cy / 6, 610 + i)));
        if (r() < p)
          out.push({
            x: cx, y: cy, long, wide: U(L.wide[0], L.wide[1]) * (0.85 + 0.3 * p), angle: Math.PI / 2 + U(-1, 1) * (L.ang ?? 0.12), sat: L.sat,
            t: L.t0 + (175 - cy) / 150 + cx / 2000, ink: ink(L.tone, L.k[0] + L.k[1] * w.dark),
          });
      }
      y -= long * U(1.0, 1.9);
    }
  }
  return out;
}

/** the rock's passes: a first wash as dark as the rock is (the ice, the snow and the sky kept dry; the water on into
 *  the mist past the ink), then the layers of dabs, kept off the ice and the snow */
function rockWashes(v: Variant): WashPlan[] {
  const tone = (d: number) => (v === 'night' ? ink('次', 0.08 + 0.9 * d ** 1.5) : ink('淡', 0.25 + 2.2 * d ** 1.5));
  return [
    {
      id: 'rock', t0: 0.3,
      lay: (m, g) => {
        const A = atlasOf(g, v);
        return field(m, g, {
          sat: (x, y) => (A.kind[cellAt(g, x, y)] === KIND.rock ? 0.75 * smooth(10, 26, y + 8 * (fbm(x / 20, y / 20, 304, 3) - 0.5)) : 0),
          ink: (x, y) => {
            const [c, f] = tone(A.dark[cellAt(g, x, y)]), k = (0.85 + 0.3 * fbm(x / 10, y / 10, 420, 3)) * mist(x, y);
            return [c * k, f * k];
          },
          t: (x, y) => 0.3 + (170 - y) / 80 + Math.abs(x - AXIS) / 400,
        });
      },
    },
    ...LAYERS[v].map((L, i): WashPlan => ({
      id: `jimo-${i + 1}`, t0: L.t0,
      lay: (m, g) => {
        const A = atlasOf(g, v), end = dabs(m, g, layerDabs(i, v));
        for (let k = 0; k < g.W * g.H; k++) if (A.kind[k] !== KIND.rock) m[4 * k] = 0;
        return end;
      },
    })),
  ];
}

/** the brush on the rock once the 积墨 is dry: the clefts, its edge against the ice, moss (at dusk lighter: the
 *  clefts in 次, the edge against the water too) */
function rockStrokes(v: Variant): PlanStroke[] {
  const r = rng(77);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const night = v === 'night', pre = night ? '' : 'd:', after = night ? 24 : 18.5;
  // a tone, lightened a step at dusk
  const lit = (t: keyof typeof MO): keyof typeof MO => (night ? t : t === '焦' ? '浓' : t === '浓' ? '次' : t);
  const S = (part: PlanStroke['part'], tone: keyof typeof MO, hand: string, path: V2[], width: number[], feng: number, speed: number, sat: number, extra: Partial<PlanStroke> = {}) =>
    out.push({
      id: `${pre}ya${n++}`, part, brush: 'baiyun', tone: lit(tone), hand, visible: true, sat, gap: 0.1, after,
      intent: { path: path.map(([x, y]): V2 => [r3(x), r3(y)]), width, feng, qi: '顺', shou: '出', speed, tempo: 0.5 },
      ...extra,
    });
  // the clefts: down the creases between the broad ribs — found at the top and at a few heights down the face (a
  // cleft may start at a ledge), each followed down (each step to the lowest of the ribs near where it was) until it
  // is lost; in runs with gaps, nearly dry: broken black lines
  const traced: V2[][] = [];
  const near = (x: number, y: number) => traced.some((l) => l.some(([a, b]) => Math.abs(b - y) < 1 && Math.abs(a - x) < 3));
  const ribs = ribsOf(v);
  for (const y0f of [(x: number) => topY(x) - 3, () => 132, () => 104, () => 76]) {
    for (let x0 = 2; x0 < 318; x0 += 0.25) {
      const y0 = Math.min(y0f(x0), topY(x0) - 3);
      if (ribs(x0, y0) > 0.05 || ribs(x0 - 0.25, y0) < ribs(x0, y0) || ribs(x0 + 0.25, y0) <= ribs(x0, y0) || near(x0, y0)) continue;
      const line: V2[] = [];
      let x = x0;
      for (let y = y0; y > 30; y -= 1.5) {
        let best = x;
        for (let dx = -1.5; dx <= 1.5; dx += 0.25) if (ribs(x + dx, y) < ribs(best, y)) best = x + dx;
        x = best;
        if (what(x, y, v).kind !== 'rock' || ribs(x, y) > 0.12 || near(x, y)) break;
        line.push([x, y]);
      }
      if (line.length >= 8) traced.push(line);
    }
  }
  traced.forEach((line, k) => {
    for (let i = 0, q = 0; i < line.length - 4; q++) {
      const n = Math.min(line.length - i, 5 + Math.floor(U(0, 9)));
      const pts = line.slice(i, i + n).filter((_, j, a) => j % 2 === 0 || j === a.length - 1), w = U(0.6, 1.1);
      if (pts.length >= 3 && r() < 0.75)
        S('皴', r() < 0.15 ? '焦' : '浓', `lie-${k % 4}`, pts, [0.5 * w, w, 1.1 * w, 0.9 * w, 0.4 * w], 0.4, U(140, 200), U(0.23, 0.27), { dip: q % 2 === 0 });
      i += n + Math.floor(U(1, 4));
    }
  });
  // the rock's edge against the ice, in runs, the tip on the ice (crisp), the belly on the rock; going down, the tip
  // is to the left of the way (east) for feng > 0
  for (const side of [-1, 1]) {
    let y = 148, k = 0;
    while (y > 34) {
      const l = U(8, 20), w = U(1.6, 2.8), off = U(-0.2, 0.8), pts: V2[] = [];
      for (let j = 0; j <= 4; j++) {
        const yy = y - (l * j) / 4;
        pts.push([(side < 0 ? iceL(yy) : iceR(yy)) + side * (w / 2 - 0.4 + off), yy]);
      }
      // (not over the icicles' fringes)
      const clear = !night || pts.every(([x, yy]) => !inIcicle(x, yy) && !inIcicle(x, yy - 1.5));
      if (clear && r() < 0.8) S('皴', r() < 0.3 ? '焦' : '浓', `bian${side > 0 ? 'r' : 'l'}`, pts, [0.7 * w, w, 0.95 * w, 0.8 * w, 0.5 * w], -side * 1.1, U(150, 220), 0.26, { dip: k % 2 === 0 });
      y -= l + U(2, 8);
      k++;
    }
  }
  // moss: dots of 焦 on the tops, in threes and fives, small (叶筋); not at dusk (lit from the front they read as holes)
  const spots: V2[] = night ? [30, 66, 112, 214, 244, 300].map((x): V2 => [x, topY(x) - 3]) : [];
  spots.forEach((p, i) => {
    const k = 3 + 2 * Math.floor(r() * 2);
    for (let q = 0; q < k; q++) {
      const d: V2 = [p[0] + U(-3, 3), p[1] + U(-1.2, 0.6)], h = U(0.05, 0.2), a = U(0, Math.PI);
      out.push({
        id: `${pre}ya${n++}`, part: '苔', brush: 'yejin', tone: '焦', hand: `tai-${i % 4}`, visible: true, sat: 0.32, gap: 0.06, after: after, dip: q === 0,
        intent: { path: [[r3(d[0] - h * Math.cos(a)), r3(d[1] - h * Math.sin(a))], [r3(d[0] + h * Math.cos(a)), r3(d[1] + h * Math.sin(a))]], width: U(0.5, 0.95), qi: '顺', shou: '提', speed: 40, tempo: 0.25 },
      });
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------------ fine things

/** where the plum is (its root, on the notch's right shoulder) and the bridge (its arch's centre), for the film's
 *  sheets laid into this one (films/busuanzi-yongmei/src/painted.ts) */
export const PLUM_AT: V2 = [177, topY(177) - 1.6];
export const BRIDGE_AT: V2 = [232, 15];

/** the ice's ridges (冰棱): fine lines of 淡墨 down the columns' boundaries, broken; a fainter one inside every other
 *  column; the plum on the notch's right shoulder; the bridge at the foot. At dusk the fall is water: long lines down
 *  it, few, fast; no plum yet */
function fineStrokes(v: Variant): PlanStroke[] {
  const r = rng(v === 'night' ? 91 : 191);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: PlanStroke[] = [];
  let n = 0;
  const pre = v === 'night' ? '' : 'd:';
  const S = (part: PlanStroke['part'], brush: string, tone: keyof typeof MO, hand: string, path: V2[], width: number | number[], speed: number, sat: number, extra: Partial<PlanStroke['intent']> = {}) =>
    out.push({
      id: `${pre}xi${n++}`, part, brush, tone, hand, visible: true, sat, gap: 0.08,
      intent: { path: path.map(([x, y]): V2 => [r3(x), r3(y)]), width, qi: '露', shou: '出', speed, tempo: 0.5, ...extra },
    });
  if (v === 'dusk') {
    // the water: down a few of the columns' boundaries from the lip into the mist, in long runs
    for (let j = 1; j < COLS; j++) {
      if (j % 2 === 0 && COL_K[j] < 0.5) continue;
      let y = topY(colEdge(j, 146)) - U(1, 6);
      while (y > 38) {
        const l = U(18, 42), pts: V2[] = [];
        for (let q = 0; q <= 6; q++) {
          const yy = y - (l * q) / 6;
          if (yy < 34) break;
          pts.push([colEdge(j, yy) + 0.04 * Math.sin(yy / 9 + j), yy]);
        }
        if (pts.length >= 3) S('线', 'yejin-xi', j % 3 === 0 ? '次' : '淡', `shui-${j % 5}`, pts, [0.1, 0.22, 0.26, 0.22, 0.08], U(80, 120), 0.36);
        y -= l + U(4, 14);
      }
    }
    bridgeStrokes(S);
    return out;
  }
  const ridge = (j: number, at: (y: number) => number, tone: keyof typeof MO, hand: string) => {
    let y = topY(at(146)) - U(2, 14);
    while (y > 34) {
      const l = U(12, 32), pts: V2[] = [];
      for (let q = 0; q <= 6; q++) {
        const yy = y - (l * q) / 6;
        if (yy < 30) break;
        pts.push([at(yy) + 0.2 * Math.sin(yy / 3 + j), yy]);
      }
      if (pts.length >= 3) S('线', 'yejin-xi', tone, hand, pts, [0.15, 0.3, 0.35, 0.3, 0.12], U(50, 80), 0.36);
      y -= l + U(3, 10);
    }
  };
  for (let j = 1; j < COLS; j++) if (COL_K[j] > 0.35) ridge(j, (y) => colEdge(j, y), j % 3 === 0 ? '次' : '淡', `leng-${j % 5}`);
  for (let j = 0; j < COLS; j += 3) ridge(-1, (y) => 0.45 * colEdge(j, y) + 0.55 * colEdge(j + 1, y), '淡', `leng-${(j + 2) % 5}`);
  // the plum: on the shoulder right of the notch, leaning out over the ice — a tiny dark knot of wood, two shoots,
  // two or three flowers as rings
  const P = PLUM_AT;
  S('干', 'yejin', '浓', 'mei', [[P[0] + 1.2, P[1] - 0.6], [P[0], P[1]], [P[0] - 1.6, P[1] + 0.9], [P[0] - 3.4, P[1] + 1.1]], [0.9, 0.8, 0.6, 0.35], 30, 0.4, { qi: '顺' });
  S('梢', 'yejin', '浓', 'mei', [[P[0] - 1.6, P[1] + 0.9], [P[0] - 2.1, P[1] + 2.6], [P[0] - 2.4, P[1] + 4.0]], [0.4, 0.3, 0.12], 40, 0.4);
  S('梢', 'yejin', '次', 'mei', [[P[0] - 0.4, P[1] + 0.2], [P[0] + 0.6, P[1] + 2.0], [P[0] + 0.9, P[1] + 3.2]], [0.35, 0.25, 0.1], 40, 0.4);
  for (const [c, rad] of [[[P[0] - 3.6, P[1] + 2.4], 0.7], [[P[0] - 1.5, P[1] + 4.2], 0.6], [[P[0] + 1.6, P[1] + 2.6], 0.55]] as [V2, number][]) {
    const ring: V2[] = Array.from({ length: 9 }, (_, k) => [c[0] + rad * Math.cos((k / 8) * 2 * Math.PI + 0.4), c[1] + rad * Math.sin((k / 8) * 2 * Math.PI + 0.4)]);
    S('瓣', 'yejin-xi', '次', 'mei-hua', ring, [0.12, 0.18, 0.18, 0.12], 12, 0.36);
  }
  bridgeStrokes(S);
  return out;
}

/** the bridge at the foot, in the mist right of the cone: an arch, its crown gone, a stroke for the deck each side */
function bridgeStrokes(S: (part: PlanStroke['part'], brush: string, tone: keyof typeof MO, hand: string, path: V2[], width: number | number[], speed: number, sat: number, extra?: Partial<PlanStroke['intent']>) => void) {
  const B = BRIDGE_AT, R = 4.2;
  const arc = (a0: number, a1: number): V2[] => Array.from({ length: 7 }, (_, k) => {
    const a = ((a0 + ((a1 - a0) * k) / 6) * Math.PI) / 180;
    return [B[0] + R * Math.cos(a), B[1] + R * Math.sin(a)];
  });
  S('线', 'yejin-xi', '淡', 'qiao', arc(180, 108), [0.18, 0.26, 0.2], 20, 0.36, { qi: '顺' });
  S('线', 'yejin-xi', '淡', 'qiao', arc(72, 0), [0.2, 0.26, 0.18], 20, 0.36, { qi: '顺' });
  S('线', 'yejin-xi', '淡', 'qiao', [[B[0] - R - 4, B[1] + 2.4], [B[0] - R, B[1] + 4.0], [B[0] - 1.6, B[1] + R + 0.9]], [0.18, 0.24, 0.16], 25, 0.36, { qi: '顺' });
  S('线', 'yejin-xi', '淡', 'qiao', [[B[0] + 1.4, B[1] + R + 0.9], [B[0] + R, B[1] + 3.9], [B[0] + R + 4.5, B[1] + 2.2]], [0.16, 0.24, 0.18], 25, 0.36, { qi: '顺' });
}

// ------------------------------------------------------------------------------------------------ 花青

/** in 花青: the ice — a breath over all of it; each column rounded, its left side in shade (the moon is up and to the
 *  right), the recess at its edges deeper; the shadow under the lip; the cone at the foot greyer; the icicles in
 *  shade — and a breath over the rock (the night is cool) */
function qingWashes(): WashPlan[] {
  return [
    {
      id: 'qing-ice', t0: 0.3,
      lay: (m, g) => {
        const A = atlasOf(g);
        return field(m, g, {
          sat: (x, y) => {
            const k = A.kind[cellAt(g, x, y)];
            return k === KIND.ice ? 0.5 * mist(x, y + 14) : k === KIND.rock ? 0.45 * mist(x, y) : 0;
          },
          ink: (x, y) => {
            const k = cellAt(g, x, y);
            if (A.kind[k] === KIND.rock) return [0, 0.05 * (0.8 + 0.4 * fbm(x / 12, y / 12, 431, 3))];
            const s = A.s[k], col = A.col[k];
            const ck = col >= 0 ? COL_K[col] : 1;
            const round = col >= 0 ? ck * (0.45 * smooth(0.62, 0.05, s) + 0.4 * smooth(0.12, 0, Math.min(s, 1 - s))) : col === -2 ? 0.7 : 0.3;
            const lip = smooth(7, 0, topY(x) - y), cone = smooth(62, 30, y);
            const shade = 0.16 + round + 0.35 * lip + 0.3 * cone;
            return [0, 0.15 * shade * (0.75 + 0.5 * fbm(x / 7, y / 14, 430, 3))];
          },
          t: (x, y) => 0.3 + (150 - y) / 100,
        });
      },
    },
  ];
}

/** in 花青, a breath over the sky (over the whole of it and beyond for the film's sky card) */
function qingSky(film: boolean): WashPlan {
  const q = NIGHT_SKY.qing;
  return {
    id: 'qing-sky', t0: 0.3,
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => (film || y > topY(x) ? q.sat(x, y) : 0),
        ink: q.ink,
        t: q.t,
      }),
  };
}

// ------------------------------------------------------------------------------------------------ the sky

export const MOON: V2 = [268, 151];
export const MOON_R = 9.5;

/** the top of the band of light the night sky leaves along the skyline */
const rimTop = (x: number) => topY(x) + 1.2 + 1.2 * vnoise(x / 3, 9.5, 307);

const dMoon = (x: number, y: number) => Math.hypot(x - MOON[0], y - MOON[1]);

/** the moon's edge: the paper left, its rim a hair uneven where the brush went round it, and crisp — seen close (the
 *  poster frame) a soft rim read as a glow, the disk as a lamp behind tracing paper. 0 inside … 1 out */
const moonEdge = (x: number, y: number) => {
  const d = dMoon(x, y), a = Math.atan2(y - MOON[1], x - MOON[0]);
  return smooth(MOON_R - 0.03, MOON_R + 0.22, d + 0.07 * Math.sin(3 * a + 1.3) + 0.05 * Math.sin(7 * a + 0.4) + 0.04 * (vnoise(x / 0.5, y / 0.5, 441) - 0.5));
};

/** the film's moon: a crescent (残月), not the full disk — seen large, a white disk read as a sun, a placeholder. The
 *  disk less a second one laid over its dark side (up and to the right), so a bow of paper lit on the left; its edges
 *  soft (the sky's wash let run a little into it), the dark part the sky's. 0 in the bow … 1 out */
const CRESCENT = { dir: [0.9, 0.44] as V2, off: 0.5 }; // (painting.wgsl CRESCENT repeats it)
const crescentEdge = (x: number, y: number) => {
  const a = Math.atan2(y - MOON[1], x - MOON[0]);
  const lit = smooth(MOON_R - 0.3, MOON_R + 0.35, dMoon(x, y) + 0.07 * Math.sin(3 * a + 1.3) + 0.08 * (vnoise(x / 0.7, y / 0.7, 441) - 0.5));
  const sx = MOON[0] + CRESCENT.dir[0] * CRESCENT.off * MOON_R, sy = MOON[1] + CRESCENT.dir[1] * CRESCENT.off * MOON_R;
  const dark = smooth(1.03 * MOON_R + 0.4, 1.03 * MOON_R - 0.4, Math.hypot(x - sx, y - sy) + 0.1 * (vnoise(x / 0.9, y / 0.9, 443) - 0.5));
  return Math.max(lit, dark);
};
/** ... and the sky round it a little deeper, out to some fifteen mm past the disk (烘云托月: the bow given by the sky
 *  round it, not by its own light) */
const crescentTuo = (x: number, y: number) => {
  const d = dMoon(x, y) - 0.6 * MOON_R;
  return d <= 0 ? 1 : Math.exp(-((d / 12) ** 2));
};

/** the night's cloud in the sky: long thin streaks lying a little aslant (thick and thin along the banks), 0 … 1 */
const streak = (x: number, y: number) => fbm(x / 70 + y / 240, y / 7, 460, 4);

/** 烘云托月: the moon's edge given by the clouds round it, not by a glow — a long low bank across its lower third (in
 *  front of it: there the moon a pale grey through it) and a thinner one skimming its top on the right, each thinning
 *  out at its ends, its edges ragged (and soft where it ran into the wet sky). Each: its middle's height over the
 *  moon's (mm), its slope, its half-thickness (mm), how far it reaches left and right of the moon (mm), its seed */
const MOON_CLOUDS = [
  { dy: -4.2, slope: 0.04, h: 3.2, l: 75, r: 48, seed: 470 },
  { dy: 9.9, slope: -0.09, h: 2.6, l: 24, r: 62, seed: 480 },
];
const moonCloud = (x: number, y: number) => {
  let b = 0;
  for (const C of MOON_CLOUDS) {
    const u = x - MOON[0];
    // (thinning out at its ends, and broken into two or three lengths along the way)
    const ends = smooth(-C.l, -0.35 * C.l, u) * smooth(C.r, 0.35 * C.r, u) * smooth(0.3, 0.46, fbm(u / 16, 8.3, C.seed + 5, 2));
    if (ends <= 0) continue;
    const yc = MOON[1] + C.dy + C.slope * u + 2.4 * (fbm(u / 26, 1.3, C.seed, 3) - 0.5);
    const h = C.h * (0.35 + 1.0 * fbm(u / 12, 4.1, C.seed + 1, 3)) * ends;
    // (its top heaped in soft lumps, its foot flatter; the edge ragged at the brush's scale)
    const up = y > yc, lump = up ? 1.4 * (fbm(u / 3.5, 2.2, C.seed + 4, 3) - 0.35) : 0.4 * (fbm(u / 6, 5.7, C.seed + 6, 2) - 0.5);
    const d = Math.abs(y - yc) - lump * h + 0.5 * (fbm(x / 1.6, y / 0.8, C.seed + 2, 3) - 0.5) + 0.2 * (vnoise(x / 0.35, y / 0.22, C.seed + 3) - 0.5);
    b = Math.max(b, smooth(h, 0.2 * h, d) * (0.65 + 0.35 * fbm(x / 3, y / 1.8, C.seed + 7, 3)));
  }
  return b;
};
/** the moon's light on the thin cloud near it — along the streaks (wide across, narrow up and down), only where the
 *  cloud is thin, so it breaks into lit wisps: no ring round it (a radius alone read as a disk with a gaussian glow) */
const moonLit = (x: number, y: number) => {
  const u = (x - MOON[0]) / 36, v = (y - MOON[1] - 1.5) / 9;
  return Math.exp(-(u * u + v * v)) * smooth(0.64, 0.36, streak(x, y));
};

/** the night sky's washes as fields of the sheet's place (mm), wherever the sky is (skyWashes, qingSky; and the moon
 *  seen close, moon.ts, which lays the same fields at its own scale so that the two coincide):
 *    sky     烘云托月: grey, deeper upward, streaked along the banks; its thin streaks lit near the moon; the moon left
 *            as paper, crisp, the grey laid right up to it — the brightest thing in the night
 *    clouds  while it is wet, long banks; and the two against the moon (moonCloud), one across it
 *    qing    in 花青, a breath over it, kept off the moon */
export const NIGHT_SKY = {
  moonEdge,
  moonCloud,
  /** the film's crescent (0 in it … 1 out) and its 烘托 (1 at the moon … 0) */
  crescentEdge,
  crescentTuo,
  sky: {
    sat: (x: number, y: number) => 0.7 * moonEdge(x, y),
    ink: (x: number, y: number) =>
      ink('淡', (1.0 + 0.3 * smooth(150, 200, y)) * (0.6 + 0.8 * streak(x, y)) * (0.86 + 0.28 * fbm(x / 26, y / 20, 440, 3)) * (1 - 0.3 * moonLit(x, y))),
    // (no earlier than the wash starts: a cell the brush would have passed before then it never reaches — the film's
    // sky card runs up past the sheet's top)
    t: (x: number, y: number) => Math.max(0.3, 0.3 + (180 - y) / 90 + x / 600),
  },
  clouds: {
    // long banks, lying a little aslant; `bank` is where they lie (the moon's sheet, seen close, softens their edges:
    // moon.ts), kept off the moon but for the two of its own
    bank: (x: number, y: number) => fbm(x / 60 + y / 180, y / 13, 450, 4),
    // (soft-edged and pale, their grain slight: crisp, they were rows of flat grey blots — camouflage, not cloud)
    sat: (x: number, y: number) => Math.max(0.75 * smooth(0.5, 0.8, NIGHT_SKY.clouds.bank(x, y)) * smooth(MOON_R + 5, MOON_R + 22, dMoon(x, y)), 0.9 * moonCloud(x, y)),
    // (across the moon thin, the moon through it; off it darker than the sky round it, so the disk's edge is drawn
    // by the cloud where they meet)
    ink: (x: number, y: number) => {
      const off = 1 - moonEdge(x, y), bank = 0.6 + 0.6 * smooth(28, 90, dMoon(x, y)), k = smooth(0, 0.3, moonCloud(x, y));
      return ink('淡', (bank + (1.5 - 1.2 * off - bank) * k) * (0.85 + 0.3 * fbm(x / 9, y / 9, 451, 3)));
    },
    t: (x: number, _y: number) => Math.max(1.6, 1.6 + x / 300),
  },
  qing: {
    sat: (x: number, y: number) => 0.6 * smooth(MOON_R + 0.3, MOON_R + 1.5, dMoon(x, y)),
    ink: (x: number, y: number): V2 => [0, 0.1 * (0.6 + 0.4 * streak(x, y)) * (1 - 0.3 * moonLit(x, y))],
    t: (_x: number, y: number) => Math.max(0.3, 0.3 + (180 - y) / 90),
  },
};

/** 烘云托月: the sky grey, darkest at the top and the left, paler toward the moon; the moon left as paper with a
 *  ring of light round it; then, while it is wet, the clouds run in — long banks drawn back from the moon in a ring,
 *  their edges toward it pale */
function skyWashes(film: boolean): WashPlan[] {
  // (the film's sky goes on behind the ridge: the cliff's body hides it there, and its rim keeps the band of light)
  const above = (x: number, y: number) => film || y > rimTop(x);
  const { sky, clouds } = NIGHT_SKY;
  // (the film's: the crescent left, the sky round it deeper rather than lit — over the dark part of the disk too)
  const sat = film ? (x: number, y: number) => 0.7 * crescentEdge(x, y) : sky.sat;
  const skyInk = film
    ? (x: number, y: number): V2 => {
        const k = (1 + 0.45 * crescentTuo(x, y)) / (1 - 0.3 * moonLit(x, y)), [c, f] = sky.ink(x, y);
        return [c * k, f * k];
      }
    : sky.ink;
  return [
    {
      id: 'sky', t0: 0.3,
      lay: (m, g) => field(m, g, { sat: (x, y) => (above(x, y) ? sat(x, y) : 0), ink: skyInk, t: sky.t }),
    },
    {
      id: 'clouds', t0: 1.6,
      lay: (m, g) => field(m, g, { sat: (x, y) => (above(x, y) ? clouds.sat(x, y) : 0), ink: clouds.ink, t: clouds.t }),
    },
  ];
}

// ------------------------------------------------------------------------------------------------ dusk

/** 赭石 where the low sun lies on the rock (the faces toward it, warmer higher up) and on the water's top */
function duskLight(): WashPlan {
  return {
    id: 'zhe', t0: 0.4,
    lay: (m, g) => {
      const A = atlasOf(g, 'dusk');
      return field(m, g, {
        sat: (x, y) => {
          const k = A.kind[cellAt(g, x, y)];
          if (k === KIND.rock) return 0.6 * mist(x, y) * smooth(0.66, 0.28, A.dark[cellAt(g, x, y)]);
          if (k === KIND.ice) return 0.45 * mist(x, y + 14) * smooth(105, 150, y);
          return 0;
        },
        ink: (x, y) => {
          const k = cellAt(g, x, y), d = A.kind[k] === KIND.rock ? A.dark[k] : 0.45;
          const patch = 0.25 + 0.75 * smooth(0.38, 0.68, fbm(x / 30, y / 24, 553, 3));
          const warm = (0.3 + 0.7 * smooth(30, 145, y)) * (1 - 0.7 * d) * patch * (0.8 + 0.4 * fbm(x / 12, y / 12, 551, 3));
          return [r3(0.05 * warm), 0];
        },
        t: (x, y) => 0.4 + (170 - y) / 90,
      });
    },
  };
}

/** 花青 in the shade: the rock's sides turned from the sun, the fall's edges, and the evening's mist low over the
 *  foot (a breath of blue-grey, the bridge and its plum in it) */
function duskShade(): WashPlan {
  const foot = (x: number, y: number) => 1 - smooth(22, 54, y + 12 * (fbm(x / 22, y / 22, 304, 3) - 0.5));
  return {
    id: 'qing', t0: 0.3,
    lay: (m, g) => {
      const A = atlasOf(g, 'dusk');
      return field(m, g, {
        sat: (x, y) => {
          const k = A.kind[cellAt(g, x, y)];
          if (k === KIND.sky) return 0;
          const f = 0.5 * foot(x, y);
          if (k === KIND.rock) return Math.max(0.5 * smooth(0.28, 0.55, A.dark[cellAt(g, x, y)]) * mist(x, y), f);
          return Math.max(0.4 * mist(x, y + 14), f);
        },
        ink: (x, y) => {
          const k = cellAt(g, x, y);
          let a = 0.05 * foot(x, y);
          if (A.kind[k] === KIND.rock) a += 0.12 * smooth(0.28, 0.75, A.dark[k]) * mist(x, y);
          else if (A.kind[k] === KIND.ice) {
            const L = iceL(y), u = (x - L) / (iceR(y) - L);
            a += 0.05 * smooth(0.2, 0, Math.min(u, 1 - u)) * mist(x, y + 14);
          }
          return [0, r3(a * (0.8 + 0.4 * fbm(x / 9, y / 12, 552, 3)))];
        },
        t: (x, y) => 0.3 + (150 - y) / 100,
      });
    },
  };
}

/** the dusk sky, 烘染: grey-blue (花青 coarse, a little 墨 fine), deeper upward, paler down toward the ridge; the full
 *  moon already up, left as paper; thin long clouds high up */
function duskSky(film: boolean): WashPlan[] {
  const above = (x: number, y: number) => film || y > topY(x) + 0.4 * (vnoise(x / 2.5, 7.5, 531) - 0.5);
  const dm = (x: number, y: number) => Math.hypot(x - MOON[0], y - MOON[1]);
  return [
    {
      id: 'tian', t0: 0.3,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => (above(x, y) ? 0.7 * smooth(MOON_R - 0.3, MOON_R + 1.2, dm(x, y)) : 0),
          ink: (x, y) => {
            const up = smooth(95, 205, y), v = 0.8 + 0.4 * fbm(x / 26, y / 26, 541, 3);
            return [r3(0.04 * (0.2 + up) * v), r3(fineOf(ink('淡', (0.03 + 0.45 * up ** 1.5) * v)))];
          },
          t: (x, y) => 0.3 + (200 - y) / 90 + x / 600,
        }),
    },
    {
      id: 'yun', t0: 1.6,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => {
            if (!above(x, y) || y < 120) return 0;
            const c = fbm(x / 80 + y / 200, y / 11, 542, 4);
            return 0.9 * smooth(0.55, 0.68, c) * smooth(16, 30, dm(x, y));
          },
          ink: (x, y) => [0.02, r3(fineOf(ink('淡', 0.45 * (0.8 + 0.4 * fbm(x / 9, y / 9, 543, 3)))))],
          t: (x) => 1.6 + x / 300,
        }),
    },
  ];
}

/** a breath of 胭脂 low in the sky, over the ridge where it is low (to the right), fading upward — the glow
 *  opposite the setting sun */
function duskGlow(film: boolean): WashPlan {
  const above = (x: number, y: number) => film || y > topY(x) + 0.4 * (vnoise(x / 2.5, 7.5, 531) - 0.5);
  const band = (y: number) => smooth(80, 104, y) * smooth(176, 128, y);
  return {
    id: 'xia', t0: 0.6,
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => (above(x, y) && band(y) > 0.02 ? 0.6 * smooth(MOON_R - 0.3, MOON_R + 1.2, Math.hypot(x - MOON[0], y - MOON[1])) : 0),
        ink: (x, y) => [0, r3(0.022 * band(y) * (0.6 + 0.8 * fbm(x / 40 + y / 90, y / 14, 544, 3)))],
        t: (x, y) => 0.6 + (180 - y) / 120 + x / 800,
      }),
  };
}

/** 陆游's plum, by the bridge's near end: where it stands, and the boxes of its two levels */
const LU: V2 = [220.6, 15.2];
const LU_BOX: Box = { x0: 217.5, y0: 13.5, w: 11, h: 11 };
const LU_FEN_BOX: Box = { x0: 219, y0: 16.5, w: 8.5, h: 7.5 };

/** its wood: an old trunk leaning, a stub where a limb broke, its limb out over the water toward the bridge, a shoot
 *  up, a twig hanging */
function luStrokes(): PlanStroke[] {
  const out: PlanStroke[] = [];
  let n = 0;
  const S = (part: PlanStroke['part'], tone: keyof typeof MO, path: V2[], width: number[], speed: number, sat: number) =>
    out.push({
      id: `d:lu${n++}`, part, brush: 'yejin', tone, hand: 'lu', visible: true, sat, gap: 0.1,
      intent: { path: path.map(([x, y]): V2 => [r3(LU[0] + x), r3(LU[1] + y)]), width, qi: '顺', shou: '出', speed, tempo: 0.5 },
    });
  S('干', '焦', [[0, 0], [0.7, 1.6], [0.2, 3.2], [0.8, 4.6]], [0.62, 0.55, 0.48, 0.36], 25, 0.36);
  S('干', '焦', [[0.3, 2.7], [-0.8, 3.4]], [0.3, 0.12], 20, 0.36);
  S('枝', '浓', [[0.6, 4.0], [2.0, 4.7], [3.6, 4.4], [5.2, 5.3]], [0.34, 0.28, 0.2, 0.1], 30, 0.38);
  S('梢', '浓', [[0.8, 4.6], [0.5, 6.2], [0.9, 7.6]], [0.22, 0.16, 0.08], 30, 0.38);
  S('梢', '次', [[3.0, 4.5], [3.4, 3.5], [3.9, 2.8]], [0.16, 0.12, 0.06], 30, 0.4);
  return out;
}

/** its flowers: a few, in 蛤粉, along the limb and at the top */
function luFlowers(): Dab[] {
  const at: V2[] = [[1.6, 5.0], [2.7, 4.9], [4.0, 4.8], [4.8, 5.7], [0.4, 6.1], [1.2, 7.4], [3.6, 3.1]];
  return at.map(([x, y], i) => ({
    x: r3(LU[0] + x), y: r3(LU[1] + y), long: 0.72, wide: 0.62, angle: r3(0.7 * i), sat: 0.6, t: r3(0.3 + 0.25 * i), ink: [2.0, 0],
  }));
}

// ------------------------------------------------------------------------------------------------ the body

/** the cliff's body for the film's card (body.ts): its rock and ice (r), soft over a few tenths of a mm; at night
 *  the band of light the sky leaves along the skyline (g, which the card shows by how far the night has come) */
export function bodyOf(v: Variant) {
  return (x: number, y: number): [number, number] => {
    const top = topY(x);
    return [smooth(0.15, -0.15, y - top), v === 'night' ? smooth(0.15, -0.15, y - rimTop(x)) : 0];
  };
}

// ------------------------------------------------------------------------------------------------ the plan

export interface BingyaOpts {
  /** the sky's levels over the sheet and beyond, behind the cliff too (the film's sky card) */
  film?: boolean;
}

/** the film's sky card (its mm, the sheet's): the sheet and a margin all round — wide on the moon's side, where the
 *  camera, up at the cliff's top, looks up past the sheet's corner along the moon's line (and off it to the right, the moon in the frame's upper left: painted.ts C_MOON) */
export const FILM_SKY: Box = { x0: -90, y0: -40, w: 740, h: 330 };
/** the sky's levels' box: the sheet, or the film's sky card */
const skyBox = (film: boolean): Box => (film ? FILM_SKY : { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h });

export function bingyaPlan(v: Variant = 'night', o: BingyaOpts = {}): FramePlan {
  const film = !!o.film, full = { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h };
  if (v === 'dusk') {
    const flowers = luFlowers();
    const levels: LevelPlan[] = [
      {
        id: 'lu-fen', pigment: '蛤粉', box: LU_FEN_BOX, cell: 0.05, start: 0, strokes: [],
        washes: [{ id: 'lu-hua', t0: flowers[0].t, lay: (m, g) => dabs(m, g, flowers, 0.4) }], dry: { start: 2.5, ramp: 1 }, end: 5,
      },
      { id: 'lu', box: LU_BOX, cell: 0.04, start: 0, strokes: luStrokes(), washes: [], settle: { wait: 1, ramp: 1.5, hold: 0.5 } },
      { id: 'xi', box: { x0: 100, y0: 6, w: 145, h: 166 }, cell: 0.12, start: 0, strokes: fineStrokes('dusk'), washes: [], settle: { wait: 1.5, ramp: 2, hold: 1 } },
      { id: 'ya', box: full, cell: 0.15, start: 0, strokes: rockStrokes('dusk'), washes: rockWashes('dusk'), dry: { start: 3, ramp: 2 }, bind: 2, end: 25 },
      { id: 'zhe', pigment: '赭石', box: full, cell: 0.3, start: 0, strokes: [], washes: [duskLight()], dry: { start: 3, ramp: 2 }, end: 8 },
      { id: 'qing', pigment: '花青', box: full, cell: 0.3, start: 0, strokes: [], washes: [duskShade()], dry: { start: 4, ramp: 3 }, end: 10 },
      { id: 'xia', pigment: '胭脂', box: skyBox(film), cell: 0.4, start: 0, strokes: [], washes: [duskGlow(film)], dry: { start: 4, ramp: 3 }, end: 10 },
      { id: 'tian', pigment: '花青', fine: '墨', box: skyBox(film), cell: 0.4, start: 0, strokes: [], washes: duskSky(film), dry: { start: 5, ramp: 3 }, end: 12 },
    ];
    return {
      id: 'bingya-dusk', label: '黄昏',
      caption: '开场:同一座崖,黄昏,浅绛。低日照在朝向我们的石面上(赭石),背光处与崖脚的暮霭是花青;瀑布还是水,几笔长线;石用披麻;天灰蓝,山脊上一抹胭脂,满月已升;崖顶没有梅。断桥近端一株极小的老梅,几朵蛤粉(陆游:驿外断桥边)(第一版)',
      sheet: SHEET, dur: 28, levels,
    };
  }
  const fine = fineStrokes('night');
  const levels: LevelPlan[] = [
    { id: 'xi', box: { x0: 100, y0: 6, w: 145, h: 166 }, cell: 0.12, start: 0, strokes: fine, washes: [], settle: { wait: 1.5, ramp: 2, hold: 1 } },
    { id: 'ya', box: full, cell: 0.15, start: 0, strokes: rockStrokes('night'), washes: rockWashes('night'), dry: { start: 3, ramp: 2 }, bind: 2, end: 30 },
    { id: 'qing', pigment: '花青', box: full, cell: 0.3, start: 0, strokes: [], washes: qingWashes(), dry: { start: 4, ramp: 3 }, end: 10 },
    { id: 'qing-sky', pigment: '花青', box: skyBox(film), cell: 0.4, start: 0, strokes: [], washes: [qingSky(film)], dry: { start: 4, ramp: 3 }, end: 10 },
    { id: 'tian', box: skyBox(film), cell: 0.4, start: 0, strokes: [], washes: skyWashes(film), dry: { start: 5, ramp: 3 }, end: 12 },
  ];
  return {
    id: 'bingya', label: '百丈冰', caption: '已是悬崖百丈冰:月下全崖,逆光。中轴冰瀑,冰柱留白加花青,竖向冰棱,溢过石面处挂冰;两侧石柱,雨点皴四层积墨(点小而密,成石的纹理),缝最黑,朝月的边亮;烘云托月;崖顶一个极小的墨点是梅,崖脚断桥小得几乎看不见(第四版)',
    sheet: SHEET, dur: 32, levels,
  };
}
