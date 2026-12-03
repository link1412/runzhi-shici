// What a brush does under the hand (画笔 B4; films/busuanzi-yongmei/docs/brush/DESIGN.md §4.2): for each angle of the tuft
// against the path (锋), wetness and press, the width of the trace it sweeps and where its contact patch
// lies from the handle — measured by running the tuft along a straight line at a steady press
// (tools/brush/calib.ts makes the table, packages/engine/assets/brush/calib-<brush>.json). The stroke compiler (stroke.ts)
// reads it backwards: the press for a width, and where to hold the handle so the patch rides the path.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { Tuft, type BrushSpec, type Chord, type HandlePose } from './brush';

export interface CalibTable {
  brush: string;
  /** the speed it was measured at, mm/s */
  speed: number;
  /** the axes: the tuft's angle against the path, |锋| (rad); the hair's wetness; the press (mm the handle
   *  is lowered from where the straight tuft's tip hangs 0.5 mm above the paper) */
  feng: number[];
  wet: number[];
  press: number[];
  /** per [feng][wet][press]: the trace's width (mm), and the contact patch's centre from the handle, along
   *  the path and across it (to the left, for 锋 > 0) */
  width: number[][][];
  along: number[][][];
  across: number[][][];
  /** the handle's tilt from upright for every angle (rad; B5); absent: altFor(feng) */
  alt?: number;
}

const DT = 1e-3;
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** the handle's tilt for a tuft angle against the path: 中锋 nearly upright, 侧锋 laid down */
export function altFor(feng: number) {
  return 0.3 + 0.65 * Math.min(1, Math.abs(feng) / (Math.PI / 2));
}

/** the handle's height at press d: at d = 0 the straight tuft's tip hangs 0.5 mm above the paper */
export function heightFor(spec: BrushSpec, alt: number, d: number) {
  return spec.length * Math.cos(alt) + 0.5 - d;
}

/** The touching footprint seen from a point P on the path going t (unit): its extent across the path
 *  (left positive: from lo to hi, width hi − lo), and its centre (the chords' centres, weighted by their
 *  widths). */
export function spread(chords: Chord[], P: [number, number], t: [number, number]) {
  let lo = Infinity, hi = -Infinity, sw = 0, cx = 0, cy = 0;
  for (const c of chords) {
    for (const q of [c.a, c.b]) {
      const v = (q[0] - P[0]) * -t[1] + (q[1] - P[1]) * t[0];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    const w = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) + 1e-3;
    sw += w;
    cx += w * c.c[0];
    cy += w * c.c[1];
  }
  return { width: hi > lo ? hi - lo : 0, lo, hi, cx: cx / sw, cy: cy / sw };
}

/** One point of the table: the tuft drawn along +x at `speed` after coming down to `press` where it
 *  starts, measured over the last 10 of 25 mm. */
export function measure(spec: BrushSpec, feng: number, wet: number, press: number, speed: number, alt = altFor(feng)) {
  const down = 0.2, run = 25, win = 10, T = down + run / speed;
  const pose = (t: number): HandlePose => ({
    x: t < down ? 0 : speed * (t - down), y: 0, z: heightFor(spec, alt, press * ease(t / down)), alt, azim: -feng, twist: 0,
  });
  const tuft = new Tuft(spec, pose(0));
  tuft.wet = wet;
  let n = 0, w = 0, a = 0, c = 0;
  for (let k = 1; k * DT <= T + 1e-9; k++) {
    const p = pose(k * DT);
    tuft.step(p, DT);
    if (p.x < run - win) continue;
    const fp = tuft.footprint(4, false);
    if (!fp.length) continue;
    const m = spread(fp, [p.x, p.y], [1, 0]);
    w += m.width;
    a += m.cx - p.x;
    c += m.cy - p.y;
    n++;
  }
  return n ? { width: w / n, along: a / n, across: c / n } : { width: 0, along: 0, across: 0 };
}

/** where v falls on an axis: the cell's lower index and the fraction across it (clamped to the ends) */
function locate(axis: number[], v: number): [number, number] {
  if (v <= axis[0]) return [0, 0];
  const n = axis.length;
  if (v >= axis[n - 1]) return [n - 2, 1];
  let i = 0;
  while (axis[i + 1] < v) i++;
  return [i, (v - axis[i]) / (axis[i + 1] - axis[i])];
}

export class BrushCalib {
  readonly t: CalibTable;

  constructor(t: CalibTable) {
    this.t = t;
  }

  /** the handle's tilt from upright the table was measured at (and a stroke compiled from it is held at):
   *  the table's own (B5: an upright 叶筋 for 圈花), else altFor's */
  alt(feng: number) {
    return this.t.alt ?? altFor(feng);
  }

  /** a table's value at |feng|, wet and press (trilinear) */
  private at(tab: number[][][], feng: number, wet: number, d: number) {
    const [i, fi] = locate(this.t.feng, Math.abs(feng)), [j, fj] = locate(this.t.wet, wet), [k, fk] = locate(this.t.press, d);
    let v = 0;
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++)
        for (let c = 0; c < 2; c++) v += (a ? fi : 1 - fi) * (b ? fj : 1 - fj) * (c ? fk : 1 - fk) * tab[i + a][j + b][k + c];
    return v;
  }

  width(feng: number, wet: number, d: number) {
    return this.at(this.t.width, feng, wet, d);
  }

  /** the contact patch's centre from the handle: along the path, and across it to the left. Lighter than
   *  the press where the tuft first touches there is no patch (the table holds 0): there it is where it
   *  will be when it does, so the handle stays put as the brush comes down and goes up, and the tip comes
   *  down onto the path. (At 0, the handle jumped by the whole offset as the press crossed the first touch
   *  — 6 mm for 叶筋 中锋 — dragging the tip, already down, into a hair-line from where it landed.) */
  offset(feng: number, wet: number, d: number): [number, number] {
    return [this.atTouch(this.t.along, feng, wet, d), Math.sign(feng || 1) * this.atTouch(this.t.across, feng, wet, d)];
  }

  /** as `at`, each row of the table (a |feng| and wet) read no lighter than its first press with a trace */
  private atTouch(tab: number[][][], feng: number, wet: number, d: number) {
    const [i, fi] = locate(this.t.feng, Math.abs(feng)), [j, fj] = locate(this.t.wet, wet);
    let v = 0;
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++) {
        const k0 = this.t.width[i + a][j + b].findIndex((w) => w > 0), row = tab[i + a][j + b];
        const [k, fk] = locate(this.t.press, k0 < 0 ? d : Math.max(d, this.t.press[k0]));
        v += (a ? fi : 1 - fi) * (b ? fj : 1 - fj) * (row[k] * (1 - fk) + row[k + 1] * fk);
      }
    return v;
  }

  /** the press for a trace width (the width over press, made non-decreasing, read backwards) */
  pressFor(w: number, feng: number, wet: number) {
    const P = this.t.press;
    let prev = 0;
    const W = P.map((d) => (prev = Math.max(prev, this.width(feng, wet, d))));
    if (w <= W[0]) return P[0];
    for (let k = 1; k < P.length; k++)
      if (W[k] >= w) return W[k] > W[k - 1] ? P[k - 1] + ((w - W[k - 1]) / (W[k] - W[k - 1])) * (P[k] - P[k - 1]) : P[k];
    return P[P.length - 1];
  }

  /** how fast the width grows with the press near d (mm per mm; at least 0.1) */
  slope(feng: number, wet: number, d: number) {
    const h = 0.25;
    return Math.max(0.1, (this.width(feng, wet, d + h) - this.width(feng, wet, d - h)) / (2 * h));
  }

  /** the finest trace the brush draws at |feng| and wet: the least width above 0 over the press axis
   *  (below it the tip only hangs over the paper; 叶筋 中锋 about 0.1–0.2 mm, B5) */
  minWidth(feng: number, wet: number) {
    let m = Infinity;
    for (const d of this.t.press) {
      const w = this.width(feng, wet, d);
      if (w > 0.02) m = Math.min(m, w);
    }
    return Number.isFinite(m) ? m : 0;
  }

  /** the deepest press in the table */
  get maxPress() {
    return this.t.press[this.t.press.length - 1];
  }
}

export async function loadCalib(brush: string, url = `/assets/brush/calib-${brush}.json`) {
  return new BrushCalib(await fetch(url).then((r) => r.json()));
}
