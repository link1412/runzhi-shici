// 断桥孤梅 (定妆; films/busuanzi-yongmei/docs/paint/frames.md): the film's first painting — Lu You's old plum on the near bank at dusk in
// the rain, its long limb trailing over the water toward the broken bridge; beyond the bridge mist, and above the
// mist the cliff with the fall's thread. A sheet of 320 × 180 mm (a 册页's), painted the 南宋 way (马远: 一角,
// 斧劈皴, 水图's lines) in five levels:
//   hua   the flowers, 0.08 mm (圈花 lines are a few tenths of a millimetre)
//   shu   the tree and the near bank, 0.15 mm: trunk, limbs, shoots, bark, moss; slope, rock, roots, grass
//   qiao  the bridge, the water's lines, the far banks, 0.15 mm
//   zhong the sheet's washes, 0.25 mm: the sky (烘染: grey from the top, paling into the mist, the flowers left
//         white to their petals), the bank's 染 under its strokes; once they are dry, the rain swept over it all (the
//         film's in three levels, each over what it covers — tian, an, shui: WASHES — and its rain on a level of its own)
//   yuan  the far cliff and the fall, 0.4 mm: wet into wet, its ridge darker, fading down into the mist; once it
//         is dry, the day's last light over its shoulder in 赭石 (the level's coarse part: the cliff is in the fine)
// Composition: the tree and the bank in the lower left corner (一角), the limb out over the water, the bridge
// right of the middle and lower than the limb, the cliff upper right; the mist between left as paper (留白).
// The levels are separate sheets whose ink adds (frame-lab.ts), so each has its own clock: what is painted
// into what wet, and when each dries, is per level.

import { MO } from '@runzhi/engine/paint/ink';
import type { PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { BANK, bankShape, paintBank, topAt } from './bank';
import { BRIDGE, paintBridge, paintFarBanks, paintWater } from './bridge';
import { bloomShadows, FEN_DRY, growOldPlum, paintOldPlum, type OldPlum, type PlumStyle } from './oldplum';
import type { Box, FramePlan, LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { flowerShadow } from '@runzhi/engine/paint/plum/flower';
import { rng } from '@runzhi/engine/paint/plum/qishou';
import { dabs, field, fbm, polygonSdf, region, swath, vnoise, type Dab, type Grid, type Swath, type V2 } from '@runzhi/engine/paint/frame/swath';
import { redFlower } from './rouge';

export const SHEET = { w: 320, h: 180 };

const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
/** a tone's ink all in its fine part, as dark as it was (the renderer's coarse part absorbs inkCoarse times more:
 *  frame-lab.ts) — for a level whose coarse part is another pigment */
const INK_COARSE = 2.2;
const fineInk = ([c, f]: V2): V2 => [0, f + INK_COARSE * c];
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** the box round strokes (and extra points), with a margin, inside the sheet */
function boxOf(strokes: PlanStroke[], margin: number, extra: V2[] = []): Box {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of [...strokes.flatMap((s) => s.intent.path), ...extra]) {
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

// ------------------------------------------------------------------------------------------------ the far cliff

/** the cliff's ridge, left → right: a high peak left of the gully, its left flank falling steeply into the
 *  mist; the gully where the fall comes down; a lower shoulder right, running off the sheet */
function cliffLine(): V2[] {
  const pts: V2[] = [];
  const bell = (x: number, c: number, s: number) => 1 - Math.exp(-(((x - c) / s) ** 2));
  for (let x = 196; x <= 322; x += 1) {
    const peak = 161 - (x < 238 ? 66 * bell(x, 238, 21) : 30 * bell(x, 238, 20));
    const shoulder = 147 - 44 * bell(x, 293, 30);
    const gully = 13 * Math.exp(-(((x - 272) / 4.5) ** 2));
    // the ridge is the higher of the two masses, cut by the gully; broken a little (rock, not a curve)
    const y = Math.max(peak, shoulder) - gully + 2.4 * (fbm(x / 7, 0.5, 41, 3) - 0.5) + 1.4 * (vnoise(x / 1.8, 2.5, 43) - 0.5);
    pts.push([x, y]);
  }
  return pts;
}

/** the day's last light, low behind the cliff's right shoulder: the sky palest there, and warm (the colour
 *  script's 序: 残留的暖色在褪,红最先褪 — the red gone, a breath of 赭石 left) */
const glow = (x: number, y: number) => Math.exp(-(((x - 312) / 52) ** 2) - (((y - 146) / 26) ** 2));

/** the ridge's height at x (mm; the line's ends held beyond it) */
function ridgeOf(top: V2[]) {
  return (x: number) => {
    const u = Math.min(top.length - 1.001, Math.max(0, x - 196)), i = Math.floor(u), f = u - i;
    return top[i][1] * (1 - f) + top[i + 1][1] * f;
  };
}
/** the peak's summit (mm): the day's last light goes out here (the film's) */
export const PEAK: V2 = [238, 161];

function cliffWashes(film = false): WashPlan[] {
  const top = cliffLine();
  // (the cliff is in the level's fine part: 墨; its coarse part is the light's 赭石)
  const shape: V2[] = [...top, [322, 70], [196, 70]];
  const ridgeAt = ridgeOf(top);
  const washes: WashPlan[] = [
    {
      // first the cliff in water with a breath of ink, soft at its edges; the water reaches lower than the ink
      // (the ink fades out into wet paper: no tide line at the mist)
      id: 'cliff', t0: 0.3,
      lay: (m, g) => {
        const t = region(m, g, {
          sdf: polygonSdf(g, shape), feather: 2.5, rag: 1.6, ragScale: 5,
          sat: (x, y) => 0.7 * smooth(84, 112, y + 6 * (fbm(x / 14, y / 14, 47, 3) - 0.5)),
          ink: (x, y) => fineInk(ink('淡', 0.35 * smooth(98, 128, y) * (0.8 + 0.4 * fbm(x / 9, y / 9, 48, 3)))),
          dir: -90, width: 24, speed: 300, t0: 0.3, front: 60, vary: [0.12, 0.3], varyScale: 10,
        });
        return t;
      },
    },
    {
      // while it is wet: the ridge and the rock under it in 淡墨, darkest along the top, run down into the wet
      // (破墨); the gully's two sides dark; the fall's thread kept dry
      id: 'ridge', t0: 1.6,
      lay: (m, g) => {
        const t = field(m, g, {
          sat: (x, y) => {
            const d = ridgeAt(x) - y;
            if (d < -0.8 || x < 200) return 0;
            const band = 1 - smooth(4, 16 + 6 * fbm(x / 6, 1.5, 49, 3), d);
            const gully = Math.exp(-(((x - 272) / 7) ** 2)) * (1 - smooth(10, 40, d));
            return 0.95 * Math.max(band, 0.85 * gully) * smooth(-0.8, 0.6, d) * smooth(200, 212, x);
          },
          ink: (x, y) => fineInk(ink('淡', 0.7 * (0.75 + 0.5 * fbm(x / 5, y / 5, 50, 3)))),
          t: (x) => 1.6 + (x - 196) / 120,
        });
        return t;
      },
    },
    {
      // once the cliff is dry (and bound): the light over its shoulder, 赭石 on the sky round it — kept off the
      // ridge (painted up to it, as the sky is painted round a mountain), soft everywhere else
      id: 'xia', t0: 9,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => 0.6 * smooth(0.06, 0.3, glow(x, y)) * smooth(-1, 4, y - ridgeAt(x) + 2 * (fbm(x / 4, y / 4, 52, 2) - 0.5)),
          ink: (x, y) => [0.06 * glow(x, y) * (0.85 + 0.3 * fbm(x / 16, y / 10, 53, 3)), 0],
          t: (x) => 9 + (322 - x) / 150,
        }),
    },
  ];
  // (the film's light is on levels of its own, so it can go out: filmLight)
  return film ? washes.filter((w) => w.id !== 'xia') : washes;
}

/** the film's dusk light (films/busuanzi-yongmei/docs/shots/v5.md §6: the sun sets behind the cliff and to the left, the cliff's face in
 *  shade): 'bian', the last of the sun on the peak — 赭石 along the skyline of its left flank, up to the summit,
 *  where it goes out last; 'xia', the afterglow — the sky warm on the left (the sun went down beyond the sheet's left
 *  edge), paling to the right, above the mist and off the cliff */
function filmLight(): { bian: WashPlan; xia: WashPlan } {
  const ridgeAt = ridgeOf(cliffLine());
  return {
    bian: {
      id: 'bian', t0: 0.3,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => {
            const d = y - ridgeAt(x) + 0.5;
            return 0.55 * Math.exp(-((d / 1.7) ** 2)) * smooth(199, 214, x) * smooth(PEAK[0] + 16, PEAK[0] + 4, x) * (0.7 + 0.6 * fbm(x / 3, y / 3, 81, 2));
          },
          ink: (x, y) => [0.11 * (0.55 + 0.45 * smooth(212, PEAK[0], x)) * (0.8 + 0.4 * fbm(x / 5, y / 5, 82, 2)), 0],
          t: (x) => 0.3 + (x - 196) / 120,
        }),
    },
    xia: {
      id: 'xia', t0: 0.3,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => {
            const n = fbm(x / 26, y / 18, 83, 3);
            const off = x < 196 ? 1 : smooth(-1, 5, y - ridgeAt(x) + 2 * (fbm(x / 4, y / 4, 84, 2) - 0.5));
            return 0.55 * smooth(mistTop(x) - 6, mistTop(x) + 18, y + 8 * (n - 0.5)) * smooth(0.04, 0.25, afterglow(x, y)) * off;
          },
          ink: (x, y) => [0.075 * afterglow(x, y) * (0.85 + 0.3 * fbm(x / 20, y / 12, 85, 3)), 0],
          t: (x, y) => 0.3 + (180 - y) / 120 + x / 500,
        }),
    },
  };
}
/** the afterglow's warmth at a point: strongest beyond the sheet's left edge and low, over the mist */
const afterglow = (x: number, y: number) => Math.exp(-(((x + 40) / 170) ** 2) - (((y - 112) / 70) ** 2));

// ------------------------------------------------------------------------------------------------ the sky

/** the mist's top, x → y: low on the left and over the water (the tree and its flowers stand against the sky),
 *  rising behind the bridge to the cliff's foot (a band that rises to the right, as the 一角's diagonal) */
const mistTop = (x: number) => 56 + 48 * smooth(150, 235, x);

/** the film's title (卜算子 咏梅: Mao's columns 1–2 alone, films/busuanzi-yongmei/src/inscription.ts), written large into the dusk sky
 *  as it is read, between the old plum's crown and the far peak's left flank, down to the mist: its block's right
 *  edge, top and pitch (mm per his median advance), and its ink's box on the sheet (the block scales about its top
 *  right; at a pitch of 12.4 its ink was 24.2 × 54.8 mm, a sixth of the frame's height as the voice reads it — too
 *  small to be the film's title) */
const TITLE_K = 1.6;
export const TITLE_OPEN = { right: 200, top: 158, pitch: 12.4 * TITLE_K };
export const TITLE_INK: Box = { x0: 200 - 24.2 * TITLE_K, y0: 158 - 54.8 * TITLE_K, w: 24.2 * TITLE_K, h: 54.8 * TITLE_K };
/** the paper left round the title's ink (mm) */
export const TITLE_PAD = 7 * TITLE_K;

/** the paper left for the title (留白, 烘托 round it): 1 about its block, going in a cloud's shape to 0 a dozen mm out —
 *  the dusk's grey and its rain kept off it, so the writing stands on pale paper */
function titleClear(x: number, y: number) {
  const B = TITLE_INK, u = (x - B.x0 - B.w / 2) / (B.w / 2 + TITLE_PAD), v = (y - B.y0 - B.h / 2) / (B.h / 2 + TITLE_PAD);
  if (Math.abs(u) > 1.6 || Math.abs(v) > 1.6) return 0;
  return smooth(1.35, 0.82, (u ** 4 + v ** 4) ** 0.25 + 0.42 * (fbm(x / 12, y / 10, 67, 3) - 0.5));
}

/** the flowers' white, for the washes to go round (留白): a signed distance (mm, < 0 inside) per cell of a grid, to
 *  the petals' outlines (圈花) or to each dab's stroke, its spread taken in (点花) */
type Holes = (g: Grid) => Float32Array;
function holes(polys: V2[][], caps: { path: V2[]; r: number }[]): Holes {
  const made = new Map<string, Float32Array>();
  return (g) => {
    const key = `${g.W}x${g.H}@${g.x0},${g.y0},${g.cell}`;
    const had = made.get(key);
    if (had) return had;
    const out = new Float32Array(g.W * g.H).fill(1e9), M = 3;
    const cells = (x0: number, y0: number, x1: number, y1: number, f: (k: number, x: number, y: number) => void) => {
      const cx0 = Math.max(0, Math.floor((x0 - M - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((x1 + M - g.x0) / g.cell));
      const cy0 = Math.max(0, Math.floor((y0 - M - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((y1 + M - g.y0) / g.cell));
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) f(cy * g.W + cx, g.x0 + (cx + 0.5) * g.cell, g.y0 + (cy + 0.5) * g.cell);
    };
    const seg = (x: number, y: number, a: V2, b: V2) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], u = clamp01(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1e-12));
      return Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy);
    };
    for (const poly of polys) {
      const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
      cells(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (k, x, y) => {
        let d = 1e9, inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[j], b = poly[i];
          d = Math.min(d, seg(x, y, a, b));
          if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
        }
        out[k] = Math.min(out[k], inside ? -d : d);
      });
    }
    for (const c of caps) {
      const xs = c.path.map((p) => p[0]), ys = c.path.map((p) => p[1]);
      cells(Math.min(...xs) - c.r, Math.min(...ys) - c.r, Math.max(...xs) + c.r, Math.max(...ys) + c.r, (k, x, y) => {
        let d = 1e9;
        for (let i = 1; i < c.path.length; i++) d = Math.min(d, seg(x, y, c.path[i - 1], c.path[i]));
        out[k] = Math.min(out[k], d - c.r);
      });
    }
    made.set(key, out);
    return out;
  };
}
const cellAt = (g: Grid, x: number, y: number) => Math.floor((y - g.y0) / g.cell) * g.W + Math.floor((x - g.x0) / g.cell);
/** a place's distance from a polyline (mm) */
function lineDist1(P: V2[], x: number, y: number) {
  let d = 1e9;
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay;
    const u = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-12));
    d = Math.min(d, Math.hypot(x - ax - u * dx, y - ay - u * dy));
  }
  return d;
}

/** 烘染: the sky a dusk grey, darkest at the top and on the left where the rain comes from, paler right where the
 *  day's last light is behind the cliff, paling down into the mist; the flowers left white to their petals (圈花:
 *  `white`), or painted over and the white laid on them after (蛤粉: null); the film's title left pale (`title`: the
 *  water laid over it as over the rest, the ink not — so its edge is soft). The water goes a little beyond the
 *  ink. */
function skyWash(white: Holes | null, title = false): WashPlan {
  return {
    id: 'sky', t0: 0.3,
    lay: (m, g) => {
      const H = white?.(g);
      return field(m, g, {
        sat: (x, y) => {
          const n = fbm(x / 22, y / 22, 61, 3);
          return 0.62 * smooth(mistTop(x) - 14, mistTop(x) + 4, y + 10 * (n - 0.5)) * (H ? smooth(-0.25, 0.6, H[cellAt(g, x, y)]) : 1);
        },
        ink: (x, y) => {
          const n = fbm(x / 30, y / 30, 62, 4), up = clamp01((y - mistTop(x)) / (180 - mistTop(x)));
          const k = smooth(mistTop(x), mistTop(x) + 26, y + 14 * (n - 0.5)) * (1.6 + 4.6 * up) * (1.15 - 0.4 * smooth(170, 320, x)) * (1 - 0.45 * glow(x, y));
          return ink('水', k * (0.8 + 0.4 * n) * (title ? 1 - 0.8 * titleClear(x, y) : 1));
        },
        // a front from the top down, a little faster on the left (the brush starts there)
        t: (x, y) => 0.3 + (180 - y) / 90 + x / 400,
      });
    },
  };
}

/** the morning's sky (烘托): the dusk's grey gone from the paper but for a breath round the old plum's flowers (at
 *  `blooms`), held close about them and let go in a cloud's shape, so her 蛤粉 still shows on it; beyond, over the
 *  mist and toward the far peaks (where the 题画 goes), the paper */
function morningSky(blooms: V2[]): WashPlan {
  // (the field asks sat, then ink, of a cell: the nearest flower once for both)
  let qx = NaN, qy = NaN, qd = 0;
  const near = (x: number, y: number) => {
    if (x !== qx || y !== qy) [qx, qy, qd] = [x, y, Math.min(...blooms.map((b) => Math.hypot(x - b[0], y - b[1])))];
    return qd;
  };
  return {
    id: 'tuo', t0: 0.3,
    lay: (m, g) =>
      field(m, g, {
        sat: (x, y) => {
          const n = fbm(x / 22, y / 22, 63, 3);
          return 0.5 * smooth(mistTop(x) - 14, mistTop(x) + 4, y + 10 * (n - 0.5)) * smooth(46, 16, near(x, y) + 16 * (n - 0.5));
        },
        ink: (x, y) => {
          const n = fbm(x / 30, y / 30, 64, 4), up = clamp01((y - mistTop(x)) / (180 - mistTop(x)));
          const k = smooth(mistTop(x), mistTop(x) + 26, y + 14 * (n - 0.5)) * (0.8 + 0.8 * up) * smooth(36, 6, near(x, y) + 16 * (n - 0.5));
          return ink('水', k * (0.8 + 0.4 * n));
        },
        t: (x, y) => 0.3 + (180 - y) / 90 + x / 400,
      }),
  };
}

/** the bank's 染, under its strokes (on a sheet of its own, so the 皴 over it stays crisp): the rock's shadow plane
 *  grey, its lit plane a breath, its top left light; the slope's ground pale, darker toward us; ragged at the edge */
function bankWash(): WashPlan {
  return {
    id: 'po-ran', t0: 0.3,
    lay: (m, g) => {
      const all = polygonSdf(g, bankShape(BANK)), rocks = BANK.rocks.map((rk) => ({ sdf: polygonSdf(g, rk.pts), fx: rk.folds[0][0][0], pts: rk.pts }));
      return field(m, g, {
        sat: (x, y) => 0.5 * smooth(1.2, -1.5, all[cellAt(g, x, y)] + 1.4 * (fbm(x / 5, y / 5, 71, 3) - 0.5)),
        ink: (x, y) => {
          const n = 0.8 + 0.4 * fbm(x / 6, y / 6, 72, 3);
          for (const rk of rocks)
            if (rk.sdf[cellAt(g, x, y)] < 0.5) return ink('淡', (0.3 + 0.9 * smooth(rk.fx - 3, rk.fx + 5, x)) * (0.5 + 0.5 * smooth(0.5, 4, topAt(rk.pts, x) - y)) * n);
          return ink('水', (1.6 + 2.4 * smooth(30, 4, y)) * n);
        },
        t: (x) => 0.3 + x / 200,
      });
    },
  };
}

/** 水 (the water's wash, under its lines): the near water dark, the far light toward the bridge's foot, a few long
 *  white gaps lying across it where the sky is in it; the arch in it, upside down, a soft grey that is darkest by the
 *  ring and goes in a few mm, its opening left light; kept off the near bank (its own 染: unless it goes `under` it,
 *  the bank on a card of its own before it) and the far banks. `k` its strength (the morning's is a breath of the
 *  dusk's). */
function waterWash(k: number, under = false, veil = false): WashPlan {
  return {
    id: 'shui', t0: 0.3,
    lay: (m, g) => {
      const B = BRIDGE, wl = B.c[1];
      const bank = under ? null : polygonSdf(g, bankShape(BANK));
      const top = (x: number) => wl - 1.5 - 2.5 * smooth(B.left[0] + 4, B.left[0] - 30, x) - 2 * smooth(B.right[0] - 4, B.right[0] + 10, x);
      // (`veil`: the mist seen through the arch, and the opening's reflection, in the water's and the mist's grey — left
      // paper, the arch and its reflection closed a pale disc round the hanging petal: a second moon)
      const open = (x: number, y: number) => (y > wl - 1 ? smooth(B.r + 1.5, B.r - 1, Math.hypot(x - B.c[0], y - wl)) : 0);
      return field(m, g, {
        sat: (x, y) => {
          if (y > wl + 1) return veil ? 0.45 * open(x, y) : 0;
          const n = fbm(x / 9, y / 4, 81, 3);
          return 0.45 * (bank ? smooth(-0.5, 2.5, bank[cellAt(g, x, y)] + 2 * (n - 0.5)) : 1) * smooth(top(x) + 1, top(x) - 3, y + 1.5 * (n - 0.5));
        },
        ink: (x, y) => {
          const n = fbm(x / 26, y / 8, 82, 3);
          // near dark, far light
          let w = 1.1 + 2.6 * smooth(36, 4, y);
          // the white gaps: long, thin, lying flat
          const gap = smooth(0.6, 0.7, fbm(x / 46, y / 1.4, 83, 2)) * smooth(10, 20, y);
          w *= 1 - 0.85 * gap;
          // (no reflection of the arch in the wash: it is the few strokes under its feet (paintBridge). The face's grey
          // and the ring's cut into strips lying flat read as rows of parallel grey bars; whole, a soft grey ring round
          // a light disc, as a second moon)
          if (veil && y > wl + 1) return ink('水', k * 2.0 * (0.8 + 0.4 * n));
          return ink('水', k * w * (0.8 + 0.4 * n));
        },
        t: (x) => 0.3 + x / 200,
      });
    },
  };
}

// ------------------------------------------------------------------------------------------------ the rain

/** the rain's slant: falling a little to the left (the wind off the far water), 17° from upright */
const RAIN_A = (17 * Math.PI) / 180;
/** the sweeps: where each band crosses the sheet's top (x), its half width (mm), how dense, where it gives out (y) */
const SWEEPS: [number, number, number, number][] = [
  [62, 8, 0.45, 112], [128, 13, 0.85, 86], [172, 9, 0.65, 92], [216, 15, 1, 96], [263, 12, 0.9, 100], [305, 10, 0.75, 104],
];

/** 雨 (傅抱石's 潇潇暮雨): once the sky is dry, the rain swept over the sheet with a dry, splayed brush — a few broad
 *  sweeps aslant, each a band of long, fine, broken streaks of 淡墨, the most high in the sky, thinning down into
 *  the mist; the flowers kept clear, and the film's title (`title`) */
function rainWash(t0: number, white: Holes | null, title = false): WashPlan {
  return {
    id: 'rain', t0,
    lay: (m, g) => {
      const H = white?.(g), sa = Math.sin(RAIN_A), ca = Math.cos(RAIN_A);
      // across the rain (u, to the right) and down it (v)
      const across = (x: number, y: number) => x * ca - y * sa, down = (x: number, y: number) => -x * sa - y * ca;
      let end = t0;
      SWEEPS.forEach(([xTop, hw, dense, yEnd], k) => {
        const uc = across(xTop, 182), vTop = down(xTop, 182), seed = 900 + 7 * k, ts = t0 + 0.35 * k;
        const c = (x: number, y: number) => {
          const du = across(x, y) - uc;
          if (Math.abs(du) > hw || y < yEnd - 14) return 0;
          const v = down(x, y) - vTop, e = (du / hw) ** 2, thr = 0.6 + 0.12 * e - 0.08 * dense;
          // streaks: long and fine, broken along, fewer toward the band's sides
          const n = 0.7 * vnoise(du / 0.3, v / 40, seed) + 0.3 * vnoise(du / 0.12, v / 11, seed + 1);
          return smooth(thr, thr + 0.06, n) * smooth(0.3, 0.45, vnoise(du / 1.6, v / 22, seed + 2))
            * smooth(yEnd - 14, yEnd + 18, y + 8 * (fbm(x / 25, y / 25, seed + 3, 2) - 0.5)) * (H ? smooth(0.2, 1.4, H[cellAt(g, x, y)]) : 1)
            * (title ? 1 - titleClear(x, y) : 1);
        };
        end = Math.max(end, field(m, g, {
          sat: (x, y) => 0.34 * c(x, y),
          ink: (x, y) => ink('淡', (0.55 + 0.5 * fbm(x / 12, y / 30, seed + 4, 2)) * (1 - 0.3 * ((across(x, y) - uc) / hw) ** 2)),
          t: (x, y) => ts + Math.max(0, down(x, y) - vTop) / 600,
        }));
      });
      return end;
    },
  };
}

// ------------------------------------------------------------------------------------------------ the plan

/** the film's sheet (films/busuanzi-yongmei/docs/shots/v5.md §4), else the lab's: no petals falling under the long limb (the film's petal
 *  flies on its own); the rain on a level of its own ('yu': it stops on 飞); the day's last light on levels of their
 *  own ('bian', 'xia': filmLight), the lab's glow behind the right shoulder gone; the sky and the rain kept off the
 *  title (TITLE_OPEN); and the morning the film ends on (springLevels) */
export interface DuanqiaoOpts {
  film?: boolean;
}

// ------------------------------------------------------------------------------------------------ the morning (film)

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** the boxes of the morning's levels (the film sweeps them on along fronts) */
export const SPRING = {
  chun: { x0: 0, y0: 0, w: 112, h: 52 } as Box,
  /** the near thickets: their leaves ('cong') and their flowers ('shanhua') */
  cong: { x0: 0, y0: 0, w: 118, h: 62 } as Box,
  qingmo: { x0: 192, y0: 90, w: 130, h: 78 } as Box,
};

/** the thickets of mountain flowers round the old plum's foot (丛: 映山红, her red come down from the cliff), on every
 *  side of her where the frame sees the bank — the big one on the slope right of the trunk; one in the notch between
 *  the boulder and the trunk; one on the boulder's top behind her; one on the small rock toward the water — their
 *  middle (mm along the bank), width and height (mm), when their flowers start to open (the level's clock, s) */
const THICKETS: { cx: number; w: number; h: number; t0: number }[] = [
  { cx: 63, w: 32, h: 28, t0: 0.25 },
  { cx: 37.5, w: 11, h: 17, t0: 0.3 },
  { cx: 26, w: 16, h: 10, t0: 0.45 },
  { cx: 88, w: 26, h: 20, t0: 0.45 },
  { cx: 76, w: 15, h: 14, t0: 0.38 },
  { cx: 99, w: 12, h: 9, t0: 0.62 },
];

/** ... and on the far shore by the bridge's feet (the water's card: smaller, FAR_S their scale), on the slope under
 *  the shore's line; then flecks of them up the far peaks' lower slopes over the mist (as her red went over the
 *  range). They open after the near ones, out from her: round her foot, then the far shore, then the peaks (丛: she
 *  in the middle of them) */
const FAR_SHORE: V2[] = [[168, 38], [172, 45.5], [182, 48.5], [196, 49.5], [208, 49], [216, 46], [217, 38]];
const FAR_THICKETS: { cx: number; w: number; h: number; t0: number }[] = [
  { cx: 180, w: 11, h: 5.5, t0: 0.85 },
  { cx: 192, w: 9, h: 4.5, t0: 0.95 },
  { cx: 204, w: 12, h: 6, t0: 1.05 },
];
const FAR_SHORE_R: V2[] = [[300, 38], [302, 47], [312, 50.5], [324, 51], [324, 38]];
const FAR_THICKETS_R: { cx: number; w: number; h: number; t0: number }[] = [{ cx: 313, w: 14, h: 5.5, t0: 1.2 }];
const FAR_S = 0.5;

/** the thickets' colours (her red's family, 没骨: [朱砂, 胭脂] per unit water): crimson (胭脂 over a body of 朱砂), deep
 *  胭脂, scarlet (more 朱砂 under), a pale one — how often each */
const HUES: { p: number; zhu: V2; yan: V2 }[] = [
  { p: 0.42, zhu: [0.18, 0.28], yan: [1.7, 2.3] },
  { p: 0.28, zhu: [0.03, 0.08], yan: [2.4, 3.1] },
  { p: 0.2, zhu: [0.36, 0.48], yan: [1.1, 1.5] },
  { p: 0.1, zhu: [0.03, 0.06], yan: [0.7, 1.0] },
];

/** a flower of the thicket as the painter dots it (没骨): five petals of its colour round its heart, each a dab whose
 *  head is out at the petal's tip, its edge a little ragged (a wet dab); and its heart, a deeper dot laid into it while
 *  it is wet. `hide`: petals whose way round (a, ±70°) is behind a leaf in front of it are left out */
function flower5(x: number, y: number, d: number, a0: number, t: number, ink: V2, heart: V2, U: (a: number, b: number) => number, hide?: number): { petals: Dab[]; heart: Dab } {
  const petals: Dab[] = [];
  for (let j = 0; j < 5; j++) {
    const a = a0 + (j * 2 * Math.PI) / 5 + U(-0.22, 0.22), o = 0.26 * d * U(0.9, 1.1), l = 0.56 * d * U(0.88, 1.1);
    if (hide !== undefined && Math.cos(a - hide) > Math.cos(1.2)) continue;
    petals.push({ x: r3(x + o * Math.cos(a)), y: r3(y + o * Math.sin(a)), long: r3(l), wide: r3(0.8 * l), angle: r3(a), sat: r3(U(0.74, 0.84)), t: r3(t + 0.03 * j), ink, rag: r3(U(0.08, 0.2)) });
  }
  return { petals, heart: { x: r3(x), y: r3(y), long: r3(0.24 * d), wide: r3(0.2 * d), angle: r3(U(0, Math.PI)), sat: 0.75, t: r3(t + 0.25), ink: heart } };
}

/** a thicket painted 没骨, not stamped (a dome of even dabs with even clusters on it read as a sticker): a few sprays
 *  from its foot, each its own way out and up and its own length, so no two thickets have one shape; a wet wash or two
 *  of pale 花青 low over its foot (its body); along each spray its leaves, a stroke a leaf (侧锋, one side crisp) in
 *  花青 and 墨 — dark and wet near the foot and the stems' bases, paler and drier out along them (飞白 in the dry ones),
 *  crowded low, fewer and smaller out at the ends; the stem itself in 墨 where it shows. Its flowers on the sprays'
 *  outer halves in clusters of one to five, big ones and small, some cut by a leaf before them (half hidden: the
 *  petals behind it left out, the leaf laid there); a few loose dots and buds past its edge, paler (虚), going out */
function thicket(shape: V2[], k: (typeof THICKETS)[number], seed: number, s = 1): { leaves: Swath[]; flowers: Dab[]; hearts: Dab[] } {
  const r = rng(seed), U = (a: number, b: number) => a + (b - a) * r();
  // (its ground: the bank's line, not up the boulder's flank behind it; past the shore's end, level with its middle)
  const g0 = topAt(shape, k.cx), ground = (x: number) => {
    const y = topAt(shape, x);
    return Math.min(y < -1e8 ? g0 : y, g0 + 3) - 1.2;
  };
  const y0 = ground(k.cx), leaves: Swath[] = [], flowers: Dab[] = [], hearts: Dab[] = [];
  const tOf = (x: number) => r3(0.4 + x / 200 + 0.3 * r());
  // a leaf: from p along angle a (rad), ℓ long, its tone (0 pale … 1 dark) and how wet
  const leaf = (p: V2, a: number, l: number, tone: number, wet: boolean) => {
    const bend = U(-0.35, 0.35), w = l * U(0.36, 0.52);
    const m: V2 = [p[0] + 0.5 * l * Math.cos(a + 0.5 * bend), p[1] + 0.5 * l * Math.sin(a + 0.5 * bend)];
    const e: V2 = [m[0] + 0.5 * l * Math.cos(a + bend), m[1] + 0.5 * l * Math.sin(a + bend)];
    const ink: V2 = [r3((0.12 + 0.22 * tone) * U(0.85, 1.15)), r3((0.08 + 0.95 * tone * tone) * U(0.8, 1.2))];
    const dry = wet ? 0 : U(0.35, 0.7);
    leaves.push({
      path: [p, m, e], width: (u) => w * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.15 + u))), sat: wet ? U(0.75, 0.95) : U(0.45, 0.62),
      ink: (u) => [ink[0] * (1.15 - 0.35 * u), ink[1] * (1.2 - 0.5 * u)], t0: tOf(p[0]), speed: U(30, 50),
      soft: r() < 0.5 ? [0.12, 0.5] : [0.5, 0.12], dry: (u) => dry * (0.4 + 0.8 * u), rag: U(0.08, 0.16), seed: Math.floor(1e4 * r()),
    });
  };
  // its body: a pale wet wash or two along its foot, laid first (the leaves go into it wet)
  for (let j = 0, nb = k.w > 14 * s ? 2 : 1; j < nb; j++) {
    const x0 = k.cx - 0.45 * k.w * U(0.6, 1), x1 = k.cx + 0.45 * k.w * U(0.6, 1), hh = k.h * U(0.18, 0.32);
    leaves.push({
      path: [[x0, ground(x0) + 0.4 * hh], [(x0 + x1) / 2, y0 + hh * U(0.8, 1.2)], [x1, ground(x1) + 0.4 * hh]], width: (u) => 2 * hh * (0.5 + 0.5 * Math.sin(Math.PI * u)),
      sat: U(0.8, 0.95), ink: [r3(U(0.05, 0.08)), r3(U(0.01, 0.03))], t0: 0.3 + x0 / 200, speed: 60, soft: 0.6, rag: 0.3, seed: Math.floor(1e4 * r()),
    });
  }
  // the sprays: their bases along the foot, leaning out the way they stand from the middle, their reach their own
  const n = Math.min(8, Math.max(3, Math.round(2 + (k.w * k.h) / (90 * s * s))));
  const sprays: V2[][] = [];
  for (let i = 0; i < n; i++) {
    const side = (i + 0.5) / n - 0.5 + U(-0.12, 0.12), bx = k.cx + 0.8 * k.w * side * U(0.6, 1), by = ground(bx) + U(-0.3, 0.6) * s;
    const th = Math.PI / 2 - 2.4 * side * U(0.6, 1.2) + U(-0.25, 0.25), reach = Math.hypot(0.5 * k.w * Math.cos(th), k.h * Math.sin(th)) * U(0.55, 1.2);
    const curl = U(-0.7, 0.7), P: V2[] = [[bx, by]];
    for (let j = 1; j <= 8; j++) {
      const a = th + curl * (j / 8) ** 1.5, [px, py] = P[j - 1];
      P.push([px + (reach / 8) * Math.cos(a), py + (reach / 8) * Math.sin(a)]);
    }
    sprays.push(P);
    // its stem, where it shows: 墨, thin, dry toward its end
    if (r() < 0.7)
      leaves.push({ path: P.slice(0, 7), width: (u) => s * (0.4 - 0.25 * u), sat: 0.55, ink: [0.04, r3(U(0.7, 1.1))], t0: tOf(bx), speed: 50, soft: 0.25, dry: (u) => 0.5 * u, seed: Math.floor(1e4 * r()) });
    // its leaves: in pairs (one each side, not quite opposite), dark low, paler and fewer out along it
    const tone0 = U(0.45, 1);
    for (let u = U(0.03, 0.1); u < 1.02; u += U(0.06, 0.12) * (1 + 0.6 * u)) {
      const j = Math.min(7.999, 8 * u), q = P[Math.floor(j)], q1 = P[Math.min(8, Math.floor(j) + 1)], f = j - Math.floor(j);
      const at: V2 = [q[0] + (q1[0] - q[0]) * f, q[1] + (q1[1] - q[1]) * f], a = Math.atan2(q1[1] - q[1], q1[0] - q[0]);
      for (const sgn of [1, -1]) {
        if (r() < 0.1 + 0.25 * u) continue;
        const l = s * U(3.2, 6.0) * (1.15 - 0.5 * u), tone = clamp01(tone0 * (1.05 - 0.75 * u) + U(-0.2, 0.2));
        leaf(at, a + sgn * U(0.5, 1.05), l, tone, r() < 0.55 - 0.35 * u);
      }
    }
  }
  // the clusters: on the sprays' outer halves (and at their ends), apart from each other
  const clusters: { x: number; y: number; rho: number }[] = [];
  for (const P of sprays)
    for (let u = U(0.45, 0.65); u <= 1.05; u += U(0.28, 0.45)) {
      const j = Math.min(8, Math.round(8 * Math.min(u, 1))), off = s * U(-1.4, 1.4), a = Math.atan2(P[Math.min(8, j + 1)][1] - P[Math.max(0, j - 1)][1], P[Math.min(8, j + 1)][0] - P[Math.max(0, j - 1)][0]) + Math.PI / 2;
      const x = P[j][0] + off * Math.cos(a), y = P[j][1] + off * Math.sin(a);
      if (clusters.some((c) => Math.hypot(c.x - x, c.y - y) < 3.2 * s)) continue;
      clusters.push({ x, y, rho: Math.hypot((x - k.cx) / (0.5 * k.w), (y - y0) / k.h) });
    }
  for (const c of clusters) {
    let q = r();
    const hue = HUES.find((h) => (q -= h.p) < 0) ?? HUES[HUES.length - 1];
    const ink: V2 = [r3(U(...hue.zhu)), r3(U(...hue.yan))], heart: V2 = [0.02, r3(U(2.4, 3.0))];
    const t0 = k.t0 + 0.45 * Math.min(c.rho, 1.2) + 0.5 * r() ** 1.4;
    const nf = 1 + Math.floor(4.2 * r() ** 2);
    for (let j = 0; j < nf; j++) {
      // (big ones and small: most small; the first in a cluster the biggest)
      const d = s * (2.0 + 3.4 * r() ** 1.8) * (j ? 0.85 : 1.1), a = U(0, 2 * Math.PI), o = j ? s * U(1.4, 2.6) : 0;
      const x = c.x + o * Math.cos(a), y = c.y + o * Math.sin(a);
      // a leaf before some of them: the petals behind it left out, the leaf laid across there
      let hide: number | undefined;
      if (r() < 0.3) {
        hide = U(0, 2 * Math.PI);
        const lx = x + 0.3 * d * Math.cos(hide), ly = y + 0.3 * d * Math.sin(hide), la = hide + Math.PI / 2 + U(-0.4, 0.4);
        leaf([lx - 0.45 * d * Math.cos(la), ly - 0.45 * d * Math.sin(la)], la, 0.95 * d * U(0.9, 1.2), U(0.5, 0.9), true);
      }
      const f = flower5(x, y, d, U(0, 2 * Math.PI), t0 + 0.15 * r(), ink, heart, U, hide);
      flowers.push(...f.petals);
      if (r() < 0.7) hearts.push(f.heart);
    }
    // a bud or two by it
    for (let j = 0, nb = Math.floor(2.4 * r()); j < nb; j++) {
      const a = U(0, 2 * Math.PI), q2 = s * U(2.2, 3.4), d = s * U(0.9, 1.4);
      flowers.push({ x: r3(c.x + q2 * Math.cos(a)), y: r3(c.y + q2 * Math.sin(a)), long: r3(d), wide: r3(0.7 * d), angle: r3(a), sat: 0.8, t: r3(t0 + 0.1), ink: [ink[0], r3(1.2 * ink[1])], rag: 0.1 });
    }
  }
  // past its edge, going out: loose dots of its red, paler and smaller the further out (虚)
  for (let j = 0, nl = 3 + Math.floor(5 * r()); j < nl; j++) {
    const a = U(0.1, Math.PI - 0.1), far = U(1.05, 1.45), x = k.cx + 0.5 * k.w * far * Math.cos(a), y = y0 + k.h * far * Math.sin(a);
    const d = s * U(0.8, 1.8) / far, fade = U(0.3, 0.6) / far;
    let q = r();
    const hue = HUES.find((h) => (q -= h.p) < 0) ?? HUES[HUES.length - 1];
    flowers.push({ x: r3(x), y: r3(y), long: r3(d), wide: r3(U(0.6, 0.9) * d), angle: r3(U(0, Math.PI)), sat: r3(U(0.6, 0.75)), t: r3(k.t0 + 0.7 + 0.4 * r()), ink: [r3(fade * U(...hue.zhu)), r3(fade * U(...hue.yan))], rag: 0.2 });
  }
  return { leaves, flowers, hearts };
}

/** her red up the far peaks: small clusters of a flower or three (点花, the near thickets' hues, paler through the
 *  haze), on the slopes between the mist's top and a little under the ridge — most low, thinning up the slope — opening
 *  in a wave from the left flank (nearest her) to the right shoulder, a second or so after the near ones */
function peakFlecks(): { flowers: Dab[]; hearts: Dab[]; drifts: Dab[] } {
  const top = cliffLine(), ridgeAt = ridgeOf(top), r = rng(131), U = (a: number, b: number) => a + (b - a) * r();
  const foot = (x: number) => 104 + 8 * smooth(240, 300, x) + 8 * (fbm(x / 12, 0.7, 137, 2) - 0.5);
  const flowers: Dab[] = [], hearts: Dab[] = [], at: V2[] = [];
  for (let tries = 0; tries < 6000 && at.length < 70; tries++) {
    const x = U(206, 320), y0 = foot(x), y1 = ridgeAt(x) - 7;
    if (y1 < y0 + 4) continue;
    const v = U(0, 1) ** 1.5, y = y0 + v * (y1 - y0);
    // (in a few drifts, where a slow noise says the slope is in flower, a breath of red in them: strewn evenly over
    // the slopes, the dots read as a pattern printed on the peaks)
    if (fbm(x / 14, y / 8, 133, 3) < 0.56 + 0.06 * v || at.some((q) => Math.hypot(q[0] - x, q[1] - y) < U(1.6, 4))) continue;
    at.push([x, y]);
    let q = r();
    const hue = HUES.find((h) => (q -= h.p) < 0) ?? HUES[HUES.length - 1], haze = U(0.3, 0.55) * (1 - 0.35 * v);
    const ink: V2 = [r3(haze * U(...hue.zhu)), r3(haze * U(...hue.yan))];
    const t0 = 1.15 + 0.9 * ((x - 206) / 114) + 0.25 * v + 0.2 * r();
    // (under some, a breath of the red run soft over the slope round them — a drift of flowers seen through the haze,
    // the dots in it; alone on the paper, dot by dot, they read as a pattern printed on the peaks)
    if (r() < 0.5) {
      const d = U(2.5, 5.5);
      flowers.push({ x: r3(x + U(-1, 1)), y: r3(y + U(-0.5, 0.5)), long: r3(d), wide: r3(d * U(0.45, 0.7)), angle: r3(U(-0.3, 0.3)), sat: r3(U(0.28, 0.4)), t: r3(t0 - 0.1), ink: [r3(0.3 * ink[0]), r3(0.3 * ink[1])], rag: 0.35 });
    }
    for (let j = 0, n = 1 + Math.floor(3 * r() ** 1.5); j < n; j++) {
      const f = flower5(x + U(-1, 1) * (j ? 1.1 : 0), y + U(-0.6, 0.6) * (j ? 1 : 0), U(0.7, 1.3), U(0, 2 * Math.PI), t0 + 0.1 * j, ink, [0.01, r3(1.6 * haze)], U);
      flowers.push(...f.petals);
      if (r() < 0.4) hearts.push(f.heart);
    }
  }
  return { flowers, hearts, drifts: peakDrifts(at) };
}

/** (丛 → 笑) the slopes coming into flower as a whole: where the flecks gather, a 没骨 wash of their red run soft over
 *  the slope round them, drift after drift from the left flank to the right shoulder — two or three wet dabs, the
 *  second laid into the first, their edges ragged — so the peaks go pink in clouds, not by more dots (the level's
 *  clock: s) */
function peakDrifts(at: V2[]): Dab[] {
  const r = rng(141), U = (a: number, b: number) => a + (b - a) * r(), cells = new Map<string, V2[]>();
  for (const p of at) {
    const k = `${Math.floor((p[0] - 206) / 13)},${Math.floor((p[1] - 100) / 9)}`;
    cells.set(k, [...(cells.get(k) ?? []), p]);
  }
  const out: Dab[] = [];
  for (const ps of cells.values()) {
    if (ps.length < 2) continue;
    const cx = ps.reduce((s, p) => s + p[0], 0) / ps.length, cy = ps.reduce((s, p) => s + p[1], 0) / ps.length;
    const t = 1.3 + 1.4 * ((cx - 206) / 114) + 0.15 * r(), haze = U(0.3, 0.45) * Math.min(1, 0.5 + 0.2 * ps.length);
    for (let j = 0, n = 2 + Math.floor(2 * r()); j < n; j++) {
      const d = U(6, 11) * (j ? 0.75 : 1);
      out.push({
        x: r3(cx + U(-2.5, 2.5)), y: r3(cy + U(-1.2, 1.2)), long: r3(d), wide: r3(d * U(0.45, 0.65)), angle: r3(U(-0.35, 0.35)),
        sat: r3(U(0.4, 0.5)), t: r3(t + 0.18 * j), ink: [r3(haze * U(0.08, 0.16)), r3(haze * U(0.7, 1.0))], rag: 0.45,
      });
    }
  }
  return out;
}

/** where the morning's gust (笑) takes a petal off a thicket — the three biggest: a flower high on its dome, on the
 *  wind's side */
export function thicketTops(): V2[] {
  const shape = bankShape(BANK);
  return [...THICKETS].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 3)
    .map((k): V2 => [k.cx + 0.15 * k.w, Math.min(topAt(shape, k.cx + 0.15 * k.w), topAt(shape, k.cx) + 3) - 1.2 + 0.85 * k.h]);
}

/** the old plum in flower again in the morning, in her red (as her flowers on the cliff after 报, yamei.ts): every
 *  petal of every flower and bud dyed 没骨 (rouge.ts) — each flower's petals in two goes, every other one, so they
 *  stay apart; its heart deeper, laid into the wet. A level of its own over the white ('hua', shared with the dusk's
 *  white plum, stays as it is) */
function plumRouge(plum: OldPlum): LevelPlan {
  const list: Dab[] = [], hearts: Dab[] = [];
  plum.blooms.forEach((b, i) => {
    const deep = b.spec.open < 0.3 ? 1.15 : 1;
    const f = redFlower(flowerShadow(b.spec), b.at, b.spec.size, 0.3, 4100 + i, { ink: 3.4 * deep, at: (j) => (j % 2 ? 1.6 : 0.3), heartAfter: 0.25 });
    list.push(...f.petals);
    if (f.heart) hearts.push(f.heart);
  });
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const d of list) {
    x0 = Math.min(x0, d.x - d.long);
    y0 = Math.min(y0, d.y - d.long);
    x1 = Math.max(x1, d.x + d.long);
    y1 = Math.max(y1, d.y + d.long);
  }
  x0 = Math.max(0, x0 - 2);
  y0 = Math.max(0, y0 - 2);
  const box: Box = { x0, y0, w: Math.min(SHEET.w, x1 + 2) - x0, h: Math.min(SHEET.h, y1 + 2) - y0 };
  return {
    id: 'ran', pigment: '蛤粉', fine: '胭朱', box, cell: 0.1, start: 0, strokes: [], dry: { start: 2.4, ramp: 0.8 }, endAfter: 2.5,
    washes: [
      { id: 'ran', t0: 0.3, lay: (m, g) => dabs(m, g, list, 0.7) },
      { id: 'ran-xin', t0: Math.min(...hearts.map((d) => d.t)), lay: (m, g) => dabs(m, g, hearts, 0.6) },
    ],
  };
}

/** the far peaks in the morning, 花青淡墨 (as the plum is ink, so are they; the dusk's cliff, 'yuan', a breath under
 *  them): 花青 with a little 墨 brushed down the slopes from the ridge, unevenly (the brush letting go of more here, less
 *  there), darkest under the skyline and paling as it goes down, let go into the mist in a cloud's shape, not a ruled
 *  line; the flank's foot on the left gone into the mist with it; while it is wet, here and there along the ridge and
 *  down the gully's sides, darker 花青 and 淡墨 run into the wet (破墨); once dry, a few 苔点 on the summit and on the
 *  right shoulder — short flat dabs of 淡墨 in twos and threes. (The fall's thread is not kept clear: between the two
 *  peaks it read as a white seam, a mask that leaked) */
function qingmoWashes(): WashPlan[] {
  const top = cliffLine(), ridgeAt = ridgeOf(top), shape: V2[] = [...top, [322, 70], [196, 70]];
  // (the mist's top across the peaks: a cloud's edge, higher toward the right shoulder's foot; and the left flank's foot
  // going into it)
  const foot = (x: number, y: number) => 101 + 8 * smooth(240, 300, x) + 18 * (fbm(x / 15, y / 9, 301, 3) - 0.5);
  const flank = (x: number, y: number) => smooth(200, 216, x + 6 * (fbm(x / 8, y / 8, 309, 2) - 0.5));
  const r = rng(307), U = (a: number, b: number) => a + (b - a) * r();
  const dots: Dab[] = [];
  for (const [x0, x1] of [[227, 247], [283, 299]] as V2[])
    for (let x = x0 + U(0, 3); x < x1; ) {
      for (let j = 0, n = 2 + Math.floor(2 * r()); j < n; j++, x += U(1.3, 2.1)) {
        const l = U(0.9, 1.5);
        dots.push({ x: r3(x), y: r3(ridgeAt(x) - U(0.8, 2.6)), long: r3(l), wide: r3(l * U(0.42, 0.55)), angle: r3(U(-0.25, 0.25) + (r() < 0.5 ? Math.PI : 0)), sat: r3(U(0.6, 0.75)), t: r3(4.5 + (x - 200) / 80), ink: [0.02, r3(U(0.18, 0.3))] });
      }
      x += U(4, 9);
    }
  return [
    {
      id: 'qm', t0: 0.3,
      lay: (m, g) => {
        const t = region(m, g, {
          sdf: polygonSdf(g, shape), feather: 1.2, rag: 0.8, ragScale: 3,
          sat: (x, y) => 0.75 * smooth(foot(x, y) - 3, foot(x, y) + 16, y) * flank(x, y),
          ink: (x, y) => {
            const under = ridgeAt(x) - y + 7 * (fbm(x / 9, y / 9, 304, 3) - 0.5);
            const k = (0.3 + 0.7 * (1 - smooth(2, 32, under))) * smooth(foot(x, y), foot(x, y) + 14, y) * (0.6 + 0.8 * fbm(x / 7, y / 12, 302, 3));
            return [r3(0.06 * k), r3(0.032 * k)];
          },
          dir: -96, width: 7, speed: 160, t0: 0.3, front: 60, vary: [0.25, 0.4], varyScale: 5, seed: 303,
        });
        return t;
      },
    },
    {
      id: 'qm-ridge', t0: 1.4,
      lay: (m, g) => {
        const t = field(m, g, {
          sat: (x, y) => {
            const d = ridgeAt(x) - y;
            if (d < -0.6 || x < 200) return 0;
            const band = (1 - smooth(2, 7 + 6 * fbm(x / 6, 2.5, 305, 3), d)) * smooth(0.38, 0.62, fbm(x / 11, 3.3, 308, 2));
            const gully = Math.exp(-(((x - 272) / 6) ** 2)) * (1 - smooth(8, 30, d));
            return 0.8 * Math.max(band, 0.8 * gully) * smooth(-0.6, 0.5, d) * flank(x, y);
          },
          ink: (x, y) => {
            const n = 0.7 + 0.6 * fbm(x / 4, y / 4, 306, 3);
            return [r3(0.09 * n), r3(0.05 * n)];
          },
          t: (x) => 1.4 + (x - 196) / 140,
        });
        return t;
      },
    },
    { id: 'qm-dian', t0: 4.5, lay: (m, g) => dabs(m, g, dots, 0.4) },
  ];
}

/** the morning the film ends on (她在丛中笑): the bank green with the spring (汁绿, 花青 and 藤黄, a breath, under its
 *  strokes) and the thickets' leaves over it (花青 and 墨, 'cong'); the thickets' flowers in clusters round the old plum's foot, in her red
 *  (朱砂 and 胭脂, deep hearts: the thickets of the cliff's colour come down to her; on the paper, not on the rock,
 *  where red goes dark); the old plum's flowers dyed her red ('ran'); the far peaks in 花青淡墨 */
function springLevels(plum: OldPlum): LevelPlan[] {
  const shape = bankShape(BANK);
  const thickets = THICKETS.map((k, i) => thicket(shape, k, 97 + i));
  const leaves = thickets.flatMap((k) => k.leaves), blooms = thickets.flatMap((k) => k.flowers), hearts = thickets.flatMap((k) => k.hearts);
  const far = [
    ...FAR_THICKETS.map((k, i) => thicket(FAR_SHORE, k, 121 + i, FAR_S)),
    ...FAR_THICKETS_R.map((k, i) => thicket(FAR_SHORE_R, k, 127 + i, FAR_S)),
  ];
  const farLeaves = far.flatMap((k) => k.leaves), farBlooms = far.flatMap((k) => k.flowers), farHearts = far.flatMap((k) => k.hearts);
  const peaks = peakFlecks();
  const chun: WashPlan = {
    id: 'chun', t0: 0.3,
    lay: (m, g) => {
      const all = polygonSdf(g, shape);
      const end = field(m, g, {
        sat: (x, y) => 0.5 * smooth(1.2, -1.5, all[cellAt(g, x, y)] + 1.4 * (fbm(x / 5, y / 5, 93, 3) - 0.5)),
        ink: (x, y) => {
          const n = 0.7 + 0.6 * fbm(x / 7, y / 7, 94, 3);
          return [r3(0.045 * n * (0.6 + 0.4 * smooth(0, 30, y))), r3(0.09 * n)];
        },
        t: (x) => 0.3 + x / 200,
      });
      return end;
    },
  };
  const lay = (list: Swath[]) => (m: Float32Array, g: Grid) => list.reduce((end, sw) => Math.max(end, swath(m, g, sw)), 0);
  return [
    { id: 'chun', pigment: '花青', fine: '藤黄', box: SPRING.chun, cell: 0.25, start: 0, strokes: [], washes: [chun], dry: { start: 3, ramp: 2 }, end: 8 },
    {
      id: 'shanhua', pigment: '朱砂', fine: '胭脂', box: SPRING.cong, cell: 0.1, start: 0, strokes: [], dry: { start: 3.6, ramp: 1.5 }, end: 7,
      washes: [
        { id: 'shanhua', t0: Math.min(...blooms.map((d) => d.t)), lay: (m, g) => dabs(m, g, blooms, 0.4) },
        { id: 'xin', t0: Math.min(...hearts.map((d) => d.t)), lay: (m, g) => dabs(m, g, hearts, 0.45) },
      ],
    },
    // (the near thickets' leaves and stems, 花青 and 墨: under their flowers, over the bank's green)
    { id: 'cong', pigment: '花青', fine: '墨', box: SPRING.cong, cell: 0.12, start: 0, strokes: [], washes: [{ id: 'cong', t0: 0.3, lay: lay(leaves) }], dry: { start: 3, ramp: 2 }, end: 8 },
    {
      id: 'shanhua-an', pigment: '朱砂', fine: '胭脂', box: { x0: 166, y0: 38, w: 154, h: 22 }, cell: 0.1, start: 0, strokes: [], dry: { start: 3.6, ramp: 1.5 }, end: 7,
      washes: [
        { id: 'shanhua-an', t0: Math.min(...farBlooms.map((d) => d.t)), lay: (m, g) => dabs(m, g, farBlooms, 0.4) },
        { id: 'xin-an', t0: Math.min(...farHearts.map((d) => d.t)), lay: (m, g) => dabs(m, g, farHearts, 0.45) },
      ],
    },
    { id: 'chun-an', pigment: '花青', fine: '墨', box: { x0: 166, y0: 38, w: 154, h: 22 }, cell: 0.12, start: 0, strokes: [], washes: [{ id: 'chun-an', t0: Math.min(...farLeaves.map((d) => d.t0)), lay: lay(farLeaves) }], dry: { start: 3, ramp: 2 }, end: 8 },
    {
      id: 'shanhua-yuan', pigment: '朱砂', fine: '胭脂', box: { x0: 200, y0: 98, w: 120, h: 62 }, cell: 0.1, start: 0, strokes: [], dry: { start: 4.5, ramp: 1.5 }, end: 8,
      washes: [
        { id: 'shanhua-yuan', t0: Math.min(...peaks.flowers.map((d) => d.t)), lay: (m, g) => dabs(m, g, peaks.flowers, 0.4) },
        { id: 'yun-yuan', t0: Math.min(...peaks.drifts.map((d) => d.t)), lay: (m, g) => dabs(m, g, peaks.drifts, 0.85) },
        { id: 'xin-yuan', t0: Math.min(...peaks.hearts.map((d) => d.t)), lay: (m, g) => dabs(m, g, peaks.hearts, 0.45) },
      ],
    },
    plumRouge(plum),
    { id: 'qingmo', pigment: '花青', fine: '墨', box: SPRING.qingmo, cell: 0.3, start: 0, strokes: [], washes: qingmoWashes(), dry: { start: 3, ramp: 1.5 }, bind: 2, end: 9 },
    // (the morning's washes: the sky's grey gone but for the 烘托, the bank's 染 as it was, the water a breath)
    ...apart([morningSky(plum.blooms.map((b) => b.at)), bankWash(), waterWash(0.35, true)], 'chen-'),
  ];
}

/** the film's sheet's washes (the sky's, the bank's, the water's), each a level of its own over the box it covers —
 *  the film lays them on three cards at three depths (painted.ts): the sky with the far cliff, the bank with its tree,
 *  the water with the bridge */
export const WASHES = {
  tian: { x0: 0, y0: 36, w: SHEET.w, h: SHEET.h - 36 } as Box,
  an: { x0: 0, y0: 0, w: 104, h: 42 } as Box,
  shui: { x0: 0, y0: 0, w: SHEET.w, h: 64 } as Box,
};
function apart([sky, bank, water]: WashPlan[], pre: string): LevelPlan[] {
  const level = (id: keyof typeof WASHES, w: WashPlan): LevelPlan => ({ id: pre + id, box: WASHES[id], cell: 0.25, start: 0, strokes: [], washes: [w], dry: { start: 5, ramp: 3 }, end: 11 });
  return [level('tian', sky), level('an', bank), level('shui', water)];
}

/** the near bank's body (its card hides what lies behind it there: the water, laid on under it): inside its 染's
 *  ragged edge, whole 2 mm in */
export function bankBody(): (x: number, y: number) => [number, number] {
  const P = bankShape(BANK);
  return (x, y) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, ay] = P[j], [bx, by] = P[i], dx = bx - ax, dy = by - ay;
      const u = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-12));
      d = Math.min(d, Math.hypot(x - ax - u * dx, y - ay - u * dy));
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * dx) inside = !inside;
    }
    return [inside ? smooth(0, 2, d + 1.4 * (fbm(x / 5, y / 5, 71, 3) - 0.5)) : 0, 0];
  };
}

/** the frame with the tree painted dry (圈花, 老干如铁) or wet (淡墨湿笔, 没骨点花: plum.md §1 序) — two frames side by
 *  side in the lab to choose between; the wet one's strokes are named w:… (the compiled strokes are kept by name) */
export function duanqiaoPlan(style: PlumStyle = 'dry', o: DuanqiaoOpts = {}): FramePlan {
  const film = !!o.film;
  const plum = growOldPlum();
  const painted = paintOldPlum(plum, 7, style, film ? { falling: false } : {});
  const bank = paintBank(BANK);
  const bridge = paintBridge(BRIDGE);
  // the bridge's lines and the water's go down once its face's wash has dried
  const qiaoStrokes = [...bridge.strokes, ...paintWater(BRIDGE), ...paintFarBanks(BRIDGE)].map((s) => ({ ...s, after: Math.max(s.after ?? 0, 4.5) }));
  const shu = [...painted.tree, ...bank];
  // the flowers' white: left by the sky's wash, to the petals' outlines (圈花); or laid on it, 蛤粉 (the wet one)
  const white = style === 'wet' ? null : holes(bloomShadows(plum), []);
  // (how far a place is from the broken ends' outlines, mm)
  const brkD = (x: number, y: number) => Math.min(...bridge.breaks.map((P) => lineDist1(P, x, y)));
  const face: WashPlan = {
    // the bridge's face: a grey wash (the stone in the mist), a little darker at the break and toward the water,
    // gone into the mist toward the banks; the opening and the ring are left paper
    id: 'face', t0: 0.3,
    lay: (m, g) => {
      let t = 0.3;
      const B = BRIDGE, rr = B.r + B.ring;
      for (const poly of bridge.face) {
        t = Math.max(t, region(m, g, {
          // (写意: not a flat grey — deeper and paler by turns in a few broad patches, wetter in some (their water
          // stopping in a darker rim), deepest by the ring and the break and down at the water, where it runs out
          // ragged; a flat even grey with the ring cut out of it read as a cut-out)
          sdf: polygonSdf(g, poly), feather: 2.2, rag: 1.6, ragScale: 4,
          sat: (x, y) => 0.42 + 0.26 * fbm(x / 7, y / 5, 74, 2),
          ink: (x, y) => {
            const ring = Math.exp(-Math.max(0, Math.hypot(x - B.c[0], y - B.c[1]) - rr) / 2.5);
            const brk = Math.exp(-brkD(x, y) / 4);
            const ends = smooth(B.left[0] - 2, B.left[0] + 14, x) * smooth(B.right[0] + 2, B.right[0] - 14, x);
            const low = smooth(B.c[1] + 12, B.c[1], y);
            const patch = 0.25 + 1.1 * smooth(0.3, 0.72, fbm(x / 9, y / 6, 76, 3));
            return ink('淡', (0.3 + 0.35 * ring + 0.35 * brk + 0.35 * low) * patch * (0.3 + 0.7 * ends) * (0.8 + 0.4 * fbm(x / 4, y / 4, 75, 3)));
          },
          dir: 0, width: 8, speed: 200, t0: 0.3, front: 40, vary: [0.2, 0.45], varyScale: 5,
        }));
      }
      return t;
    },
  };
  // the broken faces, once the face is dry: the masonry's core where it broke, a darker grey than the face (次) — a
  // ragged band just inside each broken end, wider where a course broke deeper, and the ring's own broken end; and the
  // left half's broken face, seen (bridge.thick), darker still and uneven (the rubble core, the stones' ends in it)
  const duan: WashPlan = {
    id: 'duan', t0: 3.6,
    lay: (m, g) => {
      const sd = bridge.face.map((poly) => polygonSdf(g, poly)), th = polygonSdf(g, bridge.thick);
      const ring = (x: number, y: number) => {
        const d = Math.hypot(x - BRIDGE.c[0], y - BRIDGE.c[1]);
        return d > BRIDGE.r - 0.2 && d < BRIDGE.r + BRIDGE.ring + 0.2;
      };
      return field(m, g, {
        sat: (x, y) => {
          if (Math.abs(x - BRIDGE.c[0]) > 22 || y < BRIDGE.c[1] + 12 || y > BRIDGE.c[1] + BRIDGE.r + BRIDGE.ring + BRIDGE.deck + 3) return 0;
          if (th[cellAt(g, x, y)] < 0) return 0.55 * smooth(0, -0.25, th[cellAt(g, x, y)]);
          const d = brkD(x, y), w = 0.4 + 0.6 * fbm(x / 1.3, y / 1.3, 77, 2);
          const inside = Math.min(...sd.map((s) => s[cellAt(g, x, y)])) < 0.15 || ring(x, y);
          return inside ? 0.5 * smooth(w + 0.3, w - 0.15, d) : 0;
        },
        ink: (x, y) => ink('次', th[cellAt(g, x, y)] < 0 ? 0.45 + 0.5 * fbm(x / 0.6, y / 0.5, 79, 3) : 0.45 + 0.35 * fbm(x / 0.9, y / 0.9, 78, 2)),
        t: (x, y) => 3.6 + 0.02 * brkD(x, y),
      });
    },
  };
  const levels: LevelPlan[] = [
    style === 'wet'
      ? { id: 'hua', pigment: '蛤粉', box: boxOf(painted.flowers, 3), cell: 0.08, start: 0, strokes: painted.flowers, washes: [], dry: { start: FEN_DRY, ramp: 1.2 }, endAfter: 1 }
      : { id: 'hua', box: boxOf(painted.flowers, 3), cell: 0.08, start: 0, strokes: painted.flowers, washes: [], settle: { wait: 1.5, ramp: 2, hold: 1 } },
    style === 'wet'
      ? { id: 'shu', box: boxOf(shu, 6), cell: 0.15, start: 0, strokes: shu.map((s) => (s.part === '苔' ? { ...s, after: Math.max(s.after ?? 0, 7.3) } : s)), washes: [], dry: { start: 5.5, ramp: 1.5 }, end: 16 }
      : { id: 'shu', box: boxOf(shu, 6), cell: 0.15, start: 0, strokes: shu, washes: [], settle: { wait: 2, ramp: 2, hold: 1 } },
    { id: 'qiao', box: boxOf(qiaoStrokes, 4), cell: 0.15, start: 0, strokes: qiaoStrokes, washes: [face, duan], dry: { start: 2, ramp: 1.5 }, end: 16 },
    ...(film
      ? apart([skyWash(white, true), bankWash(), waterWash(1, true, true)], '')
      : [{
        id: 'zhong', box: { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h }, cell: 0.25, start: 0, strokes: [],
        washes: [skyWash(white), bankWash(), rainWash(9, white)], dry: { start: 5, ramp: 3 }, end: 15,
      }]),
    { id: 'yuan', pigment: '赭石', fine: '墨', box: { x0: 190, y0: 76, w: 130, h: 104 }, cell: 0.4, start: 0, strokes: [], washes: cliffWashes(film), dry: { start: 5, ramp: 3 }, bind: 2, end: 14 },
  ];
  if (film) {
    const light = filmLight();
    levels.push(
      { id: 'yu', box: { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h }, cell: 0.25, start: 0, strokes: [], washes: [rainWash(0.3, white, true)], dry: { start: 3, ramp: 2 }, end: 8 },
      { id: 'bian', pigment: '赭石', box: { x0: 192, y0: 86, w: 66, h: 80 }, cell: 0.25, start: 0, strokes: [], washes: [light.bian], dry: { start: 2.5, ramp: 1.5 }, end: 6 },
      { id: 'xia', pigment: '赭石', box: { x0: 0, y0: 44, w: SHEET.w, h: SHEET.h - 44 }, cell: 0.4, start: 0, strokes: [], washes: [light.xia], dry: { start: 3, ramp: 2 }, end: 8 },
      ...springLevels(plum),
    );
    // (the old plum's red right after its white, before the tree: in the morning the tree's ink hides what lies behind
    // it — the thickets at its foot — and the red is on the flowers in front of it)
    const ran = levels.findIndex((l) => l.id === 'ran');
    levels.splice(1, 0, ...levels.splice(ran, 1));
  }
  const wet = style === 'wet';
  return {
    id: (wet ? 'duanqiao-wet' : 'duanqiao') + (film ? '-film' : ''), label: wet ? '断桥孤梅(湿)' : '断桥孤梅',
    caption: wet
      ? '驿外断桥边,黄昏风雨:陆游的老梅从岸角的巨石后长出,长枝拖向断桥;桥外雾,雾上远崖一线瀑布,崖后天边一点赭石;淡墨湿笔的干,蛤粉的白梅,淡墨勾瓣,焦墨点蕊(第六版)'
      : '驿外断桥边:陆游的老梅立在坡石上,长枝拖向断桥;桥外雾,雾上远崖一线瀑布;天色烘染,花留白;老干枯笔,圈花(第四版)',
    sheet: SHEET, dur: wet ? 34 : 20,
    levels: wet ? levels.map((l) => ({ ...l, strokes: l.strokes.map((s) => ({ ...s, id: `w:${s.id}` })) })) : levels,
  };
}
