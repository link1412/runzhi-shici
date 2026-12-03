// The wash brush on a level's grid (定妆, films/busuanzi-yongmei/docs/paint/frames.md): what a broad soft brush leaves as it passes —
// made into a wash pass's map (media/wash.ts) on the CPU, ahead of the sim. Two ways to lay it:
//   swath   one stroke along a path: its width, how wet, its ink, all along it; the brush arrives at each part
//           in turn at its speed; dry, the hair's clumps leave streaks (擦, 飞白)
//   region  a shape filled the way a painter fills it — stroke after stroke across it, each a little later than
//           the last — its edge soft or hard, its tone wherever the painter wants it
// A cell keeps what the wettest stroke over it gave (one pass is one go of the brush; a wash over a dry wash is
// another pass). Deterministic: seeded noise only.

export type V2 = [number, number];

/** a level's sim grid: cells across and up, its min corner and cell size (mm) */
export interface Grid {
  W: number;
  H: number;
  x0: number;
  y0: number;
  cell: number;
}

export type Along<T> = T | ((s: number) => T);
const at = <T>(v: Along<T>, s: number): T => (typeof v === 'function' ? (v as (s: number) => T)(s) : v);

/** an empty pass map for a grid */
export const passMap = (g: Grid) => new Float32Array(g.W * g.H * 4);

// ------------------------------------------------------------------------------------------------ noise

function hash2(x: number, y: number, seed: number) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** value noise in [0, 1], smooth, unit cells */
export function vnoise(x: number, y: number, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** fractal value noise in [0, 1] */
export function fbm(x: number, y: number, seed = 0, oct = 4) {
  let s = 0, w = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += w * vnoise(x, y, seed + 17 * i);
    n += w;
    x *= 2.03;
    y *= 2.03;
    w *= 0.5;
  }
  return s / n;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** the hair's streaks across a dry stroke: 1 inked … 0 a gap; `dry` 0 none … 1 mostly gaps. Long along the
 *  stroke (a clump stays a clump), fine across it (clumps ≈ 0.3–0.6 mm). */
export function streak(along: number, across: number, dry: number, seed: number) {
  if (dry <= 0) return 1;
  const n = 0.65 * vnoise(across / 0.45, along / 9, seed) + 0.35 * vnoise(across / 0.18, along / 3, seed + 5);
  return smooth(dry - 0.12, dry + 0.12, n);
}

// ------------------------------------------------------------------------------------------------ write

/** keep in the map at cell k the wetter of what it has and (sat, t, ink) */
function put(m: Float32Array, k: number, sat: number, t: number, c: number, f: number) {
  const o = 4 * k;
  if (sat <= m[o] + 1e-6) return;
  m[o] = sat;
  m[o + 1] = t;
  m[o + 2] = c;
  m[o + 3] = f;
}

// ------------------------------------------------------------------------------------------------ swath

export interface Swath {
  /** centre line, sheet mm (dense enough to read as the curve: points every few mm) */
  path: V2[];
  /** width (mm) along it, s ∈ [0, 1] by length */
  width: Along<number>;
  /** the saturation the brush brings the paper to (≈ 0.3 a damp brush … 1 soaked … 1.3 water left standing) */
  sat: Along<number>;
  /** ink per unit water: coarse, fine */
  ink: Along<V2>;
  /** when it starts (s) and how fast it goes (mm/s) */
  t0: number;
  speed: number;
  /** how much of the half width fades at the sides (default 0.3): one number, or [left, right] of the way it goes
   *  (a 侧锋 swath: the tip's side crisp, the belly's soft) */
  soft?: number | V2;
  /** across it (a ∈ [−1, 1], −1 its right side, +1 its left): the share of the water and of the ink there (侧锋:
   *  the tip carries the ink, the belly the water) */
  satAcross?: (a: number) => number;
  inkAcross?: (a: number) => number;
  /** how dry (hair streaks, default 0) */
  dry?: Along<number>;
  /** the sides' wander: share of the width (default 0.08) */
  rag?: number;
  /** how unevenly it lets go of water and ink (share, ±; default 0.1, 0.2) */
  vary?: [number, number];
  seed?: number;
  /** where it may go (by cell index; a 斧劈 stroke kept to its own facet): false leaves the cell alone */
  keep?: (k: number) => boolean;
}

/** lay a swath into a pass map; returns when the brush leaves the sheet (s) */
export function swath(m: Float32Array, g: Grid, sw: Swath): number {
  // the path, resampled finer than a cell
  const P0 = sw.path;
  if (P0.length < 2) return sw.t0;
  const P: V2[] = [P0[0]];
  for (let i = 1; i < P0.length; i++) {
    const [ax, ay] = P0[i - 1], [bx, by] = P0[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (2 * g.cell)));
    for (let j = 1; j <= n; j++) P.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
  }
  const n = P.length, acc = [0];
  for (let i = 1; i < n; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = acc[n - 1] || 1e-6;
  const rag = sw.rag ?? 0.08, seed = sw.seed ?? 1;
  const [softR, softL] = typeof sw.soft === 'number' || sw.soft === undefined ? [sw.soft ?? 0.3, sw.soft ?? 0.3] : sw.soft;
  let wMax = 0;
  for (let i = 0; i <= 32; i++) wMax = Math.max(wMax, at(sw.width, i / 32));
  const r = wMax * (0.5 + rag) + g.cell;
  // the cells near it: for each, the nearest point of the path (its length along, and which side)
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (const [x, y] of P) {
    bx0 = Math.min(bx0, x);
    by0 = Math.min(by0, y);
    bx1 = Math.max(bx1, x);
    by1 = Math.max(by1, y);
  }
  const cx0 = Math.max(0, Math.floor((bx0 - r - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((bx1 + r - g.x0) / g.cell));
  const cy0 = Math.max(0, Math.floor((by0 - r - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((by1 + r - g.y0) / g.cell));
  if (cx1 < cx0 || cy1 < cy0) return sw.t0 + L / sw.speed;
  const bw = cx1 - cx0 + 1, bh = cy1 - cy0 + 1;
  const bestD = new Float32Array(bw * bh).fill(1e9), bestS = new Float32Array(bw * bh), bestA = new Float32Array(bw * bh);
  for (let i = 0; i + 1 < n; i++) {
    const [ax, ay] = P[i], [qx, qy] = P[i + 1];
    const dx = qx - ax, dy = qy - ay, l2 = dx * dx + dy * dy || 1e-12, ll = Math.sqrt(l2);
    const sx0 = Math.max(cx0, Math.floor((Math.min(ax, qx) - r - g.x0) / g.cell)), sx1 = Math.min(cx1, Math.ceil((Math.max(ax, qx) + r - g.x0) / g.cell));
    const sy0 = Math.max(cy0, Math.floor((Math.min(ay, qy) - r - g.y0) / g.cell)), sy1 = Math.min(cy1, Math.ceil((Math.max(ay, qy) + r - g.y0) / g.cell));
    for (let cy = sy0; cy <= sy1; cy++) {
      const py = g.y0 + (cy + 0.5) * g.cell;
      for (let cx = sx0; cx <= sx1; cx++) {
        const px = g.x0 + (cx + 0.5) * g.cell;
        const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1);
        const d = Math.hypot(px - ax - dx * u, py - ay - dy * u);
        const b = (cy - cy0) * bw + (cx - cx0);
        if (d < bestD[b]) {
          bestD[b] = d;
          bestS[b] = acc[i] + u * ll;
          bestA[b] = ((px - ax) * -dy + (py - ay) * dx) / ll >= 0 ? d : -d;
        }
      }
    }
  }
  const [vw, vi] = sw.vary ?? [0.1, 0.2];
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const b = (cy - cy0) * bw + (cx - cx0), d = bestD[b];
      if (d >= r || (sw.keep && !sw.keep(cy * g.W + cx))) continue;
      const sl = bestS[b], s = sl / L, across = bestA[b];
      const hw = 0.5 * at(sw.width, s) * (1 + rag * (2 * vnoise(sl / 6, across > 0 ? 1.5 : 7.5, seed) - 1));
      if (d >= hw) continue;
      const a = across / hw, soft = a > 0 ? softL : softR;
      let c = soft > 0 ? 1 - smooth(1 - soft, 1, d / hw) : 1;
      c *= streak(sl, across, at(sw.dry ?? 0, s), seed);
      if (c <= 0.01) continue;
      const hwm = Math.max(hw, 1);
      const nw = (1 + vw * (2 * vnoise(sl / (3 * hwm), across / hwm, seed + 101) - 1)) * (sw.satAcross ? sw.satAcross(a) : 1);
      const ni = (1 + vi * (2 * vnoise(sl / (3 * hwm), across / hwm, seed + 202) - 1)) * (sw.inkAcross ? sw.inkAcross(a) : 1);
      const ink = at(sw.ink, s);
      put(m, cy * g.W + cx, at(sw.sat, s) * c * nw, sw.t0 + sl / sw.speed, ink[0] * ni, ink[1] * ni);
    }
  return sw.t0 + L / sw.speed;
}

// ------------------------------------------------------------------------------------------------ region

/** signed distance (mm, negative inside) to a polygon's edge, per cell of the grid — exact for the
 *  polygon's edges (cells are tested against every edge near them: fine for the few hundred edges a shape has) */
export function polygonSdf(g: Grid, poly: V2[]): Float32Array {
  const out = new Float32Array(g.W * g.H).fill(1e9);
  const n = poly.length;
  // inside: even–odd per row
  const inside = new Uint8Array(g.W * g.H);
  for (let cy = 0; cy < g.H; cy++) {
    const py = g.y0 + (cy + 0.5) * g.cell, xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n];
      if ((ay <= py && by > py) || (by <= py && ay > py)) xs.push(ax + ((py - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const c0 = Math.max(0, Math.ceil((xs[j] - g.x0) / g.cell - 0.5)), c1 = Math.min(g.W - 1, Math.floor((xs[j + 1] - g.x0) / g.cell - 0.5));
      for (let cx = c0; cx <= c1; cx++) inside[cy * g.W + cx] = 1;
    }
  }
  // distance: a band around each edge, then the rest by the two-pass chamfer from the band
  const band = 24 * g.cell;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
    const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - band - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((Math.max(ax, bx) + band - g.x0) / g.cell));
    const cy0 = Math.max(0, Math.floor((Math.min(ay, by) - band - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((Math.max(ay, by) + band - g.y0) / g.cell));
    for (let cy = cy0; cy <= cy1; cy++) {
      const py = g.y0 + (cy + 0.5) * g.cell;
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = g.x0 + (cx + 0.5) * g.cell;
        const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1);
        const d = Math.hypot(px - ax - dx * u, py - ay - dy * u);
        const k = cy * g.W + cx;
        if (d < out[k]) out[k] = d;
      }
    }
  }
  const W = g.W, H = g.H, c1 = g.cell, c2 = g.cell * Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      let v = out[k];
      if (x > 0) v = Math.min(v, out[k - 1] + c1);
      if (y > 0) {
        v = Math.min(v, out[k - W] + c1);
        if (x > 0) v = Math.min(v, out[k - W - 1] + c2);
        if (x + 1 < W) v = Math.min(v, out[k - W + 1] + c2);
      }
      out[k] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const k = y * W + x;
      let v = out[k];
      if (x + 1 < W) v = Math.min(v, out[k + 1] + c1);
      if (y + 1 < H) {
        v = Math.min(v, out[k + W] + c1);
        if (x + 1 < W) v = Math.min(v, out[k + W + 1] + c2);
        if (x > 0) v = Math.min(v, out[k + W - 1] + c2);
      }
      out[k] = v;
    }
  for (let k = 0; k < out.length; k++) if (inside[k]) out[k] = -out[k];
  return out;
}

export interface Region {
  /** signed distance to its edge per cell (mm, negative inside: polygonSdf), or a function of the place */
  sdf: Float32Array;
  /** how far inside the edge the wash comes to its full wetness (mm): 0 a hard edge, more a soft one; and
   *  how far the edge wanders (mm), at what scale (mm) */
  feather: number;
  rag?: number;
  ragScale?: number;
  /** wetness and ink wherever in it (sheet mm) */
  sat: (x: number, y: number) => number;
  ink: (x: number, y: number) => V2;
  /** the strokes: their direction (° from +x), width (mm), how fast (mm/s), when the first begins (s), the
   *  pause between strokes (s); dry: hair streaks (0 none) */
  dir: number;
  width: number;
  speed: number;
  t0: number;
  gap?: number;
  dry?: number;
  /** how unevenly the brush lets go of its water and ink (share, ±; default 0.15, 0.25), over what size (mm) */
  vary?: [number, number];
  varyScale?: number;
  seed?: number;
  /** the wet edge's speed across the strokes (mm/s): given, the strokes come so fast that the paper is one wet
   *  front moving over the region (no seams between strokes), not stroke after stroke */
  front?: number;
}

/** fill a region stroke by stroke into a pass map; returns when the last stroke ends (s) */
export function region(m: Float32Array, g: Grid, R: Region): number {
  const a = (R.dir * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const seed = R.seed ?? 3, gap = R.gap ?? 0.15, rag = R.rag ?? 0, rs = R.ragScale ?? 8;
  // the region's extent along and across the strokes
  let lo = 1e9, hi = -1e9, alo = 1e9, ahi = -1e9;
  for (let cy = 0; cy < g.H; cy++)
    for (let cx = 0; cx < g.W; cx++) {
      if (R.sdf[cy * g.W + cx] > rag) continue;
      const px = g.x0 + (cx + 0.5) * g.cell, py = g.y0 + (cy + 0.5) * g.cell;
      const v = -px * uy + py * ux, al = px * ux + py * uy;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      alo = Math.min(alo, al);
      ahi = Math.max(ahi, al);
    }
  if (lo > hi) return R.t0;
  const span = ahi - alo, per = span / R.speed + gap, j0seed = 0.5;
  let end = R.t0;
  for (let cy = 0; cy < g.H; cy++)
    for (let cx = 0; cx < g.W; cx++) {
      const k = cy * g.W + cx, px = g.x0 + (cx + 0.5) * g.cell, py = g.y0 + (cy + 0.5) * g.cell;
      const wob = rag ? rag * (2 * fbm(px / rs, py / rs, seed, 3) - 1) : 0;
      const d = R.sdf[k] - wob;
      if (d >= 0) continue;
      let c = R.feather > 0 ? smooth(0, R.feather, -d) : 1;
      const al = px * ux + py * uy;
      // which stroke: they go across in turn, every 0.8 width, alternate ways (the brush does not lift to go back);
      // a hand does not rule them straight
      const v = -px * uy + py * ux + 0.25 * R.width * (2 * vnoise(al / (3 * R.width), j0seed, seed + 7) - 1);
      const j = Math.max(0, Math.floor((v - lo) / (0.8 * R.width)));
      const dir = j % 2 ? -1 : 1;
      const along = dir > 0 ? al - alo : ahi - al;
      // between two strokes a seam: the next one comes while the last is still wet (no line), a little paler
      if (R.dry) c *= streak(along, v, R.dry, seed + j);
      if (c <= 0.01) continue;
      const t = R.front ? R.t0 + (v - lo) / R.front + (0.3 * R.width * along) / (span * R.front) : R.t0 + j * per + along / R.speed;
      const ink = R.ink(px, py);
      // (the brush is not even: more water here, more ink there — over the brush's own size and the stroke's)
      const vs = R.varyScale ?? 2 * R.width, [vw, vi] = R.vary ?? [0.15, 0.25];
      const nw = 1 + vw * (2 * fbm(px / vs, py / vs, seed + 101, 3) - 1);
      const ni = 1 + vi * (2 * fbm(px / vs, py / vs, seed + 202, 3) - 1);
      put(m, k, R.sat(px, py) * c * nw, t, ink[0] * ni, ink[1] * ni);
      if (t > end) end = t;
    }
  return end;
}

// ------------------------------------------------------------------------------------------------ field

export interface Field {
  /** wetness, ink and when the water comes, anywhere (sheet mm); sat ≤ 0 leaves the cell alone */
  sat: (x: number, y: number) => number;
  ink: (x: number, y: number) => V2;
  t: (x: number, y: number) => number;
}

/** a wash laid as a field over the whole grid (a big brush's many strokes, wet into wet: no strokes to see);
 *  returns when the last of it comes (s) */
export function field(m: Float32Array, g: Grid, F: Field): number {
  let end = 0;
  for (let cy = 0; cy < g.H; cy++)
    for (let cx = 0; cx < g.W; cx++) {
      const px = g.x0 + (cx + 0.5) * g.cell, py = g.y0 + (cy + 0.5) * g.cell;
      const sat = F.sat(px, py);
      if (sat <= 0.005) continue;
      const t = F.t(px, py), ink = F.ink(px, py);
      put(m, cy * g.W + cx, sat, t, ink[0], ink[1]);
      if (t > end) end = t;
    }
  return end;
}

// ------------------------------------------------------------------------------------------------ dabs

/** a dab of the brush's tip (雨点皴, 苔点): its middle, its length along `angle` (rad from +x) and its width (mm),
 *  how wet, when, its ink. The head — the end `angle` points to, where the tip came down — round and full; the
 *  tail narrowing as the tip lifts */
export interface Dab {
  x: number;
  y: number;
  long: number;
  wide: number;
  angle: number;
  sat: number;
  t: number;
  ink: V2;
  /** its edge ragged: how far in or out it wanders (a share of its half-axes; default 0, a smooth ellipse) */
  rag?: number;
}

/** dabs laid into the map, each full inside and soft over the outer `soft` of its half-axes (its edge wandering by
 *  `rag`); returns when the last comes (s) */
export function dabs(m: Float32Array, g: Grid, list: Dab[], soft = 0.35): number {
  let end = 0;
  for (const d of list) {
    const rag = d.rag ?? 0, seed = 700 + (Math.round(d.x * 13 + d.y * 7) % 997);
    const ca = Math.cos(d.angle), sa = Math.sin(d.angle), a = d.long / 2, b = d.wide / 2, R = a * (1 + rag) + g.cell;
    const cx0 = Math.max(0, Math.floor((d.x - R - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((d.x + R - g.x0) / g.cell));
    const cy0 = Math.max(0, Math.floor((d.y - R - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((d.y + R - g.y0) / g.cell));
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = g.x0 + (cx + 0.5) * g.cell - d.x, py = g.y0 + (cy + 0.5) * g.cell - d.y;
        const u = (px * ca + py * sa) / a, v = (-px * sa + py * ca) / b;
        // narrower toward the tail (u < 0)
        let r = Math.hypot(u, u < 0 ? v / (1 - 0.5 * Math.min(1, -u)) : v);
        // (ragged: the edge's reach by the direction from the middle, two scales of it — a wet edge, not a stamp)
        if (rag > 0 && r > 0) r /= 1 + rag * (2 * fbm(1.7 * (u / r) + 3, 1.7 * (v / r) + 5, seed, 3) - 1);
        if (r >= 1) continue;
        put(m, cy * g.W + cx, d.sat * smooth(1, 1 - soft, r), d.t, d.ink[0], d.ink[1]);
      }
    if (d.t > end) end = d.t;
  }
  return end;
}
