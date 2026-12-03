// 弹粉 (films/busuanzi-yongmei/docs/shots/v5.md §5, films/busuanzi-yongmei/docs/paint/flights.md): the marks the film's flying things are drawn with, painted
// once with the film's own ink, brush and paper and baked (baked.ts) — the level's end state is the atlas the
// renderer (films/busuanzi-yongmei/src/flights.ts) samples. No circle in it is drawn by a program: each tile is what a drop of
// 蛤粉 or a stroke of the brush left.
//
// Two levels, each a grid of square tiles of 128 cells, the tile's mark at its middle:
//   dian  弹粉, 0.05 mm (6.4 mm tiles): the white flicked from a loaded brush. Row 0, 点: small drops laid on, thick
//         paste, little water — crisp dots, some with a speck beside them. Row 1, 溅: drops striking the paper
//         (media/ink.ts impacts): a splash, its fingers pinching off beads that stay as satellite dots (splash.ts),
//         some aslant. Row 2, 洇: big wet drops of thin powder, spreading and drying with a water mark (the tide
//         line, the sim's solute, which shows in the fine part: a faint rim).
//   ban   瓣, 0.08 mm (10.24 mm tiles): a petal each, as the white plum by the bridge is painted (oldplum.ts 'fen'):
//         白云 on its side, one dab of 蛤粉 the petal's shape; once dry, its edge drawn round in 淡墨 with 叶筋(细),
//         open where it broke off. Row 1, the red: the same white, and while it is damp a drop of 胭脂 put in at
//         its claw (撞粉; ?lab=petal) — carried as the level's fine part, which the renderer takes as 胭脂 for this
//         row (and some with a faint 胭脂 rim, 胭脂勾).
// A third level, `di`, a grey wash under them, is only there so ?lab=frame shows the white (蛤粉 is invisible on
// white paper); the renderer takes only dian and ban.
//
// Every tile's petal points up the tile (+y), its middle at the tile's middle; a drop's main stain is at the middle.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { Drop } from '@runzhi/engine/media/ink';
import type { IntentJson, PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { FramePlan, LevelPlan } from '@runzhi/engine/paint/frame/plan';
import { field } from '@runzhi/engine/paint/frame/swath';

type V2 = [number, number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** cells a tile is across */
export const TILE_CELLS = 128;
/** the tile families: which level, which row; the mark's nominal size on its sheet (mm: a drop's main stain
 *  across, a petal's length) — the renderer scales a tile so this is the mark's size */
export const FAMILY = {
  dot: { level: 'dian', row: 0, mm: 1.0 },
  drop: { level: 'dian', row: 1, mm: 2.6 },
  blot: { level: 'dian', row: 2, mm: 3.0 },
  petal: { level: 'ban', row: 0, mm: 5.2 },
  red: { level: 'ban', row: 1, mm: 5.2 },
} as const;
export type Family = keyof typeof FAMILY;
/** each level's cell (mm), tiles across and up, where it lies on the plan's sheet (mm) */
export const ATLAS = {
  dian: { cell: 0.05, cols: 8, rows: 3, x0: 2, y0: 2 },
  ban: { cell: 0.08, cols: 8, rows: 2, x0: 2, y0: 24 },
} as const;
export const VARIANTS = 8;

const tileMm = (l: keyof typeof ATLAS) => TILE_CELLS * ATLAS[l].cell;
/** a tile's middle on the sheet (mm) */
export function tileAt(f: Family, k: number): V2 {
  const F = FAMILY[f], A = ATLAS[F.level], s = tileMm(F.level);
  return [A.x0 + (k + 0.5) * s, A.y0 + (F.row + 0.5) * s];
}

// ------------------------------------------------------------------------------------------------ 弹粉

/** the drops: dots laid on (thick: little water, much white), impacts that splash, big wet blots of thin white */
function drops(): Drop[] {
  const r = rng(20261020);
  const U = (a: number, b: number) => a + (b - a) * r();
  const out: Drop[] = [];
  let seed = 7001;
  for (let k = 0; k < VARIANTS; k++) {
    const [x, y] = tileAt('dot', k), t = 0.1 + 0.015 * k;
    out.push({ pos: [r3(x + U(-0.05, 0.05)), r3(y + U(-0.05, 0.05))], radius: r3(U(0.36, 0.52)), water: r3(U(1.0, 1.5)), inkC: 2.6, inkF: 0, t, dur: 0.05, seed: seed++ });
    // a speck or two beside it, as a flick throws (none on some)
    const n = k % 3;
    for (let j = 0; j < n; j++) {
      const a = U(0, 2 * Math.PI), d = U(0.75, 1.4);
      out.push({ pos: [r3(x + d * Math.cos(a)), r3(y + d * Math.sin(a))], radius: r3(U(0.1, 0.17)), water: 0.9, inkC: 2.6, inkF: 0, t: t + 0.01, dur: 0.03, seed: seed++ });
    }
  }
  for (let k = 0; k < VARIANTS; k++) {
    const [x, y] = tileAt('drop', k);
    // R 0.3–0.42 mm at 4.5–6.5 m/s: splashing (fingering ≈ 1), its stain about 2.4–3.2 mm across
    out.push({
      pos: [r3(x), r3(y)], R: r3(U(0.3, 0.42)), vel: r3(U(4.5, 6.5)), inkC: 2.2, inkF: 0, t: 0.15 + 0.015 * k, seed: seed++,
      ...(k % 3 === 1 ? { oblique: r3(U(1.2, 1.5) * (k % 2 ? 1 : -1)) } : {}),
    });
  }
  for (let k = 0; k < VARIANTS; k++) {
    const [x, y] = tileAt('blot', k), t = 0.2 + 0.015 * k;
    out.push({ pos: [r3(x), r3(y)], radius: r3(U(0.8, 1.0)), water: r3(U(3.5, 4.5)), inkC: 0.6, inkF: 0, t, dur: 0.08, seed: seed++ });
    // two or three smaller run into it (a flick's drops landing together): the blot lobed, never round
    const n = 2 + (k % 2), a0 = U(0, 2 * Math.PI);
    for (let j = 0; j < n; j++) {
      const a = a0 + (2 * Math.PI * (j + U(-0.2, 0.2))) / n, d = U(0.55, 0.95);
      out.push({ pos: [r3(x + d * Math.cos(a)), r3(y + d * Math.sin(a))], radius: r3(U(0.35, 0.6)), water: 3.5, inkC: 0.6, inkF: 0, t: t + 0.02 + 0.01 * j, dur: 0.06, seed: seed++ });
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ 瓣

/** a plum petal's outline (Prunus mume: round to broadly obovate, narrowing to a short claw), length L, tip up,
 *  around its middle: `wr` its breadth over the round one's, `asym` a lean of the tip sideways, `notch` a nick in
 *  the tip's edge (0 none) */
export function petalShape(L: number, wr: number, asym: number, notch: number, n = 40): V2[] {
  const C = 0.56 * L, R = 0.47 * L;
  const raw: V2[] = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    const s = Math.sin(a), c = Math.cos(a);
    // obovate: broad above, narrowing smoothly into the claw below; the tip a little flattened
    const w = Math.max(0, -s) ** 2;
    const nick = 1 - notch * Math.exp(-(((a - Math.PI / 2) / 0.22) ** 2));
    const y = C + R * s * (1 + 0.12 * w) * (s > 0 ? 1 - 0.08 * s ** 6 : 1) * nick;
    return [R * c * (1 - 0.5 * w) * (1 + 0.08 * Math.max(s, 0)) * wr * nick + asym * (y / L - 0.5) * L, y];
  });
  // around its middle (the mean of its outline)
  const mx = raw.reduce((q, p) => q + p[0], 0) / n, my = raw.reduce((q, p) => q + p[1], 0) / n;
  return raw.map(([x, y]) => [x - mx, y - my]);
}

/** how far below its path 白云 on its side lays its belly here (mm; seen on the atlas, 2026-10-20) */
const BELLY = 0.9;

/** a dab of 蛤粉 filling a petal seen as `poly` (around its middle, put at c): oldplum.ts fillDab's — 白云 on its
 *  side, the tuft along the petal's long way, moved a little across it (a little wider, to fill the line) */
function fillDab(poly: V2[], c: V2, speed: number): IntentJson {
  const n = poly.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of poly) {
    sxx += (x * x) / n;
    sxy += (x * y) / n;
    syy += (y * y) / n;
  }
  const m = (sxx + syy) / 2, q = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy), th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const a = Math.sqrt(2 * (m + q)), b = Math.sqrt(2 * Math.max(m - q, 0));
  const w = 1.7 * a, h = Math.max(0.1, (1.7 * b - 1.7) / 2), e: V2 = [-Math.sin(th), Math.cos(th)];
  const o: V2 = [c[0], c[1] + BELLY];
  return {
    path: [[r3(o[0] - h * e[0]), r3(o[1] - h * e[1])], [r3(o[0]), r3(o[1])], [r3(o[0] + h * e[0]), r3(o[1] + h * e[1])]],
    width: [r3(0.9 * w), r3(w), r3(0.9 * w)], feng: '侧', qi: '顺', shou: '提', speed, tempo: 0.5,
  };
}

/** what the brush carries on the 蛤粉 level: the white as its coarse part (oldplum.ts FEN); the lines' ink as its fine */
const FEN = { inkC: 2.0, inkF: 0 };
/** the level dries from here (s), the lines go over it after */
const BAN_DRY = 4;
/** the drops of a petal's 圈 this far apart along it (mm) */
const RIM_STEP = 0.12;

function petals(): { strokes: PlanStroke[]; drops: Drop[] } {
  const r = rng(5281);
  const U = (a: number, b: number) => a + (b - a) * r();
  const strokes: PlanStroke[] = [];
  const dr: Drop[] = [];
  const L = FAMILY.petal.mm;
  for (const fam of ['petal', 'red'] as const) {
    for (let k = 0; k < VARIANTS; k++) {
      const poly = petalShape(L, U(0.88, 1.1), U(-0.12, 0.12), k % 4 === 3 ? U(0.06, 0.12) : 0);
      const c = tileAt(fam, k), id = `tf-${fam}${k}`;
      strokes.push({
        id: `${id}-fen`, part: '点瓣', brush: 'baiyun', tone: '淡', ink: FEN, sat: 0.4, visible: true, hand: `tf-fen-${k}`, gap: 0.1,
        ...(fam === 'red' ? { after: 0.8 } : {}), intent: fillDab(poly, c, 14),
      });
      // the edge (圈花, as oldplum.ts's flowers): 浓墨 round from the claw on one side to the claw on the other,
      // swelling and thinning as a 叶筋 line does, broken once on the way, open at the claw. Laid as a close row of
      // small drops of ink rather than a brush's stroke: a 叶筋 line round the petal at this cell laid its ink on only
      // part of its run (seen on the atlas, 2026-10-20), short strokes only a dab each
      const red = fam === 'red';
      // 双勾: two strokes from the claw up either side to the tip, each thin at the claw, swelling along its side
      // and thinning to the tip, meeting there with a hairline gap or a slight overlap; the claw open. One side the
      // heavier (the shadow side; 次墨 with an accent), the other 淡 — and on some the lit side mostly lost (虚实).
      // Laid as rows of small drops of ink (a 叶筋 stroke round half a petal laid ink on only part of its run here)
      const n = poly.length, claw0 = 2.5 + (k % 3) * 0.5, tipAt = n / 2 + U(-2.5, 2.5);
      const heavy = k % 2 === 0 ? 1 : -1, lost = k % 3 === 2;
      let per = 0;
      for (let q = 0; q < n; q++) per += Math.hypot(poly[(q + 1) % n][0] - poly[q][0], poly[(q + 1) % n][1] - poly[q][1]);
      const accent = U(0.35, 0.6);
      for (const side of [1, -1]) {
        const hv = side === heavy;
        // where it stops short of (gap) or runs past (overlap) the tip, in outline steps
        const end = tipAt + side * (hv ? U(-0.3, 0.5) : U(-1.2, -0.4)) * (side > 0 ? 1 : 1);
        const from = side > 0 ? claw0 : n - claw0, to = side > 0 ? end : end;
        const len = Math.abs(to - from), reach = lost && !hv ? U(0.35, 0.55) : 1;
        const m = Math.round((per * len) / n / RIM_STEP * reach);
        const ink = red ? (hv ? 0.6 : 0.35) : hv ? U(1.0, 1.2) : U(0.45, 0.6);
        for (let q = 0; q <= m; q++) {
          const u = (q / Math.max(m, 1)) * reach;
          const x = from + (to - from) * u, i0 = Math.floor(x), fr = x - i0;
          const [px0, py0] = poly[((i0 % n) + n) % n], [px1, py1] = poly[(((i0 + 1) % n) + n) % n];
          // 起 thin at the claw, swelling along the side, 收 thin at the tip (or where a lost side fades out)
          const v = u / reach;
          const w = Math.min(1, u / 0.22) * (1 - 0.75 * Math.max(0, (v - 0.6) / 0.4) ** 1.5) * (hv ? 1 : 0.7);
          const acc = hv && !red && Math.abs(u - accent) < 0.08 ? 1.5 : 1;
          dr.push({
            pos: [r3(c[0] + 0.97 * (px0 + (px1 - px0) * fr)), r3(c[1] + 0.97 * (py0 + (py1 - py0) * fr))],
            radius: r3(0.035 + 0.06 * w), water: 0.7, inkC: 0, inkF: r3(ink * acc * (lost && !hv ? 1 - 0.6 * v : 1)),
            t: BAN_DRY + 1.4 + 0.004 * q + 0.02 * k + (side > 0 ? 0 : 0.3), dur: 0.03, seed: 7001 + 200 * k + q + (side > 0 ? 0 : 100) + (red ? 5000 : 0),
          });
        }
      }
      // the red: 胭脂 dropped in at the claw while the white is damp (撞粉), and it runs out toward the tip
      if (red) {
        const claw = poly.reduce((lo, p) => (p[1] < lo[1] ? p : lo), poly[0]);
        dr.push({
          pos: [r3(c[0] + 0.55 * claw[0] + U(-0.2, 0.2)), r3(c[1] + 0.55 * claw[1] + U(0, 0.3))], radius: r3(U(0.6, 0.8)), water: r3(U(2.2, 2.8)),
          inkC: 0, inkF: r3(U(0.45, 0.65)), t: 2.6 + 0.03 * k, dur: 0.12, seed: 9101 + k,
        });
      }
    }
  }
  return { strokes, drops: dr };
}

// ------------------------------------------------------------------------------------------------ the plan

export function tanfenPlan(): FramePlan {
  const D = ATLAS.dian, B = ATLAS.ban, p = petals();
  const box = (l: keyof typeof ATLAS) => ({ x0: ATLAS[l].x0, y0: ATLAS[l].y0, w: ATLAS[l].cols * tileMm(l), h: ATLAS[l].rows * tileMm(l) });
  const sheet = { w: Math.ceil(B.x0 + B.cols * tileMm('ban') + 2), h: Math.ceil(B.y0 + B.rows * tileMm('ban') + 2) };
  const levels: LevelPlan[] = [
    { id: 'dian', pigment: '蛤粉', box: box('dian'), cell: D.cell, start: 0, strokes: [], washes: [], drops: drops(), dry: { start: 1.5, ramp: 2 }, end: 5.5 },
    { id: 'ban', pigment: '蛤粉', box: box('ban'), cell: B.cell, start: 0, strokes: p.strokes, washes: [], drops: p.drops, dry: { start: BAN_DRY, ramp: 1.2 }, endAfter: 1.5 },
    {
      id: 'di', box: { x0: 0, y0: 0, w: sheet.w, h: sheet.h }, cell: 0.4, start: 0, strokes: [], dry: { start: 2, ramp: 2 }, end: 6,
      washes: [{ id: 'di', t0: 0, lay: (m, g) => field(m, g, { sat: (x) => (x < sheet.w / 2 ? 0.9 : 0), ink: () => [0.5, 0.8], t: (x) => 0.05 + x / 400 }) }],
    },
  ];
  return {
    id: 'tanfen', label: '弹粉', sheet, levels, dur: 14,
    caption: '飞的东西用的笔痕(烘焙成图集):上三行弹粉——点、溅(大点带溅出的小点)、洇(湿的大点,干后一圈水痕);下两行花瓣——白云侧锋一笔蛤粉、叶筋淡墨勾,与胭脂撞粉的红瓣。灰底只为看得见白',
  };
}
