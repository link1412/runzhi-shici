// Strokes as a painter means them (画笔 B4; films/busuanzi-yongmei/docs/brush/DESIGN.md §4.2): the trace's centre line, its width
// along it, the tuft's angle against the path (锋), how it comes in (起) and goes out (收), how fast —
// compiled into the hand that makes it (the handle's pose over time). The press comes from the brush's
// calibration (calib.ts) read backwards, and the handle is held where the contact patch, not the handle,
// rides the path. Then the tuft itself is run along the hand, the width it actually sweeps and where the
// sweep lies across the path are measured, and the press and the handle's place across corrected, a few
// times (damped). Only those two: how the tuft turns a bend, the ragged side of a 侧锋, the brush drying,
// stay in the result.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { Tuft, type BrushSpec, type HandlePose } from './brush';
import { heightFor, spread, type BrushCalib } from './calib';

export interface StrokeIntent {
  /** the trace's centre line, sheet mm: a C² spline through these (two at least) */
  path: [number, number][];
  /** the trace's width, mm, along it (s ∈ [0, 1] by length) */
  width: number | ((s: number) => number);
  /** the tuft against the path: 0 中锋 (trailing behind the hand) … ±π/2 侧锋 (lying across the path, its
   *  tip to the left for +) (default 中锋) */
  feng?: '中' | '侧' | number | ((s: number) => number);
  /** the entry: 藏 (hidden tip: down a little ahead, back against the way to the start, then on), 露
   *  (exposed: coming down while already moving — a pointed head), 顺 (straight down, then on) */
  qi?: '藏' | '露' | '顺';
  /** the exit: 出 (出锋, 鼠尾: lifting while still moving, longer the faster), 回 (回锋: stop, back a little,
   *  lift), 顿 (stop, press, hold, lift), 提 (stop, lift) */
  shou?: '出' | '回' | '顿' | '提';
  /** mm/s along the trace */
  speed: number | ((s: number) => number);
  /** how quickly the brush goes down and comes up: scales the time of 起 and 收's moves (default 1; 画笔 B5:
   *  a quick hand leaves less water pooled where it stops) */
  tempo?: number;
}

/** A hand: the handle's pose through one stroke, 0 … T s. */
export interface Hand {
  T: number;
  pose: (t: number) => HandlePose;
}

/** A C² path: a natural cubic spline through the points (parametrised by chord length), walked by arc
 *  length; straight on beyond its ends. */
export class PathSpline {
  readonly L: number;
  private knots: Float64Array;
  private px: Float64Array;
  private py: Float64Array;
  private mx: Float64Array;
  private my: Float64Array;
  /** arc length → spline parameter, every STEP of the parameter */
  private table: { u: Float64Array; l: Float64Array };

  constructor(points: [number, number][]) {
    if (points.length < 2) throw new Error('PathSpline: two points at least');
    const n = points.length;
    this.px = Float64Array.from(points, (p) => p[0]);
    this.py = Float64Array.from(points, (p) => p[1]);
    this.knots = new Float64Array(n);
    for (let i = 1; i < n; i++) this.knots[i] = this.knots[i - 1] + Math.max(1e-6, Math.hypot(this.px[i] - this.px[i - 1], this.py[i] - this.py[i - 1]));
    this.mx = PathSpline.moments(this.knots, this.px);
    this.my = PathSpline.moments(this.knots, this.py);
    const U = this.knots[n - 1], K = Math.max(2, Math.ceil(U / 0.05));
    const u = new Float64Array(K + 1), l = new Float64Array(K + 1);
    let prev = this.eval(0);
    for (let k = 1; k <= K; k++) {
      u[k] = (U * k) / K;
      const p = this.eval(u[k]);
      l[k] = l[k - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
    this.table = { u, l };
    this.L = l[K];
  }

  /** a natural spline's second derivatives at the knots (tridiagonal solve) */
  private static moments(x: Float64Array, y: Float64Array) {
    const n = x.length, M = new Float64Array(n);
    if (n < 3) return M;
    const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i];
      a[i] = h0;
      b[i] = 2 * (h0 + h1);
      c[i] = h1;
      r[i] = 6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0);
    }
    for (let i = 2; i < n - 1; i++) {
      const m = a[i] / b[i - 1];
      b[i] -= m * c[i - 1];
      r[i] -= m * r[i - 1];
    }
    for (let i = n - 2; i >= 1; i--) M[i] = (r[i] - c[i] * M[i + 1]) / b[i];
    return M;
  }

  /** the spline at parameter u (clamped to the knots): position and derivative */
  private eval(u: number, d = false): [number, number] {
    const x = this.knots, n = x.length;
    u = Math.min(Math.max(u, 0), x[n - 1]);
    let i = 0;
    while (i < n - 2 && x[i + 1] < u) i++;
    const h = x[i + 1] - x[i], A = (x[i + 1] - u) / h, B = 1 - A;
    const f = (y: Float64Array, M: Float64Array) =>
      d
        ? (y[i + 1] - y[i]) / h - ((3 * A * A - 1) / 6) * h * M[i] + ((3 * B * B - 1) / 6) * h * M[i + 1]
        : A * y[i] + B * y[i + 1] + (((A * A * A - A) * M[i] + (B * B * B - B) * M[i + 1]) * h * h) / 6;
    return [f(this.px, this.mx), f(this.py, this.my)];
  }

  /** the spline parameter at arc length l ∈ [0, L] */
  private param(l: number) {
    const { u, l: ls } = this.table;
    let lo = 0, hi = ls.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (ls[m] <= l) lo = m;
      else hi = m;
    }
    const f = ls[hi] > ls[lo] ? (l - ls[lo]) / (ls[hi] - ls[lo]) : 0;
    return u[lo] + f * (u[hi] - u[lo]);
  }

  /** the unit direction at arc length l */
  dir(l: number): [number, number] {
    const d = this.eval(this.param(Math.min(Math.max(l, 0), this.L)), true), n = Math.hypot(d[0], d[1]) || 1;
    return [d[0] / n, d[1] / n];
  }

  /** the point at arc length l (straight on beyond the ends) */
  at(l: number): [number, number] {
    if (l < 0 || l > this.L) {
      const e = l < 0 ? 0 : this.L, p = this.eval(this.param(e)), t = this.dir(e);
      return [p[0] + (l - e) * t[0], p[1] + (l - e) * t[1]];
    }
    return this.eval(this.param(l));
  }

  /** the arc length of the point nearest p, within [l0, l1] (sampled every 0.25 mm, then refined) */
  nearest(p: [number, number], l0: number, l1: number) {
    const d2 = (l: number) => {
      const q = this.at(l);
      return (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    };
    let best = l0, bd = Infinity;
    for (let l = l0; l <= l1; l += 0.25) {
      const v = d2(l);
      if (v < bd) [best, bd] = [l, v];
    }
    let h = 0.125;
    for (let k = 0; k < 6; k++, h /= 2) {
      const a = d2(best - h), b = d2(best + h);
      if (a < bd && a <= b) [best, bd] = [best - h, a];
      else if (b < bd) [best, bd] = [best + h, b];
    }
    return best;
  }
}

export interface CompileOpts {
  /** the hair's wetness for the mechanics (as the brush source will run it) */
  wet?: number;
  /** runs of the tuft that correct the press (0: the calibration alone) */
  iterations?: number;
  /** start from this press and shift (every GRID mm, as CompiledStroke.press and .shift) instead of the
   *  calibration's: a stroke compiled before (tools/brush/compile.ts --write) */
  press?: ArrayLike<number>;
  shift?: ArrayLike<number>;
  /** run the tuft once more at the end to see how it came out (default true; without it, no report) */
  check?: boolean;
  /** aim at the visible width (画笔 B5): the intent's width is what the eye sees once the ink has bled out
   *  this far each side (mm; brush/bleed.ts measures it per brush, wetness, speed), so the hair is asked for
   *  that much less — never less than the finest trace the brush draws (BrushCalib.minWidth). A key made
   *  with intentKey must be given the same bleed. */
  bleed?: number | ((s: number) => number);
}

/** How the compiled stroke came out at its last check: along the path (mm, every BIN), the width asked for,
 *  the width the tuft swept and how far its middle was off the path (mm, to the left) (NaN where it was not
 *  measured: the head and the tail) */
export interface StrokeReport {
  at: number[];
  want: number[];
  got: number[];
  off: number[];
  /** the mean and largest |got − want| / want over the body; the mean and largest |off| */
  err: number;
  worst: number;
  drift: number;
  worstOff: number;
}

export interface CompiledStroke extends Hand {
  path: PathSpline;
  /** along the path, every GRID mm, as corrected: the press, and how far the patch is moved to the left
   *  of where the calibration puts it (mm) */
  press: number[];
  shift: number[];
  /** the stretch of the path (mm) where the width holds as asked: after the head, before the tail */
  body: [number, number];
  report: StrokeReport | null;
}

const DT = 1e-3;
const GRID = 0.5;
const BIN = 1;
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const fn = <T>(v: T | ((s: number) => T)) => (typeof v === 'function' ? (v as (s: number) => T) : () => v);

/** What a compiled press is good for: the intent (its functions sampled), the brush and its calibration
 *  (a checksum of the table) and the wetness. A stroke compiled ahead of time is reused only while its key
 *  still matches. */
export function intentKey(intent: StrokeIntent, spec: BrushSpec, calib: BrushCalib, wet: number, bleed?: CompileOpts['bleed']) {
  const at = (f: unknown) => (typeof f === 'function' ? Array.from({ length: 21 }, (_, k) => +(f as (s: number) => number)(k / 20).toFixed(4)) : f);
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(calib.t)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return JSON.stringify({
    path: intent.path, width: at(intent.width), feng: at(intent.feng ?? '中'), qi: intent.qi ?? '顺', shou: intent.shou ?? '提',
    speed: at(intent.speed), brush: spec.id, calib: h.toString(16), wet,
    ...(bleed === undefined ? {} : { bleed: at(bleed) }),
    ...(intent.tempo === undefined ? {} : { tempo: intent.tempo }),
  });
}

/** one part of the hand's motion: over T s, where along the path the patch is and the press (u ∈ [0, 1]);
 *  `travel` marks the part that goes along the path (where the width is checked) */
interface Phase {
  T: number;
  at: (u: number) => { l: number; d: number };
  travel?: boolean;
}

/** Compile an intent into a hand for this brush. */
export function compileStroke(intent: StrokeIntent, spec: BrushSpec, calib: BrushCalib, opts: CompileOpts = {}): CompiledStroke {
  const wet = opts.wet ?? 0.6, iterations = opts.iterations ?? 2, checked = opts.check ?? true;
  const path = new PathSpline(intent.path), L = path.L;
  const speed = fn(intent.speed);
  const f0 = intent.feng ?? '中';
  const feng = f0 === '中' ? () => 0 : f0 === '侧' ? () => Math.PI / 2 : fn(f0);
  // the width the hair sweeps: as asked, or (aiming at the visible width) less the bleed both sides
  const asked = fn(intent.width), bleed = opts.bleed === undefined ? null : fn(opts.bleed);
  const width = bleed ? (u: number) => Math.max(calib.minWidth(feng(u), wet), asked(u) - 2 * bleed(u)) : asked;
  const qi = intent.qi ?? '顺', shou = intent.shou ?? '提', tempo = intent.tempo ?? 1;
  const s = (l: number) => Math.min(1, Math.max(0, l / L));
  // the press and the shift along the path, every GRID mm (corrected below)
  const nG = Math.max(1, Math.ceil(L / GRID));
  for (const g of [opts.press, opts.shift])
    if (g && g.length !== nG + 1) throw new Error(`compileStroke: ${g.length} values given for ${nG + 1} grid points`);
  const D = Float64Array.from({ length: nG + 1 }, (_, j) => opts.press?.[j] ?? calib.pressFor(width(s(j * GRID)), feng(s(j * GRID)), wet));
  const S = Float64Array.from({ length: nG + 1 }, (_, j) => opts.shift?.[j] ?? 0);
  const along = (A: Float64Array, l: number) => {
    const x = Math.min(Math.max(l, 0), L) / GRID, j = Math.min(nG - 1, Math.floor(x)), f = x - j;
    return A[j] * (1 - f) + A[j + 1] * f;
  };
  const pressAt = (l: number) => along(D, l);
  // the head and the tail: how far the press ramps in (露) and out (出), how far back 藏 and 回 go
  const w0 = width(0), w1 = width(1);
  const rampIn = Math.min(0.3 * L, Math.max(2, 1.5 * w0));
  const back = Math.min(0.2 * L, Math.max(1, Math.min(2, 0.4 * w0)));
  const backOut = Math.min(0.2 * L, Math.max(0.8, Math.min(1.5, 0.3 * w1)));
  const vEnd = speed(1);
  const outLen = L * Math.min(0.25, 0.1 + 0.15 * Math.min(1, vEnd / 150));
  const tail = 0.3 * outLen;
  // the body: where the press is steady, the width checked and corrected
  const body: [number, number] = [qi === '露' ? rampIn : qi === '藏' ? back : 1, shou === '出' ? L - outLen : L - 1];

  // the handle for the patch at l, at press d: the calibration's offset at that press, in the path's frame at
  // the patch — the handle on the patch's tangent, as a towed point is (on a bend the patch then follows
  // inside the handle's way, as a trailer does, onto the path), moved across by the correction
  const handle = (l: number, d: number): HandlePose => {
    const phi = feng(s(l)), alt = calib.alt(phi);
    const [a, c] = calib.offset(phi, wet, Math.max(d, calib.t.press[0]));
    const P = path.at(l), t = path.dir(l), k = c - along(S, l);
    return { x: P[0] - a * t[0] + k * t[1], y: P[1] - a * t[1] - k * t[0], z: heightFor(spec, alt, d), alt, azim: Math.atan2(t[1], t[0]) - phi, twist: 0 };
  };

  const build = () => {
    const phases: Phase[] = [];
    // the entry
    if (qi === '顺') phases.push({ T: 0.12 * tempo, at: (u) => ({ l: 0, d: pressAt(0) * ease(u) }) });
    if (qi === '藏') {
      phases.push({ T: 0.1 * tempo, at: (u) => ({ l: back, d: 0.7 * pressAt(back) * ease(u) }) });
      phases.push({ T: 0.15 * tempo, at: (u) => ({ l: back * (1 - ease(u)), d: 0.7 * pressAt(back) + (pressAt(0) - 0.7 * pressAt(back)) * ease(u) }) });
    }
    // the travel: from the start to the end (on past it, lifting, for 出), at the speed asked, from rest
    // unless 露 and to rest unless 出
    const l1 = shou === '出' ? L + tail : L;
    const v = (l: number) => {
      let k = speed(s(l));
      if (qi !== '露') k *= 0.25 + 0.75 * ease(l / 3);
      if (shou !== '出') k *= 0.25 + 0.75 * ease((L - l) / 3);
      return Math.max(k, 1);
    };
    const press = (l: number) => {
      let d = pressAt(l);
      if (qi === '露') d = 0.4 + (d - 0.4) * ease(l / rampIn);
      if (shou === '出') d = l <= L ? d * (1 - ease((l - (L - outLen)) / outLen)) : -1.5 * ease((l - L) / tail);
      return d;
    };
    const n = Math.max(2, Math.ceil(l1 / 0.1)), ls = new Float64Array(n + 1), ts = new Float64Array(n + 1);
    for (let k = 1; k <= n; k++) {
      ls[k] = (l1 * k) / n;
      ts[k] = ts[k - 1] + ((ls[k] - ls[k - 1]) * (1 / v(ls[k - 1]) + 1 / v(ls[k]))) / 2;
    }
    const Tt = ts[n];
    phases.push({
      T: Tt, travel: true,
      at: (u) => {
        const t = u * Tt;
        let lo = 0, hi = n;
        while (hi - lo > 1) {
          const m = (lo + hi) >> 1;
          if (ts[m] <= t) lo = m;
          else hi = m;
        }
        const l = ls[lo] + ((t - ts[lo]) / Math.max(ts[hi] - ts[lo], 1e-9)) * (ls[hi] - ls[lo]);
        return { l, d: press(l) };
      },
    });
    // the exit
    const dL = pressAt(L);
    if (shou === '回') {
      phases.push({ T: 0.15 * tempo, at: (u) => ({ l: L - backOut * ease(u), d: dL }) });
      phases.push({ T: 0.15 * tempo, at: (u) => ({ l: L - backOut, d: dL - (dL + 1.5) * ease(u) }) });
    } else if (shou === '顿') {
      phases.push({ T: 0.1 * tempo, at: (u) => ({ l: L, d: dL * (1 + 0.3 * ease(u)) }) });
      phases.push({ T: 0.1 * tempo, at: () => ({ l: L, d: 1.3 * dL }) });
      phases.push({ T: 0.2 * tempo, at: (u) => ({ l: L, d: 1.3 * dL - (1.3 * dL + 1.5) * ease(u) }) });
    } else if (shou === '提') {
      phases.push({ T: 0.15 * tempo, at: (u) => ({ l: L, d: dL - (dL + 1.5) * ease(u) }) });
    }
    let T = 0;
    const starts = phases.map((p) => ((T += p.T), T - p.T));
    const where = (t: number) => {
      let i = 0;
      while (i < phases.length - 1 && t >= starts[i] + phases[i].T) i++;
      const p = phases[i];
      return { ...p.at(Math.min(1, Math.max(0, (t - starts[i]) / p.T))), travel: !!p.travel };
    };
    return { T, where, pose: (t: number) => { const w = where(t); return handle(w.l, w.d); } };
  };

  // run the tuft along the hand: per BIN mm along the path, the width it sweeps and how far the middle of
  // its sweep is off the path (to the left)
  const nB = Math.ceil(L / BIN);
  const check = (hand: ReturnType<typeof build>) => {
    const sw = new Float64Array(nB), so = new Float64Array(nB), cnt = new Float64Array(nB);
    const tuft = new Tuft(spec, hand.pose(0));
    tuft.wet = wet;
    for (let k = 1; k * DT <= hand.T + 1e-9; k++) {
      const t = k * DT, w = hand.where(t);
      tuft.step(hand.pose(t), DT);
      if (!w.travel || w.l < body[0] || w.l > body[1]) continue;
      const fp = tuft.footprint(4, false);
      if (!fp.length) continue;
      const c = spread(fp, [0, 0], [1, 0]);
      const lc = path.nearest([c.cx, c.cy], w.l - 15, w.l + 15);
      if (lc < body[0] || lc > body[1]) continue;
      const m = spread(fp, path.at(lc), path.dir(lc)), b = Math.min(nB - 1, Math.floor(lc / BIN));
      sw[b] += m.width;
      so[b] += (m.lo + m.hi) / 2;
      cnt[b]++;
    }
    const mean = (a: Float64Array) => Array.from(a, (v, b) => (cnt[b] ? v / cnt[b] : NaN));
    return { got: mean(sw), off: mean(so) };
  };

  // a correction per bin, smoothed over five, carried out to the ends from the nearest bin that has one
  const spreadOut = (fix: number[]) => {
    const ok = fix.map((v, b) => (Number.isNaN(v) ? -1 : b)).filter((b) => b >= 0);
    if (!ok.length) return null;
    const sm = fix.map((_, b) => {
      let a = 0, c = 0;
      for (let k = b - 2; k <= b + 2; k++)
        if (k >= 0 && k < nB && !Number.isNaN(fix[k])) {
          a += fix[k];
          c++;
        }
      return c ? a / c : NaN;
    });
    const near = (b: number) => sm[ok.reduce((p, q) => (Math.abs(q - b) < Math.abs(p - b) ? q : p))];
    return Array.from({ length: nG + 1 }, (_, j) => {
      const b = Math.min(nB - 1, Math.floor((j * GRID) / BIN));
      return Number.isNaN(sm[b]) ? near(b) : sm[b];
    });
  };
  // each bin's gains halve when its error changes sign: what the tuft does over one bin depends on the hand
  // before it too (the water's bridges hold a pressed belly down as the press eases; a bend's drag lasts),
  // so a bin can overshoot
  let hand = build(), got: number[] = [], off: number[] = [];
  const gain = new Float64Array(nB).fill(0.7), lastErr = new Float64Array(nB);
  const gainS = new Float64Array(nB).fill(0.7), lastOff = new Float64Array(nB);
  for (let it = 0; it <= iterations; it++) {
    if (it === iterations && !checked) break;
    ({ got, off } = check(hand));
    if (it === iterations) break;
    // the press, through the width's slope there; the patch moved back across by what it was off
    const fixD = spreadOut(got.map((g, b) => {
      const l = (b + 0.5) * BIN, e = width(s(l)) - g;
      if (Number.isNaN(g)) return NaN;
      if (e * lastErr[b] < 0) gain[b] *= 0.5;
      lastErr[b] = e;
      return (gain[b] * e) / calib.slope(feng(s(l)), wet, pressAt(l));
    }));
    const fixS = spreadOut(off.map((o, b) => {
      if (Number.isNaN(o)) return NaN;
      if (o * lastOff[b] < 0) gainS[b] *= 0.5;
      lastOff[b] = o;
      return -gainS[b] * o;
    }));
    if (!fixD || !fixS) break;
    for (let j = 0; j <= nG; j++) {
      D[j] = Math.min(calib.maxPress, Math.max(calib.t.press[0], D[j] + fixD[j]));
      S[j] += fixS[j];
    }
    hand = build();
  }
  const press = Array.from(D), shift = Array.from(S);
  if (!checked) return { T: hand.T, pose: hand.pose, path, press, shift, body, report: null };
  const at = got.map((_, b) => (b + 0.5) * BIN), want = at.map((l) => width(s(l)));
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const errs = got.map((g, b) => Math.abs(g - want[b]) / want[b]).filter((e) => !Number.isNaN(e));
  const offs = off.filter((o) => !Number.isNaN(o)).map(Math.abs);
  const report: StrokeReport = {
    at, want, got, off,
    err: mean(errs), worst: errs.length ? Math.max(...errs) : NaN,
    drift: mean(offs), worstOff: offs.length ? Math.max(...offs) : NaN,
  };
  return { T: hand.T, pose: hand.pose, path, press, shift, body, report };
}
