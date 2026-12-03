// 万山 (待到山花烂漫时; films/busuanzi-yongmei/docs/shots/v6.md): the range the cliff stands in, which the film has not shown until now —
// the camera draws back from her on the cliff's top, past the whole cliff and on, until the cliff is one small peak
// among many standing out of a sea of cloud at dawn: snow on their tops, the setting moon over them, the sun coming
// down them from behind us; then, from her, the red runs out over all of them (万山红遍; 红装素裹, 沁园春·雪) and holds.
// 李可染's 万山红遍 (1962–64: 朱砂 over 积墨) is the reference; the red is hers — 胭脂 over 蛤粉, as the cliff's 山花
// (pocai.ts) — so the mountains' flowers rhyme with her flowers.
//
// Four sheets, each laid out as the wide view sees it (VIEW: a sheet is that view's screen, 320 × 180 mm, y up; the
// film lays each on a card at its depth, films/busuanzi-yongmei/src/painted.ts): far (the snow peaks against the sky), mid (two
// masses either side of the cliff), and two near ones the camera passes on its way back and on its way down. Under
// each the cloud sea, white, the width of the frame and more (the sea seen in front of it: its card's body hides what
// is behind). Each sheet two levels:
//   <id>-mo   墨, with 花青 as its fine part: the rock — a wash as dark as it is, 积墨 dabs where it is darker — the
//             snow left white with 花青 in its shade, the shadows between the cloud's tops in the sea under it; done
//             before the film
//   <id>-hua  her red: 蛤粉 with 胭脂 over it, flecks in drifts on the slopes under the snow, each where the red's
//             wave reaches it (its time on the level's clock: bloomAt)
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { rng } from '@runzhi/engine/paint/plum/qishou';
import type { Box, FramePlan, LevelPlan } from '@runzhi/engine/paint/frame/plan';
import { dabs, fbm, field, vnoise, type Dab, type V2 } from '@runzhi/engine/paint/frame/swath';

const FOV = (35 * Math.PI) / 180;
/** the view the range is painted for: the frame 1800 m high on the cliff's face, centred 60 m left of the fall and 230
 *  m up it, the camera 420 m above that, its lens shifted to keep the frame (films/busuanzi-yongmei/src/stage.ts Eye: m) */
export const VIEW = (() => {
  const h = 1800, D = h / (2 * Math.tan(FOV / 2)), oy = 420;
  return { x: -60, y: 230 + oy, z: D, fov: FOV, ax: 0, ay: -oy / D };
})();
/** the cloud sea's top (m) */
export const SEA_Y = 50;
/** the snow's line (m): lower in the gullies, higher on the ribs */
const SNOW_Y = 360;
const F = 90 / Math.tan(FOV / 2);
/** where a height (m) at depth z (m) lies on the view's screen (mm) */
export const screenY = (y: number, z: number) => 90 + F * ((y - VIEW.y) / (VIEW.z - z) - VIEW.ay);

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const crease = (v: number) => Math.abs(2 * v - 1);
/** how far the ribs stand out of a peak's bulk (share of its half width) */
const RIB = 0.2;

/** a sheet of the range: its card's depth (m), its box (the view's mm), its ridge (summits and saddles along it, the
 *  view's mm; it runs down into the sea at its ends), how dark its ink is (the air between: far lighter), its 积墨's
 *  dabs (their length, mm), its levels' cells (the rock's, the flowers', mm) */
export interface Range {
  id: 'far' | 'mid' | 'nr' | 'nl';
  z: number;
  box: Box;
  ridge: V2[][];
  tone: number;
  dab: number;
  cell: [number, number];
  seed: number;
}

/** nearest first, as the film lays its cards: the two near ones a V opening on the cliff, the mid either side of it,
 *  the far snow peaks across the frame — the highest on the right, the moon setting beside it */
export const RANGES: Range[] = [
  {
    id: 'nl', z: 1100, box: { x0: -150, y0: -60, w: 640, h: 170 }, tone: 1, dab: 1.5, cell: [0.3, 0.2], seed: 41,
    ridge: [[
      [-150, 72], [-118, 80], [-86, 88], [-58, 84], [-32, 93], [-10, 99], [8, 92], [26, 86], [44, 90], [60, 92],
      [76, 80], [90, 70], [102, 72], [118, 56], [138, 41], [158, 30],
    ]],
  },
  {
    id: 'nr', z: 700, box: { x0: -120, y0: -40, w: 620, h: 145 }, tone: 0.9, dab: 1.3, cell: [0.3, 0.2], seed: 31,
    ridge: [[
      [174, 50], [196, 55], [214, 62], [232, 74], [246, 71], [270, 86], [292, 99], [306, 94], [322, 96], [344, 89],
      [370, 101], [400, 95], [430, 99], [470, 88], [500, 80],
    ]],
  },
  {
    id: 'mid', z: -1300, box: { x0: -90, y0: 40, w: 520, h: 100 }, tone: 0.62, dab: 1.0, cell: [0.25, 0.18], seed: 21,
    ridge: [
      [[-90, 92], [-62, 104], [-32, 112], [-6, 108], [20, 118], [44, 126], [66, 119], [88, 121], [108, 111], [126, 103], [141, 94], [150, 89]],
      [[186, 89], [204, 99], [222, 108], [244, 119], [262, 113], [283, 116], [305, 110], [330, 122], [352, 127], [380, 117], [410, 104], [430, 89]],
    ],
  },
  {
    id: 'far', z: -3300, box: { x0: -110, y0: 60, w: 560, h: 118 }, tone: 0.4, dab: 0.8, cell: [0.25, 0.18], seed: 11,
    ridge: [[
      [-110, 103], [-80, 120], [-50, 131], [-20, 125], [10, 139], [30, 134], [54, 149], [76, 133], [96, 138], [118, 128],
      [140, 134], [165, 124], [188, 131], [214, 126], [236, 133], [256, 150], [278, 163], [292, 171], [306, 162], [322, 166],
      [342, 146], [365, 137], [395, 126], [430, 113], [450, 103],
    ]],
  },
];

/** a row of cloud heads along x (u: x over their width): rounded tops of varied width and height, the notches between
 *  them sharp (0 … 1) */
const heads = (u: number, s: number) =>
  Math.abs(Math.sin(Math.PI * (u + 1.6 * fbm(u / 2.5, 0.5, s, 2)))) ** 0.55 * (0.3 + 0.7 * fbm(u / 1.7, 1.5, s + 1, 2));
/** the cloud sea's rows (seaRows): the first at a sheet's own depth, each next nearer by about SEA_ROW m at the near
 *  left sheet's depth, the farther the farther apart (as D^1.5: the far rows bigger masses), so on the screen they close
 *  up toward the horizon but less than the plane does; a row's heads up to SEA_HEAD of the gap to the next high, about
 *  SEA_WIDE times as wide — along a row, stretches of it lying flat and stretches heaped up */
const SEA_ROW = 70, SEA_HEAD = 0.55, SEA_WIDE = 4;

/** a sheet's shapes: its cloud line (where the sea's top is at its depth, mm), its snow's line, its skyline, and the
 *  summit whose slopes a point is on (its ribs run down from it) */
export function shapes(R: Range) {
  const foot = screenY(SEA_Y, R.z), snow = screenY(SNOW_Y, R.z), s = R.seed;
  // the cloud sea before the mountain: rows of heads, from its foot down to the sheet's bottom (y their line, a their
  // heads' height, w their width, mm)
  const rows: { y: number; a: number; w: number }[] = [];
  for (let z = R.z, k = 0; ; k++) {
    const D = VIEW.z - z, y = screenY(SEA_Y, z), dz = SEA_ROW * (D / 1754) ** 1.5 * (0.6 + 0.8 * vnoise(1.7 * k, 2.5, s + 63));
    const gap = y - screenY(SEA_Y, z + dz);
    rows.push({ y, a: SEA_HEAD * gap, w: SEA_WIDE * SEA_HEAD * gap * (0.7 + 0.8 * vnoise(0.91 * k, 3.3, s + 62)) });
    if (y < R.box.y0 || D - dz < 200) break;
    z += dz;
  }
  const edges = new Map<number, Float64Array>();
  /** the rows' top edges at x (the farthest first) and how heaped each is there (0 flat … 1) */
  const seaRows = (x: number) => {
    let e = edges.get(x);
    if (!e) {
      const n = rows.length;
      e = new Float64Array(2 * n);
      for (let k = 0; k < n; k++) {
        const heap = 0.08 + 0.92 * smooth(0.3, 0.72, fbm(x / (6 * rows[k].w), 0.5 + 1.37 * k, s + 61, 2));
        e[k] = rows[k].y + rows[k].a * heap * (heads(x / rows[k].w, s + 60 + k) - 0.35);
        e[n + k] = heap;
      }
      edges.set(x, e);
    }
    return e;
  };
  /** the sea's shade at a point (0 … 1): on the row whose surface shows there, deepening down from its heads' tops to
   *  the trough behind the next row's heads, which stand white against it — deep behind high heads, little behind flat;
   *  in patches along a row, not a band across the frame */
  const seaShade = (x: number, y: number) => {
    const e = seaRows(x), n = rows.length;
    let k = n - 1;
    while (k >= 0 && e[k] < y) k--;
    if (k < 0) return 0;
    const below = k + 1 < n ? e[k + 1] : rows[k].y - rows[k].a * 2, heap = k + 1 < n ? e[n + k + 1] : 0.5;
    const u = (y - below) / Math.max(0.3, e[k] - below);
    return smooth(0.9, 0.15, u) * (0.1 + 0.9 * heap) * smooth(0.28, 0.62, fbm(x / (3 * rows[k].w), k * 0.7, s + 59, 2));
  };
  // (between a saddle and a summit the slope concave — steep under the summit, easing into the saddle; crags along
  // it as high as it is over the sea)
  const crag = (x: number, hgt: number) => hgt * (0.035 * (crease(vnoise(x / 1.8, 0.5, s)) - 0.5) + 0.07 * (fbm(x / 7, 1.5, s + 1, 3) - 0.5));
  const ridgeY = (L: V2[], x: number) => {
    if (x <= L[0][0] || x >= L[L.length - 1][0]) return -1e9;
    let i = 1;
    while (x > L[i][0]) i++;
    const [ax, ay] = L[i - 1], [bx, by] = L[i], u = (x - ax) / (bx - ax);
    // (concave toward the higher end)
    return by > ay ? ay + (by - ay) * u ** 1.6 : by + (ay - by) * (1 - u) ** 1.6;
  };
  // (the skyline: the ridges over the sea, or where there are none, the sea's first row of heads)
  const sky = (x: number) => {
    let y = -1e9;
    for (const L of R.ridge) y = Math.max(y, ridgeY(L, x));
    return Math.max(seaRows(x)[0], y < foot ? -1e9 : y + crag(x, y - foot));
  };
  // the summits: the ridge's points higher than both their neighbours, and between each two the saddle (the lowest
  // point between them). A point's summit is the one whose saddles it lies between — near a saddle, both (weighted:
  // the ribs of the one go over into the other's, no seam)
  const summits = R.ridge.map((L) => L.filter((p, i) => i > 0 && i < L.length - 1 && p[1] > L[i - 1][1] && p[1] > L[i + 1][1]));
  const saddles = R.ridge.map((L, k) =>
    summits[k].slice(1).map((b, j) => {
      const a = summits[k][j], between = L.filter((p) => p[0] > a[0] && p[0] < b[0]);
      return between.reduce((m, p) => (p[1] < m[1] ? p : m), between[0] ?? a);
    }),
  );
  const BLEND = 4;
  const summitsAt = (x: number): [V2, number][] => {
    for (let k = 0; k < R.ridge.length; k++) {
      const L = R.ridge[k], sm = summits[k], sd = saddles[k];
      if (!sm.length || x < L[0][0] || x > L[L.length - 1][0]) continue;
      let j = 0;
      while (j < sd.length && x > sd[j][0]) j++;
      // (j: the summit whose saddles x lies between; the saddle nearest it decides the blend)
      const dl = j > 0 ? x - sd[j - 1][0] : 1e9, dr = j < sd.length ? sd[j][0] - x : 1e9;
      if (dl < BLEND) {
        const w = 0.5 + 0.5 * smooth(0, BLEND, dl);
        return [[sm[j], w], [sm[j - 1], 1 - w]];
      }
      if (dr < BLEND) {
        const w = 0.5 + 0.5 * smooth(0, BLEND, dr);
        return [[sm[j], w], [sm[j + 1], 1 - w]];
      }
      return [[sm[j], 1]];
    }
    return [];
  };
  return { foot, snow, sky, summitsAt, seaTop: (x: number) => seaRows(x)[0], seaShade };
}

/** what is at a point of a sheet: sky, cloud (the sea), snow or rock; how dark the rock is (0 lit … 1 black), how deep
 *  in shade the snow is (0 … 1), how far up the slope (0 at the sea … 1 at the top) */
interface At {
  kind: 'sky' | 'sea' | 'snow' | 'rock';
  dark: number;
  shade: number;
  up: number;
  /** on a rib's crest 1 … down a gully 0 */
  ribs: number;
}

/** the sun, behind us to the left and low (x right, y up, toward us) */
const SUN = (() => {
  const v = [-0.5, 0.32, 0.8], l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

export function rangeAt(R: Range) {
  const S = shapes(R), s = R.seed;
  // the ribs: running down from each top, spreading as they go (the angle from the top), wandering; the gullies
  // between them (ribs 1 on a crest … 0 down a gully)
  const ribsOf = (p: V2, x: number, y: number) => {
    const below = Math.max(0, p[1] - y), hgt = p[1] - S.foot;
    const a = (x - p[0]) / (below + 0.25 * hgt) + 0.25 * (fbm(x / 14, y / 22, s + 3, 3) - 0.5);
    const ribs = crease(vnoise(a * 5.5, below / 30, s + 4)), fine = crease(vnoise(a * 14, below / 12, s + 5));
    const bulk = 0.8 * hgt * Math.max(0, 1 - ((x - p[0]) / (1.6 * hgt)) ** 2) ** 1.5;
    return { ribs, h: bulk + RIB * hgt * (0.7 * ribs + 0.3 * fine) * smooth(0, 6, below) };
  };
  // the ribs (1 on a crest … 0 down a gully) and how far the face stands out (mm, toward us): the mass bulging under
  // its summit, the ribs on it
  const ribsAt = (x: number, y: number) => {
    let ribs = 0, h = 0;
    for (const [p, w] of S.summitsAt(x)) {
      const q = ribsOf(p, x, y);
      ribs += w * q.ribs;
      h += w * q.h;
    }
    return { ribs, h };
  };
  const relief = (x: number, y: number) => ribsAt(x, y).h;
  return (x: number, y: number): At => {
    const top = S.sky(x);
    if (y > top) return { kind: 'sky', dark: 0, shade: 0, up: 1, ribs: 0 };
    // (the sea's top: its first row's heads, the mountain's foot into them)
    if (y < S.seaTop(x)) return { kind: 'sea', dark: 0, shade: 0, up: 0, ribs: 0 };
    const e = 0.4, h = relief(x, y), nx = -(relief(x + e, y) - h) / e, ny = -(relief(x, y + e) - h) / e, nl = Math.hypot(nx, ny, 1);
    const lit = Math.max(0, (nx * SUN[0] + ny * SUN[1] + SUN[2]) / nl);
    const up = clamp01((y - S.foot) / Math.max(4, top - S.foot));
    // the snow: over its line (higher on the ribs' crests, down the gullies), on what is not too steep; a rim on top
    const ribs = ribsAt(x, y).ribs, gully = 1 - ribs;
    const line = S.snow + (S.snow - S.foot) * (0.25 * (fbm(x / 30, y / 20, s + 7, 3) - 0.5) - 0.35 * gully + 0.15);
    const steep = Math.hypot(nx, ny);
    const snow = smooth(line - 1.2, line + 1.2, y) * (1 - smooth(1.1, 1.9, steep)) + smooth(0.9, 0.2, top - y);
    if (snow > 0.5) return { kind: 'snow', dark: 0, shade: clamp01(1.25 * (0.75 - lit)), up, ribs };
    // the rock: dark where it turns from the sun, the gullies darker, the masses darker and lighter; darker low (the
    // forest), but for the mist over the sea
    const mass = 0.3 * (fbm(x / 26, y / 18, s + 8, 3) - 0.5);
    const dark = clamp01(0.95 - 0.9 * lit + 0.25 * gully + mass + 0.15 * (1 - up));
    return { kind: 'rock', dark, shade: 0, up, ribs };
  };
}

/** a level's grid's cells' At, made once per grid */
const atlases = new Map<string, At[]>();
function atlasOf(R: Range, g: { W: number; H: number; x0: number; y0: number; cell: number }) {
  const key = `${R.id}:${g.W}x${g.H}@${g.x0},${g.y0},${g.cell}`;
  let a = atlases.get(key);
  if (a) return a;
  const at = rangeAt(R);
  a = [];
  for (let cy = 0; cy < g.H; cy++) for (let cx = 0; cx < g.W; cx++) a.push(at(g.x0 + (cx + 0.5) * g.cell, g.y0 + (cy + 0.5) * g.cell));
  atlases.set(key, a);
  return a;
}
const cellOf = (g: { W: number; x0: number; y0: number; cell: number }, x: number, y: number) => Math.floor((y - g.y0) / g.cell) * g.W + Math.floor((x - g.x0) / g.cell);

/** the mist over the sea: the rock's ink going out into it over its foot (1 clear … 0 gone) */
const mistOf = (R: Range) => {
  const S = shapes(R);
  return (x: number, y: number) => smooth(S.foot - 1, S.foot + 7 + 3 * (fbm(x / 18, y / 9, R.seed + 9, 3) - 0.5) * 2, y);
};

/** the 积墨 dabs on the rock of a sheet: layer i (each over the last once it is dry, only where the rock is darker
 *  than the last's) — upright, in strands down the slope, the light left between; fewer and paler going down into
 *  the mist over the sea */
function rockDabs(R: Range, i: number): Dab[] {
  const L = [
    { t0: 5, from: 0.3, k: [0.25, 0.45], sat: 0.42 },
    { t0: 9.5, from: 0.55, k: [0.35, 0.55], sat: 0.4 },
    { t0: 14, from: 0.75, k: [0.5, 0.6], sat: 0.38 },
  ][i];
  const at = rangeAt(R), S = shapes(R), mist = mistOf(R), r = rng(R.seed * 100 + 7 * i), U = (a: number, b: number) => a + (b - a) * r();
  const out: Dab[] = [], sp = 0.55 * R.dab, x0 = R.box.x0, x1 = R.box.x0 + R.box.w;
  for (let x = x0; x < x1; x += sp) {
    const cx0 = x + U(-0.35, 0.35) * sp;
    let y = S.sky(cx0) - U(0.3, 1.5);
    while (y > S.foot - 2) {
      const long = R.dab * U(0.6, 1.3), cy = y - long / 2, cx = cx0 + 0.25 * R.dab * Math.sin(cy / 5 + x);
      const w = at(cx, cy);
      if (w.kind === 'rock') {
        const m = mist(cx, cy), p = smooth(L.from, L.from + 0.25, w.dark) * m * (0.5 + 0.5 * smooth(0.3, 0.65, vnoise(cx / (3 * R.dab), cy / (5 * R.dab), R.seed + 20 + i)));
        if (r() < p)
          out.push({
            x: r3(cx), y: r3(cy), long: r3(long), wide: r3(long * U(0.45, 0.62)), angle: r3(Math.PI / 2 + U(-0.15, 0.15)), sat: L.sat,
            t: r3(L.t0 + (180 - cy) / 120 + (cx - x0) / 3000), ink: [r3(R.tone * (L.k[0] + L.k[1] * w.dark) * (0.3 + 0.7 * m)), 0.01],
          });
      }
      y -= long * U(1.0, 1.7);
    }
  }
  return out;
}

/** the ridges' reach across a sheet (mm) */
const extent = (R: Range): [number, number] => {
  const xs = R.ridge.flat().map((p) => p[0]);
  return [Math.max(R.box.x0, Math.min(...xs)), Math.min(R.box.x0 + R.box.w, Math.max(...xs))];
};

/** a fleck of her red (pocai.ts blooms): a dot of 蛤粉 and 胭脂 over the white — on a mass of them little white,
 *  so the rock's ink shows through and the red is deep (crimson massed, not pink), the 胭脂 heavy; `air` the far
 *  ones' paling (0 … 1); `deep` how far in the rock's shade (0 on a lit face: the white full, the red bright … 1 in a
 *  gully: the white thin, the ink through it, the red dark) */
function fleckOf(dots: Dab[], r: () => number, x: number, y: number, t: number, s: number, air: number, deep: number) {
  const U = (a: number, b: number) => a + (b - a) * r(), ang = U(0, Math.PI), e = U(0.7, 0.95), fen = (1.1 - 0.75 * deep) * air;
  dots.push({ x: r3(x), y: r3(y), long: r3(1.06 * s), wide: r3(1.06 * s * e), angle: r3(ang), sat: 0.8, t: r3(t), ink: [r3(fen), 0] });
  dots.push({ x: r3(x), y: r3(y), long: r3(s), wide: r3(s * e), angle: r3(ang), sat: 0.92, t: r3(t + 0.04), ink: [r3(fen), r3(U(4.2, 5.2) * (1 + 0.15 * deep) * air)] });
}

/** her red on a sheet: flecks massed along the spurs that run down from the tops (the ribs' crests; the gullies between
 *  left dark), more on some spurs than on others, thinner in patches (the rock between), between the sea and the snow
 *  — more and larger on the near sheets, paler and fewer far off; bright on the faces to the sun, dark in their shade;
 *  each comes as the wave reaches it (bloomAt: its time on the level's clock, s) */
export function rangeFlecks(R: Range, bloomAt: (x: number, y: number) => number): Dab[] {
  const at = rangeAt(R), S = shapes(R), r = rng(R.seed * 100 + 91), U = (a: number, b: number) => a + (b - a) * r();
  const size = R.dab * 0.7, air = 0.45 + 0.55 * R.tone, dots: Dab[] = [];
  const along = (x: number, y: number, ribs: number) => 0.65 * ribs + 0.35 * fbm(x / (5 * R.dab), y / (3 * R.dab), R.seed + 30, 3);
  const clump = (x: number, y: number) => fbm(x / 28, y / 20, R.seed + 31, 2);
  // (in a mass they lie a third of a fleck's area apart, so they merge, the dark between them here and there)
  const [x0, x1] = extent(R), h = Math.max(S.snow, S.foot + 6) + 6 - S.foot - 1;
  const n = Math.round(((x1 - x0) * h) / (size * size * 0.3));
  for (let j = 0; j < n; j++) {
    const x = x0 + (x1 - x0) * r(), y = S.foot + 1 + h * r();
    const w = at(x, y);
    if (w.kind !== 'rock') continue;
    const thin = 0.55 + 0.45 * smooth(0.32, 0.6, fbm(x / (2.5 * R.dab), y / (1.8 * R.dab), R.seed + 32, 2));
    const p = smooth(0.36, 0.56, along(x, y, w.ribs)) * smooth(0.22, 0.42, clump(x, y)) * smooth(0.02, 0.15, w.up) * thin * air;
    if (r() > p) continue;
    const deep = clamp01(1.15 * w.dark - 0.1 + 0.3 * (r() - 0.5));
    fleckOf(dots, r, x, y, bloomAt(x, y) + 0.12 * r(), size * (r() < 0.05 ? U(1.5, 2) : U(0.5, 1.15)), air, deep);
  }
  return dots;
}

/** her red on the cliff (百丈冰's sheet, bingya.ts kindAt), as the range's view sees it (the cliff's own 山花,
 *  pocai.ts, are too small to be seen from it) — hers, so the most of it and the richest: massed over the rock in
 *  drifts down the face (more where it is lit), the 胭脂 heavier than the range's; none on the ice and the snow nor
 *  down in the mist at the foot */
export function cliffFlecks(kindAt: (x: number, y: number) => { kind: string; dark: number }, bloomAt: (x: number, y: number) => number): Dab[] {
  const r = rng(1931), U = (a: number, b: number) => a + (b - a) * r(), dots: Dab[] = [], size = 4.6;
  const n = Math.round((320 * 150) / (size * size * 0.3));
  for (let j = 0; j < n; j++) {
    const x = 320 * r(), y = 22 + 150 * r(), k = kindAt(x, y);
    if (k.kind !== 'rock') continue;
    const p = smooth(0.3, 0.55, 0.45 * (1 - k.dark) + 0.55 * fbm(x / 7, y / 16, 1932, 3)) * smooth(0.26, 0.46, fbm(x / 40, y / 30, 1933, 2)) * smooth(30, 46, y);
    if (r() > p) continue;
    const deep = clamp01(1.1 * k.dark - 0.15 + 0.3 * (r() - 0.5));
    fleckOf(dots, r, x, y, bloomAt(x, y) + 0.12 * r(), size * (r() < 0.05 ? U(1.4, 1.8) : U(0.55, 1.15)), 1.12, deep);
  }
  return dots;
}

/** when the first and the last of some dabs come (s) */
const first = (d: Dab[]) => d.reduce((m, q) => Math.min(m, q.t), Infinity);
const last = (d: Dab[]) => d.reduce((m, q) => Math.max(m, q.t), 0);

/** the cliff's level of her red (cliffFlecks), on its sheet */
export function cliffHuaLevel(kindAt: (x: number, y: number) => { kind: string; dark: number }, bloomAt: (x: number, y: number) => number): LevelPlan {
  const dots = cliffFlecks(kindAt, bloomAt);
  return {
    id: 'cliff-hua', pigment: '蛤粉', fine: '胭脂', box: { x0: 0, y0: 15, w: 320, h: 160 }, cell: 0.5, start: 0, strokes: [],
    washes: dots.length ? [{ id: 'hua', t0: first(dots), lay: (m, g) => dabs(m, g, dots, 0.3) }] : [],
    dry: { start: 0.15, ramp: 0.4 }, end: last(dots) + 3,
  };
}

/** a sheet's painting: its rock and snow (done before the film), its flowers (on its own clock: bloomAt) */
export function qianshanPlan(R: Range, bloomAt: (x: number, y: number) => number): FramePlan {
  const S = shapes(R), mist = mistOf(R), s = R.seed;
  const top = Math.max(...R.ridge.flat().map((p) => p[1])) + 3;
  const mo: Box = { x0: R.box.x0, y0: R.box.y0, w: R.box.w, h: top - R.box.y0 };
  const [x0, x1] = extent(R), hua: Box = { x0: x0 - 2, y0: S.foot - 1, w: x1 - x0 + 4, h: Math.min(top, S.snow + 12) - (S.foot - 1) };
  const flecks = rangeFlecks(R, bloomAt);
  const levels: LevelPlan[] = [
    {
      id: `${R.id}-hua`, pigment: '蛤粉', fine: '胭脂', box: hua, cell: R.cell[1], start: 0, strokes: [],
      washes: flecks.length ? [{ id: 'hua', t0: first(flecks), lay: (m, g) => dabs(m, g, flecks, 0.3) }] : [],
      dry: { start: 0.15, ramp: 0.4 }, end: last(flecks) + 3,
    },
    {
      id: `${R.id}-mo`, fine: '花青', box: mo, cell: R.cell[0], start: 0, strokes: [], dry: { start: 3, ramp: 2 }, bind: 2, end: 22,
      washes: [
        {
          // the rock as dark as it is, the snow and the sea kept dry; the water on into the mist over the sea
          id: 'rock', t0: 0.3,
          lay: (m, g) => {
            const A = atlasOf(R, g);
            return field(m, g, {
              sat: (x, y) => (A[cellOf(g, x, y)].kind === 'rock' ? 0.72 * mist(x, y) + 0.1 : 0),
              ink: (x, y) => {
                const d = A[cellOf(g, x, y)].dark, k = R.tone * (0.85 + 0.3 * fbm(x / 10, y / 10, s + 40, 3)) * mist(x, y);
                return [r3(k * (0.05 + 0.32 * d ** 1.4)), r3(0.012 + 0.02 * d)];
              },
              t: (x, y) => 0.3 + (top - y) / 60 + (x - R.box.x0) / 2000,
            });
          },
        },
        ...[0, 1, 2].map((i) => ({
          id: `jimo-${i + 1}`, t0: [5, 9.5, 14][i],
          lay: (m: Float32Array, g: { W: number; H: number; x0: number; y0: number; cell: number }) => {
            const A = atlasOf(R, g), end = dabs(m, g, rockDabs(R, i));
            for (let k = 0; k < g.W * g.H; k++) if (A[k].kind !== 'rock') m[4 * k] = 0;
            return end;
          },
        })),
        {
          // 花青: the snow in its shade (the faces turned from the sun), and the cloud sea's troughs, behind each row's
          // heads (seaShade: the heads left white against it) — with a breath of 墨, soft-edged
          id: 'qing', t0: 17,
          lay: (m, g) => {
            const A = atlasOf(R, g);
            return field(m, g, {
              sat: (x, y) => {
                const a = A[cellOf(g, x, y)];
                if (a.kind === 'snow') return 0.5 * smooth(0.05, 0.35, a.shade);
                if (a.kind !== 'sea') return 0;
                return 0.7 * S.seaShade(x, y);
              },
              ink: (x, y) => {
                const a = A[cellOf(g, x, y)];
                if (a.kind === 'snow') return [0, r3(R.tone * 0.12 * a.shade * (0.8 + 0.4 * fbm(x / 6, y / 6, s + 51, 2)))];
                const k = S.seaShade(x, y), air = 0.4 + 0.6 * R.tone;
                return [r3(0.018 * air * k), r3((0.05 + 0.17 * k) * air)];
              },
              t: (x, y) => 17 + (top - y) / 80,
            });
          },
        },
      ],
    },
  ];
  return { id: `qianshan-${R.id}`, label: '万山', caption: `万山·${R.id}`, sheet: { w: R.box.w, h: R.box.h }, dur: 24, levels };
}

/** a sheet's body (body.ts): its mountains and the sea under them, soft over a few tenths of a mm at the skyline */
export function qianshanBody(R: Range) {
  const S = shapes(R);
  return (x: number, y: number): [number, number] => [smooth(0.15, -0.15, y - S.sky(x)), 0];
}
