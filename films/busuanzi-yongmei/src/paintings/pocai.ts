// 泼彩 (films/busuanzi-yongmei/docs/DESIGN.md §4.3「光把春天画下山」; films/busuanzi-yongmei/docs/shots/v5.md: 待到山花烂漫时): on the 百丈冰 sheet, the colour
// the morning light brings down the cliff, as 张大千 poured it — not flowers dotted over the rock but colour let go
// into the wet over the ink: a few broad pours of 石青 high and 石绿 low running down the lit faces as the light's edge
// passes (the ice and the snow left), and, where each of the two dozen red petals off her flowers comes down (the
// flights layer flies them there: films/busuanzi-yongmei/src/choreo.ts), her red running into the paper — 山花烂漫 out of the
// plum's own colour. The ice not yet thawing.
// The minerals lie on the paper's face over the ink (plan.ts PIGMENT_S), so the colour glows on the dark rock. Three
// levels, laid over the 百丈冰's (the same sheet, 320 × 180 mm):
//   cai      the pours' 石青, high, 0.4 mm
//   cai-lv   the pours' 石绿, low, 0.4 mm (a mineral draws on the face only as a level's coarse part)
//   cai-hua  山花, her red: 蛤粉 (coarse, a white dot under each fleck) and 胭脂 over it (fine), 0.2 mm
//   cai-zhe  the first sun on the ice and the snow (日照冰崖): a breath of 赭石 warmed with 藤黄 on the white as the
//            light's edge comes down (on the ink it is all but lost, as it should be), 0.4 mm
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { rng } from '@runzhi/engine/paint/plum/qishou';
import { kindAt } from './bingya';
import type { LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { dabs, fbm, field, type Dab } from '@runzhi/engine/paint/frame/swath';

const SHEET = { w: 320, h: 180 };
/** above the mist at the cliff's foot (bingya.ts mist) */
const aboveMist = (x: number, y: number) => smooth(20, 50, y + 10 * (fbm(x / 22, y / 22, 304, 3) - 0.5));
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** the pours: wet colour thrown over the rock as the light comes, a few broad ones, each running down the face in
 *  long tongues, thick in them and thin between (the rock's ink showing through); their edge crisp in places (where
 *  it dried, a tide line) and in others run soft and feathered down into the wet; 石青 where it is high and bare,
 *  石绿 low (the green comes up from the valley), heavier where it pools — the one or the other (`green`). On the ink
 *  only: over the white the minerals are poster colour, over the ink they glow (so none on the ice, none down in the
 *  mist, and thin over the rock's lit, pale faces, where they would be pastel) */
function pours(at: (y: number) => number, green: boolean): WashPlan {
  // (the field asks sat, t and ink of a cell in turn: kindAt once for the three)
  let kx = NaN, ky = NaN, kk = kindAt(0, 0);
  const kind = (x: number, y: number) => {
    if (x !== kx || y !== ky) [kx, ky, kk] = [x, y, kindAt(x, y)];
    return kk;
  };
  const tongue = (x: number, y: number) => smooth(0.32, 0.62, fbm(x / 7, y / 40, 606, 3));
  return {
    id: green ? 'lv' : 'qing', t0: at(SHEET.h),
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => {
          const k = kind(x, y);
          if (k.kind !== 'rock' && k.kind !== 'snow') return 0;
          const soft = smooth(0.42, 0.62, fbm(x / 34, y / 30, 612, 2)), w = 0.008 + 0.03 * soft;
          const edge = fbm(x / 60 + 1.7, y / 34 + 0.4 * fbm(x / 20, 0.5, 607, 2), 605, 3) + 0.03 * (fbm(x / 3, y / 3, 610, 2) - 0.5)
            + 0.05 * soft * (fbm(x / 1.4, y / 5, 613, 2) - 0.5);
          const pour = smooth(0.53 - w, 0.53 + w, edge);
          return 0.85 * pour * (0.55 + 0.45 * tongue(x, y)) * (k.kind === 'snow' ? 0.2 : 1) * (1 - 0.4 * k.dark) * aboveMist(x, y);
        },
        ink: (x, y) => {
          const low = smooth(120, 35, y + 24 * (fbm(x / 40, y / 40, 602, 3) - 0.5));
          const pool = 0.5 + 1.0 * smooth(0.45, 0.8, fbm(x / 16, y / 12, 603, 3));
          return [r3((green ? 0.5 * low : 0.55 * (1 - low)) * pool * (0.5 + 0.75 * tongue(x, y)) * (0.4 + 0.75 * kind(x, y).dark)), 0];
        },
        t: (x, y) => at(y) + 0.3 * fbm(x / 12, y / 12, 604, 2),
      }),
  };
}

/** the sun on the white: the frozen fall and the snow on the ledges take a breath of warmth as the light reaches them,
 *  high up (the sun low, the ice facing it), gone by half-way down the fall — light, not paint */
function sunOnIce(at: (y: number) => number): WashPlan {
  return {
    id: 'zhe', t0: at(SHEET.h),
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => {
          const k = kindAt(x, y).kind;
          return k === 'ice' ? 0.55 : k === 'snow' ? 0.45 : 0;
        },
        ink: (x, y) => {
          const v = smooth(75, 160, y) * (0.8 + 0.4 * fbm(x / 14, y / 20, 608, 3));
          return [r3(0.016 * v), r3(0.012 * v)];
        },
        t: (x, y) => at(y) + 0.15 * fbm(x / 10, y / 10, 609, 2),
      }),
  };
}

/** where the red petals come down (the 百丈冰's mm) and how far each one's colour runs (mm): in four thickets (丛) on
 *  the rock's lit faces, well apart, six blooms to each — not dotted evenly over the cliff */
export function redLandings(): { x: number; y: number; r: number }[] {
  const r = rng(631), out: { x: number; y: number; r: number }[] = [], centres: [number, number][] = [];
  for (let tries = 0; centres.length < 4 && tries < 5000; tries++) {
    const x = 20 + 280 * r(), y = 50 + 80 * r(), k = kindAt(x, y);
    if (k.kind !== 'rock' || k.dark > 0.6 || centres.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 60)) continue;
    centres.push([x, y]);
  }
  for (const [cx, cy] of centres)
    for (let j = 0, tries = 0; j < 6 && tries < 400; tries++) {
      const a = 2 * Math.PI * r(), d = 3 + 11 * Math.sqrt(r()), x = cx + d * Math.cos(a), y = cy + 0.7 * d * Math.sin(a);
      if (kindAt(x, y).kind !== 'rock' || out.some((p) => Math.hypot(p.x - x, p.y - y) < 4)) continue;
      out.push({ x: r3(x), y: r3(y), r: r3(3 + 3 * r()) });
      j++;
    }
  return out;
}

/** her red where each petal comes down (when the i-th lands, on the levels' clock), and 山花 over all the rock the
 *  light has reached — her own red, so the mountain's flowers rhyme with hers (她在丛中笑): as a painter puts red
 *  on dark ink, each fleck a dot of 蛤粉 a little larger than it (1.2×) and 胭脂 laid over the white, crimson on the
 *  black rock. In 丛, five to thirty flecks along a ledge, a crack, the top of a rock mass, beside the snow left
 *  white, bare rock between; 0.6–3 mm, a few of 3–4; thickest high up where the light came first. Each 丛 opens just
 *  behind the light's edge, none before `from` (烂: then those the light has passed together) */
export function blooms(landsAt: (i: number) => number, at: (y: number) => number, from: number): Dab[] {
  const dots: Dab[] = [];
  const fleck = (x: number, y: number, t: number, s: number, r: () => number) => {
    const U = (a: number, b: number) => a + (b - a) * r(), ang = U(0, Math.PI), e = U(0.75, 0.95);
    // (the white under it, then the red over the white: the red's cells the wetter, so they keep both)
    dots.push({ x: r3(x), y: r3(y), long: r3(1.2 * s), wide: r3(1.2 * s * e), angle: r3(ang), sat: 0.8, t: r3(t), ink: [2.0, 0] });
    dots.push({ x: r3(x), y: r3(y), long: r3(s), wide: r3(s * e), angle: r3(ang), sat: 0.92, t: r3(t + 0.04), ink: [2.0, r3(U(2.6, 3.2))] });
  };
  const size = (r: () => number) => (r() < 0.04 ? 3 + r() : 0.6 + 2.4 * r() ** 3);
  const clump = (cx: number, cy: number, n: number, rx: number, ry: number, t0: number, spread: number, r: () => number) => {
    for (let j = 0; j < n; j++) {
      const a = 2 * Math.PI * r(), d = Math.sqrt(r()), x = cx + rx * d * Math.cos(a), y = cy + ry * d * Math.sin(a);
      if (kindAt(x, y).kind !== 'rock') continue;
      fleck(x, y, t0 + spread * r() ** 1.4, size(r), r);
    }
  };
  redLandings().forEach((p, i) => {
    const r = rng(640 + i);
    clump(p.x, p.y, 8 + Math.floor(8 * r()), 1.2 * p.r, 0.7 * p.r, landsAt(i) + 0.1, 0.5, r);
  });
  // (where a 丛 grows: rock with snow or ice just over it (a ledge, a mass's top), or a crack — the rock's darkness
  // changing fast across; not in the deep dark, above the mist at the foot; a 丛's width apart)
  const r = rng(660), centres: [number, number][] = [];
  const feature = (x: number, y: number) => {
    const k = kindAt(x, y);
    if (k.kind !== 'rock' || k.dark > 0.85) return 0;
    const over = kindAt(x, y + 2.5).kind;
    const ledge = over === 'snow' || over === 'ice' ? 1 : 0;
    const crack = Math.min(1, 4 * Math.abs(kindAt(x - 2, y).dark - kindAt(x + 2, y).dark));
    return Math.max(ledge, 0.7 * crack) * aboveMist(x, y) * (0.35 + 0.65 * smooth(40, 140, y));
  };
  for (let tries = 0; tries < 30000 && centres.length < 90; tries++) {
    const x = 4 + 312 * r(), y = 25 + 128 * r(), f = feature(x, y);
    if (f <= 0 || r() > f || centres.some(([cx, cy]) => Math.hypot(cx - x, (cy - y) * 1.4) < 14)) continue;
    centres.push([x, y]);
    const n = 5 + Math.floor(25 * r() ** 1.6 * (0.5 + 0.5 * smooth(40, 140, y)));
    clump(x, y, n, 4.5 + 5 * r(), 1.8 + 2 * r(), Math.max(from + 0.3 * r() ** 1.5, at(y) + 0.1 + 0.3 * r()), 0.3, r);
  }
  return dots;
}

/** the levels, the light's edge reaching height y (sheet mm) at at(y) on their clock (s), the i-th red petal (of
 *  redLandings()) landing at landsAt(i) (default: as the light reaches it) */
export function pocaiLevels(at: (y: number) => number, landsAt?: (i: number) => number, from = 0): LevelPlan[] {
  const lands = redLandings();
  const red = blooms(landsAt ?? ((i) => at(lands[i].y)), at, from);
  const last = Math.max(at(0), ...red.map((d) => d.t));
  const full = { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h };
  return [
    { id: 'cai-hua', pigment: '蛤粉', fine: '胭脂', box: full, cell: 0.2, start: 0, strokes: [], washes: [{ id: 'hua', t0: Math.min(...red.map((d) => d.t)), lay: (m, g) => dabs(m, g, red, 0.3) }], dry: { start: 0.15, ramp: 0.4 }, end: last + 3 },
    { id: 'cai', pigment: '石青', box: full, cell: 0.4, start: 0, strokes: [], washes: [pours(at, false)], dry: { start: 1, ramp: 2 }, end: last + 4 },
    { id: 'cai-lv', pigment: '石绿', box: full, cell: 0.4, start: 0, strokes: [], washes: [pours(at, true)], dry: { start: 1, ramp: 2 }, end: last + 4 },
    { id: 'cai-zhe', pigment: '赭石', fine: '藤黄', box: full, cell: 0.4, start: 0, strokes: [], washes: [sunOnIce(at)], dry: { start: 1, ramp: 2 }, end: last + 4 },
  ];
}
