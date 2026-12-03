// Easing functions and keyframe tracks.

export type Ease = (x: number) => number;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export const ease = {
  linear: (x: number) => x,
  step: (x: number) => (x < 1 ? 0 : 1),
  smooth: (x: number) => x * x * (3 - 2 * x),
  smoother: (x: number) => x * x * x * (x * (x * 6 - 15) + 10),
  inQuad: (x: number) => x * x,
  outQuad: (x: number) => 1 - (1 - x) * (1 - x),
  inOutQuad: (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  inCubic: (x: number) => x * x * x,
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  inSine: (x: number) => 1 - Math.cos((x * Math.PI) / 2),
  outSine: (x: number) => Math.sin((x * Math.PI) / 2),
  inOutSine: (x: number) => -(Math.cos(Math.PI * x) - 1) / 2,
  inExpo: (x: number) => (x === 0 ? 0 : Math.pow(2, 10 * x - 10)),
  outExpo: (x: number) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  inOutExpo: (x: number) =>
    x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2,
  /** Brush-like: slow attack, fast middle, long soft release. */
  brush: (x: number) => {
    const a = Math.pow(x, 1.6);
    return a / (a + Math.pow(1 - x, 2.2));
  },
} satisfies Record<string, Ease>;

export type EaseName = keyof typeof ease;

export interface Key {
  t: number;
  v: number;
  /** Easing used for the segment that ENDS at this key. */
  e?: EaseName | Ease;
}

/** A scalar keyframe track. Before the first key / after the last it holds the end values. */
export class Track {
  readonly keys: Key[];
  constructor(keys: Key[]) {
    this.keys = [...keys].sort((a, b) => a.t - b.t);
  }
  at(t: number): number {
    const k = this.keys;
    if (k.length === 0) return 0;
    if (t <= k[0].t) return k[0].v;
    if (t >= k[k.length - 1].t) return k[k.length - 1].v;
    let lo = 0, hi = k.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (k[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = k[lo], b = k[hi];
    const e = b.e === undefined ? ease.inOutSine : typeof b.e === 'string' ? ease[b.e] : b.e;
    const x = clamp01((t - a.t) / Math.max(1e-9, b.t - a.t));
    return a.v + (b.v - a.v) * e(x);
  }
}

export const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const saturate = clamp01;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 0 → 1 as t goes from a to b (linear, clamped). */
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

// ---------------------------------------------------------------------------
// Centripetal Catmull–Rom spline through 3D points (for camera paths).

export type V3 = [number, number, number];

export function catmullRom(points: V3[], u: number, alpha = 0.5): V3 {
  const n = points.length;
  if (n === 1) return [...points[0]] as V3;
  const segs = n - 1;
  const s = clamp(u, 0, 1) * segs;
  const i = Math.min(segs - 1, Math.floor(s));
  const t = s - i;
  const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(n - 1, i + 2)];
  const d = (a: V3, b: V3) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1e-6, alpha);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const tt = lerp(t1, t2, t);
  const out: V3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const A1 = ((t1 - tt) / (t1 - t0)) * p0[c] + ((tt - t0) / (t1 - t0)) * p1[c];
    const A2 = ((t2 - tt) / (t2 - t1)) * p1[c] + ((tt - t1) / (t2 - t1)) * p2[c];
    const A3 = ((t3 - tt) / (t3 - t2)) * p2[c] + ((tt - t2) / (t3 - t2)) * p3[c];
    const B1 = ((t2 - tt) / (t2 - t0)) * A1 + ((tt - t0) / (t2 - t0)) * A2;
    const B2 = ((t3 - tt) / (t3 - t1)) * A2 + ((tt - t1) / (t3 - t1)) * A3;
    out[c] = ((t2 - tt) / (t2 - t1)) * B1 + ((tt - t1) / (t2 - t1)) * B2;
  }
  return out;
}

/**
 * A monotone cubic through points (x ascending, y non-decreasing) — Fritsch–Carlson — with the given slopes at the
 * two ends, carried on straight beyond them. For time warps: it never runs backward, and it eases between keys.
 */
export function monotone(points: [number, number][], slope0 = 1, slope1 = 1): (x: number) => number {
  const n = points.length;
  const X = points.map((p) => p[0]), Y = points.map((p) => p[1]);
  const d = X.slice(0, -1).map((x, i) => (Y[i + 1] - Y[i]) / (X[i + 1] - x));
  const m = X.map((_, i) => (i === 0 ? slope0 : i === n - 1 ? slope1 : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  return (x: number) => {
    if (x <= X[0]) return Y[0] + slope0 * (x - X[0]);
    if (x >= X[n - 1]) return Y[n - 1] + slope1 * (x - X[n - 1]);
    let i = 0;
    while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
