// 月 (films/busuanzi-yongmei/docs/paint/moon.md; films/busuanzi-yongmei/docs/shots/v5.md §3「月亮的线」, §6): the full moon seen close — the card that takes
// over from the 百丈冰's sky (bingya.ts, by4) when the dolly zoom of 只把春来报 swells the moon behind the plum from a
// tenth of the frame's height to six tenths, beyond where that sky's 0.4 mm cells can hold it.
// A small sheet with the moon at its middle, painted at MOON_SCALE times the 百丈冰's scale: laid on the sky card over
// MOON_RECT (the 百丈冰's mm) its disk is the 百丈冰's (MOON, MOON_R), and its cells, 0.4 mm of its own sheet as the
// 百丈冰's sky's are of that one (the same ink, the same paper, step for step), are 1/16 of theirs: the disk is 760
// cells across, a cell to a pixel when it fills seven tenths of a 1080-line frame. 3 : 2, not square: the frames it is
// for are 16 : 9 with the moon in their middle (the moon's line runs through the plum the camera holds centred), and
// at the poster frame (the disk six tenths of the frame's height) it covers the frame with 8 mm of the 百丈冰's to
// spare all round.
// Its levels, to be shown or crossfaded by the film (each its own sim; their ink adds as dry layers' does):
//   night  tian      烘云托月: the 百丈冰's night sky (bingya.ts NIGHT_SKY), the same fields laid at this scale —
//                    grey, streaked, the disk left as paper, its edge crisp and drawn by the clouds against it (one
//                    across its lower third); the cloud banks run in wet
//          qing-sky  花青, a breath over it, off the moon (0.8 mm cells: a stain, no grain to speak of)
//   dawn   xiao      the western sky at sunrise, 花青 with a little 墨 in its fine part: pale, a little deeper upward,
//                    uneven, faint traces of cloud, the earth's shadow a breath bluer along the bottom; the night's
//                    cloud banks still there, faint grey
//          xiao-xia  the band of rose above the earth's shadow (the Belt of Venus): a breath of 胭脂 warmed with
//                    赭石, low, through the lower part of the frame and fading up behind the disk (the disk left)
//   set    xiao-luo, xiao-xia-luo   the same two without the disk: the moon set into the morning (the film
//                    crossfades to them before it pulls back)
//   either yue       the faintest 淡墨 inside the disk, the maria, in the fine part only (optional: traditional
//                    painting leaves the moon plain)
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { MOON, MOON_R, NIGHT_SKY } from './bingya';
import type { Box, FramePlan, LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { fbm, field, type V2 } from '@runzhi/engine/paint/frame/swath';

/** this sheet's mm per the 百丈冰's mm */
export const MOON_SCALE = 16;
/** the sheet (its mm), the moon at its middle: 72 × 48 mm of the 百丈冰's */
export const MOON_SHEET = { w: 1152, h: 768 };
/** where the sheet lies on the 百丈冰's sheet (its mm, y up): laid there, its disk is the 百丈冰's moon */
export const MOON_RECT: Box = {
  x0: MOON[0] - MOON_SHEET.w / 2 / MOON_SCALE,
  y0: MOON[1] - MOON_SHEET.h / 2 / MOON_SCALE,
  w: MOON_SHEET.w / MOON_SCALE,
  h: MOON_SHEET.h / MOON_SCALE,
};
/** the moon on this sheet: its middle and radius (this sheet's mm) */
export const MOON_AT: V2 = [MOON_SHEET.w / 2, MOON_SHEET.h / 2];
export const MOON_DISK = MOON_R * MOON_SCALE;

export type MoonLevelId = 'yue' | 'tian' | 'xiao' | 'qing-sky' | 'xiao-xia' | 'xiao-luo' | 'xiao-xia-luo';
/** which levels are which moment's */
export const MOON_NIGHT: MoonLevelId[] = ['tian', 'qing-sky'];
export const MOON_DAWN: MoonLevelId[] = ['xiao', 'xiao-xia'];
export const MOON_SET: MoonLevelId[] = ['xiao-luo', 'xiao-xia-luo'];

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** a sheet's place on the 百丈冰's sheet (mm): this one's, or the 百丈冰's own (the film's sky card) */
type At = (x: number, y: number) => V2;
const by4: At = (x, y) => [MOON[0] + (x - MOON_AT[0]) / MOON_SCALE, MOON[1] + (y - MOON_AT[1]) / MOON_SCALE];
const same: At = (x, y) => [x, y];
/** a field of the 百丈冰's place, read at this sheet's (or at another's, through its `at`) */
const on = <T>(f: (x: number, y: number) => T, at: At = by4) => (x: number, y: number) => {
  const [u, v] = at(x, y);
  return f(u, v);
};
/** distance from the moon's middle, in the 百丈冰's mm */
const dm = (x: number, y: number) => Math.hypot(x - MOON_AT[0], y - MOON_AT[1]) / MOON_SCALE;

// ------------------------------------------------------------------------------------------------ night

/** the 百丈冰's night sky over this sheet (bingya.ts NIGHT_SKY; the film's sky card: sky everywhere) — its cloud banks
 *  where they lie there but few, soft and pale: seen this close (the plum's frame, 犹有花枝俏) the 百丈冰's banks,
 *  even softened, were rows of flat grey blots */
function nightWashes(): WashPlan[] {
  const { sky, clouds, moonCloud } = NIGHT_SKY;
  const dMoon = (x: number, y: number) => Math.hypot(x - MOON[0], y - MOON[1]);
  // (the two clouds against the moon as they are: they are what this sheet is seen for)
  const soft = (x: number, y: number) => Math.max(0.6 * smooth(0.52, 0.86, clouds.bank(x, y)) * smooth(MOON_R + 7, MOON_R + 26, dMoon(x, y)), 0.8 * moonCloud(x, y));
  const pale = (x: number, y: number): V2 => {
    const [c, f] = clouds.ink(x, y), k = 0.55 + 0.45 * smooth(0, 0.3, moonCloud(x, y));
    return [k * c, k * f];
  };
  return [
    { id: 'sky', t0: 0.3, lay: (m, g) => field(m, g, { sat: on(sky.sat), ink: on(sky.ink), t: on(sky.t) }) },
    { id: 'clouds', t0: 1.6, lay: (m, g) => field(m, g, { sat: on(soft), ink: on(pale), t: on(clouds.t) }) },
  ];
}

function nightQing(): WashPlan {
  const q = NIGHT_SKY.qing;
  return { id: 'qing-sky', t0: 0.3, lay: (m, g) => field(m, g, { sat: on(q.sat), ink: on(q.ink), t: on(q.t) }) };
}

// ------------------------------------------------------------------------------------------------ dawn

/** the dawn's height in the 百丈冰's mm (y up): the earth's shadow below SHADOW, the band of rose over it up to about
 *  the moon's middle; the poster frame (the disk six tenths of its height) spans the moon's middle ± 16 */
const SHADOW = 129;
/** the disk left at dawn: the night's edge (crisp, a hair uneven); `moon` false: the sky without it, the moon set.
 *  `film`: the film's crescent (bingya.ts), soft-edged, not a disk cut out of the grey */
const dawnEdge = (moon: boolean, film = false) => (!moon ? () => 1 : film ? NIGHT_SKY.crescentEdge : NIGHT_SKY.moonEdge);
const dMoon = (u: number, v: number) => Math.hypot(u - MOON[0], v - MOON[1]);

/** (the film's dawn) 烘云托月: the sky round the disk a little deeper, broadly, out to some twenty mm past its edge —
 *  the moon given by the sky round it, paler than it, not by its own light */
const tuoYue = (u: number, v: number) => {
  const d = dMoon(u, v) - MOON_R;
  return d <= 0 ? 1 : Math.exp(-((d / 13) ** 2)) * (0.85 + 0.3 * fbm(u / 9, v / 9, 642, 2));
};

/** (the film's dawn) the sky laid in three broad passes of a flat brush, right to left and a little aslant — each its
 *  own load (heavier where the brush came down, drier as it ran on: its hairs part into streaks along its way, 飞白 at
 *  its tail), its edges a little ragged and darker where its water stopped; the passes overlapping, the strokes seen.
 *  Each: its middle's height over the moon's (mm), its slope, its half-width (mm), where it came down (mm right of the
 *  moon), its seed */
const PASSES: [number, number, number, number, number][] = [
  [13, -0.06, 8, 70, 651],
  [-1, 0.04, 9, 55, 652],
  [-15, -0.03, 8, 80, 653],
];
function passes(u: number, v: number): number {
  let ink = 0;
  for (const [y0, k, hw, from, seed] of PASSES) {
    const x = u - MOON[0], line = MOON[1] + y0 + k * x + 2.2 * (fbm(x / 45, 0.3, seed, 3) - 0.5);
    const s = (v - line) / hw + 0.18 * (fbm(x / 7, v / 3, seed + 1, 3) - 0.5);
    if (Math.abs(s) >= 1) continue;
    // (how far the brush has run from where it came down, and how much it still carries)
    const run = Math.max(0, from - x), load = Math.exp(-run / 140);
    const hair = fbm(x / 30, v / 0.45, seed + 2, 3);
    const dry = smooth(0.62 - 0.5 * load, 0.8 - 0.4 * load, hair);
    const body = smooth(1, 0.82, Math.abs(s)) * (0.55 + 0.45 * load) * (0.45 + 0.55 * (1 - dry));
    const rim = Math.exp(-(((Math.abs(s) - 0.86) / 0.06) ** 2)) * (0.5 + 0.5 * fbm(x / 4, seed, seed + 3, 2));
    ink += 0.016 * body + 0.007 * rim;
  }
  return ink;
}

/** the pale western sky: 花青 (coarse) with a little 墨 (fine) — a little deeper upward, a breath bluer and greyer in
 *  the earth's shadow along the bottom; laid unevenly (its depth rising and falling over the sheet, faint long traces
 *  of cloud lying across it: a flat two-colour ramp read as a screen's gradient, not a wash); no paler round the
 *  moon (a halo read as a lamp); the night's banks, faint */
function dawnWashes(at: At = by4, moon = true, film = false): WashPlan[] {
  const edge = dawnEdge(moon, film);
  return [
    {
      id: 'xiao', t0: 0.3,
      lay: (m, g) =>
        field(m, g, {
          sat: on((u, v) => 0.7 * edge(u, v), at),
          ink: on((u, v) => {
            // (the film's: the ramp upward slight — the depth is the passes' and the 烘托's, not a gradient's)
            const up = film ? 0.9 + 0.15 * smooth(140, 185, v) : 0.8 + 0.4 * smooth(140, 185, v);
            const shadow = smooth(SHADOW + 3, SHADOW - 7, v + 2.5 * (fbm(u / 30, v / 6, 611, 3) - 0.5));
            const n = 0.68 + 0.64 * fbm(u / 22, v / 16, 612, 3);
            const trace = smooth(0.5, 0.78, fbm(u / 55 + v / 200, v / 4.5, 615, 4));
            const k = film && moon ? 1 + 0.5 * tuoYue(u, v) : 1, p = film ? passes(u, v) : 0;
            return [r4(k * (0.042 * up * n + 0.02 * shadow + 0.024 * trace) + 0.8 * p), r4(k * (0.04 * up * n + 0.06 * shadow + 0.012 * trace) + 0.5 * p)];
          }, at),
          t: on((u, v) => Math.max(0.3, 0.3 + (185 - v) / 90 + u / 600), at),
        }),
    },
    {
      id: 'xiao-yun', t0: 1.6,
      lay: (m, g) =>
        field(m, g, {
          sat: on((u, v) => 0.8 * NIGHT_SKY.clouds.sat(u, v) * edge(u, v), at),
          // (the two clouds against the moon a little deeper: the disk's edge still drawn by them)
          ink: on((u, v) => {
            const k = (0.8 + 0.4 * fbm(u / 9, v / 9, 451, 3)) * (1 + 0.8 * smooth(0, 0.3, NIGHT_SKY.moonCloud(u, v)));
            return [r4(0.012 * k), r4(0.05 * k)];
          }, at),
          t: on((u) => Math.max(1.6, 1.6 + u / 300), at),
        }),
    },
  ];
}

/** the top of the rose band's levels (the 百丈冰's mm): its wash let die out under it */
const XIA_TOP = MOON[1] + 28;

/** the clouds the rose lies on, along the horizon (the 百丈冰's mm, across the film's sky card): from, to (u) and how
 *  far up or down from the rest (mm) — long and short by turns, the gaps between them uneven */
const XIA_CLOUDS: [number, number, number][] = [
  [-100, -30, 2], [-5, 95, -3], [125, 180, 5], [205, 300, -2], [338, 395, 6], [418, 530, -4], [565, 660, 2],
];
/** how much of a cloud is at u (0 in a gap, 1 along its body: its ends soft and ragged) and its height there */
function xiaCloud(u: number): [number, number] {
  const wob = 9 * (fbm(u / 14, 6.3, 641, 2) - 0.5);
  let on = 0, dy = 0;
  for (const [a, b, h] of XIA_CLOUDS) {
    const w = smooth(a - 4, a + 14, u + wob) * smooth(b + 4, b - 14, u + wob);
    if (w > on) [on, dy] = [w, h];
  }
  return [on, dy];
}

/** the rose band over the earth's shadow: 胭脂 (coarse) warmed with 赭石 (fine), lying along the horizon with a
 *  slow wander, strongest a little over the shadow and fading up through the disk's height, laid unevenly; the disk
 *  left (or not: the moon set) */
function dawnRose(at: At = by4, moon = true, film = false): WashPlan {
  const edge = dawnEdge(moon, film);
  // (a stroke of 横染 into wet paper, run out: its foot and its top each wandering on their own by several mm along
  // the sky, it broad here and narrow there, its edges soft by different amounts — and the water let out past the
  // pigment (`wide`) so that it spreads into it. Laid as an even band with a wobble of a few mm and streaked along,
  // it read as a stripe across the sky)
  // (and not one band right across: laid on a few clouds lying along the horizon (XIA_CLOUDS), each its own height
  // and length, thinning to its ends, the sky between them left — one rose stripe the frame's width read as a
  // ribbon, however broken up within)
  const rim = (u: number, s: number) => {
    const [on, dy] = xiaCloud(u);
    const lo = SHADOW - 1 + dy + 8 * (fbm(u / 70, 1.3, 625, 3) - 0.5) + 3 * (fbm(u / 17, 2.1, 626, 2) - 0.5);
    const hi = lo + (0.35 + 0.65 * Math.sqrt(on)) * (14 + 22 * (fbm(u / 85, 3.7, 627, 3) - 0.35) + 4 * (fbm(u / 21, 4.2, 628, 2) - 0.5));
    const soft = s * (2.5 + 5 * fbm(u / 40, 5.5, 629, 2));
    return [lo, Math.max(hi, lo + 4), soft, on];
  };
  const band = (u: number, v: number) => {
    const [lo, hi, soft, on] = rim(u, 1);
    return on * smooth(lo - soft, lo + soft, v) * smooth(hi + 1.6 * soft, hi - 1.6 * soft, v) * smooth(XIA_TOP, XIA_TOP - 8, v);
  };
  const wide = (u: number, v: number) => {
    const [lo, hi, soft, on] = rim(u, 1.8);
    return Math.min(1, 1.6 * on) * smooth(lo - 2 * soft, lo, v) * smooth(hi + 2.5 * soft, hi, v) * smooth(XIA_TOP, XIA_TOP - 4, v);
  };
  // (the film's: the disk itself a breath of 赭石 and less of 胭脂 — the paper's warm white, not a lamp's)
  const disk = (u: number, v: number) => (film && moon ? 1 - edge(u, v) : 0);
  return {
    id: 'xiao-xia', t0: 0.6,
    lay: (m, g) =>
      field(m, g, {
        sat: on((u, v) => Math.max(0.6 * edge(u, v) * smooth(0, 0.3, wide(u, v)), 0.35 * disk(u, v)), at),
        ink: on((u, v) => {
          // deeper and paler in broad patches along it (a little longer than high), not in streaks
          const b = band(u, v) * (0.3 + 1.4 * smooth(0.28, 0.72, fbm(u / 34, v / 13, 622, 3))) * (0.75 + 0.5 * fbm(u / 12, v / 8, 623, 3));
          const k = disk(u, v) * (0.85 + 0.3 * fbm(u / 4, v / 4, 624, 2));
          return [r4(0.03 * b + 0.003 * k), r4(0.014 * b + 0.016 * k)];
        }, at),
        t: on((u, v) => Math.max(0.6, 0.6 + (185 - v) / 120 + u / 800), at),
      }),
  };
}

// ------------------------------------------------------------------------------------------------ the maria

/** the maria as the eye sees them, north up (the disk's radii; x to the right, y up): middle, half-axes, turn (rad),
 *  how dark */
const MARIA: [number, number, number, number, number, number][] = [
  [-0.26, 0.4, 0.33, 0.26, 0.3, 0.95], //   Imbrium
  [0.2, 0.4, 0.19, 0.18, 0.0, 0.9], //      Serenitatis
  [0.34, 0.1, 0.25, 0.2, -0.4, 0.95], //    Tranquillitatis
  [0.68, 0.3, 0.13, 0.11, 0.3, 1.0], //     Crisium
  [0.58, -0.14, 0.13, 0.2, 0.2, 0.8], //    Fecunditatis
  [0.38, -0.32, 0.11, 0.1, 0.0, 0.75], //   Nectaris
  [-0.58, 0.02, 0.27, 0.55, 0.15, 0.85], // Procellarum
  [-0.2, -0.36, 0.23, 0.16, 0.2, 0.8], //   Nubium
  [-0.5, -0.44, 0.11, 0.11, 0.0, 0.85], //  Humorum
  [0.0, 0.2, 0.14, 0.1, 0.3, 0.8], //       Vaporum, Insularum's edge
  [0.0, 0.74, 0.55, 0.08, 0.05, 0.6], //    Frigoris
];
/** the setting moon low in the west-north-west: its north turned toward the north, to the right (rad) */
const MOON_TURN = -0.65;

/** how much mare at a place of the disk (its radii): the maria soft and run together (where two meet, more), their
 *  edges ragged; the whole a little uneven */
function mare(px: number, py: number) {
  const c = Math.cos(-MOON_TURN), s = Math.sin(-MOON_TURN);
  const x = c * px - s * py, y = s * px + c * py;
  const rag = 0.8 + 0.4 * fbm(5 * x + 7, 5 * y, 631, 4);
  let clear = 1;
  for (const [mx, my, ax, ay, t, k] of MARIA) {
    const ct = Math.cos(t), st = Math.sin(t), dx = x - mx, dy = y - my;
    const r = Math.hypot((ct * dx + st * dy) / ax, (-st * dx + ct * dy) / ay) * rag;
    clear *= 1 - k * smooth(1.15, 0.7, r);
  }
  return (1 - clear) * (0.85 + 0.3 * fbm(2.5 * x, 2.5 * y, 633, 3));
}

/** the faintest 淡墨 on the disk: water over all of it but its rim (so no edge dries anywhere but there, where there is
 *  no ink), the ink only in the maria, mottled */
function mariaWash(): WashPlan {
  return {
    id: 'yue', t0: 0.5,
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => 0.5 * smooth(0.97, 0.9, dm(x, y) / MOON_R),
        ink: (x, y) => {
          const px = (x - MOON_AT[0]) / MOON_DISK, py = (y - MOON_AT[1]) / MOON_DISK;
          const a = mare(px, py);
          // in the fine part only: a stain, smooth (the soot's coarse part clumps into spots this pale)
          return [0, r4(0.045 * a)];
        },
        t: (x, y) => 0.5 + (MOON_AT[1] + MOON_DISK - y) / 400,
      }),
  };
}

// ------------------------------------------------------------------------------------------------ the plan

const full: Box = { x0: 0, y0: 0, w: MOON_SHEET.w, h: MOON_SHEET.h };
/** the disk and a margin */
const diskBox: Box = { x0: MOON_AT[0] - MOON_DISK - 8, y0: MOON_AT[1] - MOON_DISK - 8, w: 2 * MOON_DISK + 16, h: 2 * MOON_DISK + 16 };
/** the rose band's part of the sheet (below the moon's middle and a little over) */
const xiaBox: Box = { x0: 0, y0: 0, w: MOON_SHEET.w, h: MOON_AT[1] + (XIA_TOP - MOON[1]) * MOON_SCALE };

/** ... over the whole disk (the film's: its breath of 赭石) */
const xiaDiskBox: Box = { x0: 0, y0: 0, w: MOON_SHEET.w, h: MOON_AT[1] + Math.max(MOON_R + 1, XIA_TOP - MOON[1]) * MOON_SCALE };

/** `film`: the film's dawn (the disk softer and tinted, the sky round it deeper, laid in broad passes) */
export function moonLevels(film = false): Record<MoonLevelId, LevelPlan> {
  return {
    yue: { id: 'yue', box: diskBox, cell: 0.4, start: 0, strokes: [], washes: [mariaWash()], dry: { start: 4, ramp: 3 }, end: 10 },
    tian: { id: 'tian', box: full, cell: 0.4, start: 0, strokes: [], washes: nightWashes(), dry: { start: 5, ramp: 3 }, end: 12 },
    xiao: { id: 'xiao', pigment: '花青', fine: '墨', box: full, cell: 0.4, start: 0, strokes: [], washes: dawnWashes(by4, true, film), dry: { start: 5, ramp: 3 }, end: 12 },
    'qing-sky': { id: 'qing-sky', pigment: '花青', box: full, cell: 0.8, start: 0, strokes: [], washes: [nightQing()], dry: { start: 4, ramp: 3 }, end: 10 },
    'xiao-xia': { id: 'xiao-xia', pigment: '胭脂', fine: '赭石', box: film ? xiaDiskBox : xiaBox, cell: 0.8, start: 0, strokes: [], washes: [dawnRose(by4, true, film)], dry: { start: 4, ramp: 3 }, end: 10 },
    'xiao-luo': { id: 'xiao-luo', pigment: '花青', fine: '墨', box: full, cell: 0.4, start: 0, strokes: [], washes: dawnWashes(by4, false, film), dry: { start: 5, ramp: 3 }, end: 12 },
    'xiao-xia-luo': { id: 'xiao-xia-luo', pigment: '胭脂', fine: '赭石', box: xiaBox, cell: 0.8, start: 0, strokes: [], washes: [dawnRose(by4, false)], dry: { start: 4, ramp: 3 }, end: 10 },
  };
}

const ORDER: MoonLevelId[] = ['yue', 'tian', 'xiao', 'xiao-luo', 'qing-sky', 'xiao-xia', 'xiao-xia-luo'];

/** the dawn over the film's sky card (the 百丈冰's mm, over `box`): the same fields as this sheet's, at the 百丈冰's
 *  scale and with its cells (as its night sky's), so that where the camera sees past this sheet the sky around it is
 *  the same dawn; the rose band's part below the moon's middle and a little over; and both again with the moon set */
export function dawnSkyLevels(box: Box, film = false): LevelPlan[] {
  const xia: Box = { ...box, h: Math.max(MOON[1] + MOON_R + 1, XIA_TOP) - box.y0 };
  return [
    { id: 'xiao', pigment: '花青', fine: '墨', box, cell: 0.4, start: 0, strokes: [], washes: dawnWashes(same, true, film), dry: { start: 5, ramp: 3 }, end: 12 },
    { id: 'xiao-xia', pigment: '胭脂', fine: '赭石', box: xia, cell: 0.8, start: 0, strokes: [], washes: [dawnRose(same, true, film)], dry: { start: 4, ramp: 3 }, end: 10 },
    { id: 'xiao-luo', pigment: '花青', fine: '墨', box, cell: 0.4, start: 0, strokes: [], washes: dawnWashes(same, false, film), dry: { start: 5, ramp: 3 }, end: 12 },
    { id: 'xiao-xia-luo', pigment: '胭脂', fine: '赭石', box: xia, cell: 0.8, start: 0, strokes: [], washes: [dawnRose(same, false)], dry: { start: 4, ramp: 3 }, end: 10 },
  ];
}

export interface MoonOpts {
  /** the levels to paint (default all: the film shows them by opacity — night, dawn, the maria or not) */
  levels?: MoonLevelId[];
  /** the plan's id and label (the lab shows each moment as its own painting) */
  id?: string;
  label?: string;
  /** the film's dawn (moonLevels) */
  film?: boolean;
}

export function moonPlan(o: MoonOpts = {}): FramePlan {
  const all = moonLevels(o.film), want = new Set(o.levels ?? ORDER);
  const levels = ORDER.filter((k) => want.has(k)).map((k) => all[k]);
  return {
    id: o.id ?? 'moon', label: o.label ?? '月',
    caption: `高清的月:百丈冰的满月放大 ${MOON_SCALE} 倍画在一张小纸上(盘径 ${2 * MOON_DISK} mm,格 0.4 mm);层:${levels.map((l) => l.id).join('、')}`,
    sheet: MOON_SHEET, dur: 14, levels,
  };
}
