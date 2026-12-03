// The painted film's stage (多层纸, films/busuanzi-yongmei/docs/shots/v4.md §4): its paintings on cards at depths in a world of metres,
// seen by a camera that moves among them. Every card is a plane facing the camera and the camera never turns, so each
// card lies on the screen as a rectangle (painting.wgsl draws its levels in rectangles) — the nearer ones sliding
// faster as the camera moves, the sky far behind hardly at all.
//
// The world: x right, y up, z toward the camera (m). The cliff's face is the plane z = 0 with the 百丈冰 sheet on it
// at K m a mm: the fall's axis (x = 160 mm) at x = 0, the foot (y = 15 mm) at y = 0 — the cliff some 330 m high. The
// camera looks down −z with a vertical field of view; to keep a point framed while it moves sideways it shifts its
// lens (aim slopes) instead of turning.
// A card is laid out as the reference camera sees it (REF: the hanging framing of 百丈冰, first and last frame of
// the film): each sheet point goes where the ray from REF through its place on the cliff's sheet meets the card's
// plane — so from REF the cards make the painting as it was painted, and from anywhere else they part.

import type { Ease } from '@runzhi/engine/core/curves';
import type { Box } from '@runzhi/engine/paint/frame/plan';

type V2 = [number, number];

/** m per mm of the 百丈冰 sheet (its 136 mm of cliff ≈ 333 m) */
export const K = 2.45;
/** the reference camera's field of view (vertical) */
export const FOV0 = (35 * Math.PI) / 180;
/** the screen's sheet (mm): the paper the paintings are seen on */
export const SCREEN = { w: 320, h: 180 };

/** where the camera is (m), its field of view (rad), and its lens's shift as slopes (the frame's centre is seen
 *  along (ax, ay, −1)) */
export interface Eye {
  x: number;
  y: number;
  z: number;
  fov: number;
  ax: number;
  ay: number;
  /** the camera rolled (rad): the picture turned about the frame's centre, + counter-clockwise. The cards stay
   *  rectangles on the screen's sheet (onScreen ignores it); the painting and the flights turn the frame over them */
  roll?: number;
}

/** a framing: what the frame shows on the plane at depth z — its centre and height (m) — with field of view fov; the
 *  camera moved off the frame's centre by (ox, oy) (m), its lens shifted to keep the frame */
export interface Aim {
  x: number;
  y: number;
  h: number;
  z: number;
  fov: number;
  ox?: number;
  oy?: number;
}

export function eyeOf(a: Aim): Eye {
  const D = a.h / (2 * Math.tan(a.fov / 2)), ox = a.ox ?? 0, oy = a.oy ?? 0;
  return { x: a.x + ox, y: a.y + oy, z: a.z + D, fov: a.fov, ax: -ox / D, ay: -oy / D };
}

/** what eye e frames on the plane at depth z */
export function aimOn(e: Eye, z: number): Aim {
  const D = e.z - z, x = e.x + e.ax * D, y = e.y + e.ay * D;
  return { x, y, h: 2 * D * Math.tan(e.fov / 2), z, fov: e.fov, ox: e.x - x, oy: e.y - y };
}

/** the scroll's point (百丈冰 sheet mm) on the cliff's face (m) */
export const onCliff = (p: V2): V2 => [K * (p[0] - 160), K * (p[1] - 15)];

/** the reference camera: the 百丈冰 sheet filling the frame (its centre, its height) */
export const REF: Eye = eyeOf({ x: 0, y: K * 75, h: K * 180, z: 0, fov: FOV0 });

/**
 * A move: from where the last move left the camera to the framing `to`, eased, reckoned on the plane at depth `on`
 * (default to.z): the framing's height there in log space (a push of 100× reads as one steady motion), its field of
 * view in log tan, the camera's offset linearly — or, `shift`, the lens's shift (the offset over the distance), so a
 * camera moving along a line through the frame's centre stays on it (the dolly zoom along the moon's line); with a
 * target, that point (m, on that plane) glides across the screen while the zoom runs (linearly, or as `glide` has it),
 * so the push keeps its subject.
 * `follow`: a subject that moves (the petal falling, a world point at t), held at `at` on the screen (frame heights
 * from the centre, y up) by the lens's shift — the operator's pan and tilt, which move every depth alike — once the
 * camera has caught it (`catch`: the weight over the move's eased u; default all along). The next move starts where
 * this one leaves the camera, so it may end off `to`.
 */
export interface Move {
  t0: number;
  t1: number;
  to: Aim;
  target?: { x: number; y: number };
  on?: number;
  shift?: boolean;
  glide?: Ease;
  ease: Ease;
  follow?: { p: (t: number) => [number, number, number]; at: V2; catch?: (u: number) => number };
  /** or the eye at t as a function of its own (a path through several framings: flight()) */
  custom?: (t: number) => Eye;
}

/**
 * A flight through framings (the rise: the wind's kick, the climb through the storm, the stop on 冰): each key a framing
 * at its time; between them the framing on the plane at depth `on` — its centre, its height in log space, its field
 * of view in log tan, the lens's shift — runs on a cubic through the keys (Fritsch–Carlson: no overshoot), so the
 * camera keeps its speed through a key instead of stopping at each. `v0`: how fast it leaves the first key, as a
 * share of the first leg's mean speed (a kick: > 1); it comes to rest on the last (`stop`, default) or goes through it.
 */
export function flight(keys: { t: number; aim: Aim }[], on: number, o: { v0?: number; stop?: boolean } = {}): Move {
  const n = keys.length, ts = keys.map((k) => k.t);
  // each key's framing on the plane: x, y, log h, log tan(fov/2), the lens's shift
  const comp = keys.map(({ aim }) => {
    const e = eyeOf(aim), a = aimOn(e, on);
    return [a.x, a.y, Math.log(a.h), Math.log(Math.tan(a.fov / 2)), e.ax, e.ay];
  });
  const tangents = comp[0].map((_, c) => {
    const d = ts.slice(1).map((t, i) => (comp[i + 1][c] - comp[i][c]) / (t - ts[i]));
    const m = ts.map((_, i) => (i === 0 ? d[0] * (o.v0 ?? 1) : i === n - 1 ? (o.stop === false ? d[n - 2] : 0) : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
    // (Fritsch–Carlson: tangents cut back where they would overshoot)
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = i === 0 ? m[i] : 0;
        m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) {
        const k = 3 / Math.sqrt(s);
        if (i > 0) m[i] = k * a * d[i];
        m[i + 1] = k * b * d[i];
      }
    }
    return m;
  });
  const custom = (t: number): Eye => {
    let i = 0;
    while (i < n - 2 && t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i], s = Math.min(1, Math.max(0, (t - ts[i]) / h));
    const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = -2 * s ** 3 + 3 * s * s, h11 = s ** 3 - s * s;
    const v = comp[i].map((p, c) => h00 * p + h10 * h * tangents[c][i] + h01 * comp[i + 1][c] + h11 * h * tangents[c][i + 1]);
    const H = Math.exp(v[2]), fov = 2 * Math.atan(Math.exp(v[3])), D = H / (2 * Math.tan(fov / 2));
    return { x: v[0] - v[4] * D, y: v[1] - v[5] * D, z: on + D, fov, ax: v[4], ay: v[5] };
  };
  return { t0: ts[0], t1: ts[n - 1], to: aimOn(custom(ts[n - 1]), on), ease: (x) => x, custom };
}

/** the eye a move gives at t (in its span), from the eye the last left */
function moveAt(m: Move, from: Eye, t: number): Eye {
  if (m.custom) return m.custom(t);
  const z = m.on ?? m.to.z;
  const a = aimOn(from, z), b = aimOn(eyeOf(m.to), z);
  const u = m.ease(Math.min(1, Math.max(0, (t - m.t0) / (m.t1 - m.t0))));
  const lerp = (p: number, q: number) => p + (q - p) * u;
  const h = Math.exp(lerp(Math.log(a.h), Math.log(b.h)));
  const fov = 2 * Math.atan(Math.exp(lerp(Math.log(Math.tan(a.fov / 2)), Math.log(Math.tan(b.fov / 2)))));
  let x: number, y: number;
  if (m.target) {
    // the target's place on the screen (in frame heights from the centre) glides
    const v = m.glide ? m.glide(u) : u;
    const g = (tg: number, p: number, q: number) => tg - ((tg - p) / a.h + ((tg - q) / b.h - (tg - p) / a.h) * v) * h;
    x = g(m.target.x, a.x, b.x);
    y = g(m.target.y, a.y, b.y);
  } else {
    x = lerp(a.x, b.x);
    y = lerp(a.y, b.y);
  }
  let e: Eye;
  if (m.shift) {
    // (the offset over the distance from the plane: the lens's shift, kept on its line)
    const D = (q: Aim) => q.h / (2 * Math.tan(q.fov / 2)), d = h / (2 * Math.tan(fov / 2));
    e = eyeOf({ x, y, h, z, fov, ox: d * lerp((a.ox ?? 0) / D(a), (b.ox ?? 0) / D(b)), oy: d * lerp((a.oy ?? 0) / D(a), (b.oy ?? 0) / D(b)) });
  } else e = eyeOf({ x, y, h, z, fov, ox: lerp(a.ox ?? 0, b.ox ?? 0), oy: lerp(a.oy ?? 0, b.oy ?? 0) });
  if (m.follow) {
    // pan and tilt onto the subject: the shift that puts it at `at` (its slope from the eye, less the place's)
    const [px, py, pz] = m.follow.p(t), D = e.z - pz, k = 2 * Math.tan(e.fov / 2), w = m.follow.catch ? m.follow.catch(u) : 1;
    if (D > 0) {
      e.ax += w * ((px - e.x) / D - m.follow.at[0] * k - e.ax);
      e.ay += w * ((py - e.y) / D - m.follow.at[1] * k - e.ay);
    }
  }
  return e;
}

export function eyePath(start: Aim, moves: Move[]): (t: number) => Eye {
  // (where each move leaves the camera, once)
  const ends: Eye[] = [];
  let last = eyeOf(start);
  for (const m of moves) ends.push((last = m.follow || m.custom ? moveAt(m, last, m.t1) : eyeOf(m.to)));
  return (t: number): Eye => {
    let from = eyeOf(start);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (t < m.t0) return from;
      if (t >= m.t1) {
        from = ends[i];
        continue;
      }
      return moveAt(m, from, t);
    }
    return { ...from };
  };
}

/**
 * A card: a sheet at depth z (m), laid out as REF sees it — the sheet's point `anchor` (its mm) where the scroll's
 * point `at` is, s scroll mm per sheet mm. Or (seenBy) as another eye sees it.
 */
export class Card {
  /** its world scale against the cliff's, from REF's laying out */
  readonly sigma: number;
  /** where its sheet's origin lies in the world (m, on its plane), and m per sheet mm */
  readonly o: V2;
  readonly m: number;

  constructor(
    readonly z: number,
    readonly anchor: V2 = [0, 0],
    readonly at: V2 = [0, 0],
    readonly s = 1,
    laid?: { o: V2; m: number },
  ) {
    this.sigma = (REF.z - z) / REF.z;
    if (laid) {
      this.o = laid.o;
      this.m = laid.m;
      return;
    }
    const [X, Y] = onCliff([at[0] - s * anchor[0], at[1] - s * anchor[1]]);
    this.o = [REF.x + this.sigma * (X - REF.x), REF.y + this.sigma * (Y - REF.y)];
    this.m = this.sigma * s * K;
  }

  /** a card at depth z laid out as eye e sees it: its sheet the screen's (mm, y up) — a painting made for that view;
   *  it may lie nearer than REF */
  static seenBy(e: Eye, z: number): Card {
    const D = e.z - z, F = SCREEN.h / 2 / Math.tan(e.fov / 2);
    return new Card(z, [0, 0], [0, 0], 1, { o: [e.x + (e.ax - SCREEN.w / 2 / F) * D, e.y + (e.ay - SCREEN.h / 2 / F) * D], m: D / F });
  }

  /** a card at depth z that eye e sees just as it sees this one: the same sheet, the nearer smaller in the world —
   *  from e the two are one painting, and from anywhere else they part */
  alike(e: Eye, z: number): Card {
    const r = (e.z - z) / (e.z - this.z);
    return new Card(z, this.anchor, this.at, this.s, { o: [e.x + r * (this.o[0] - e.x), e.y + r * (this.o[1] - e.y)], m: this.m * r });
  }

  /** a sheet point in the world (m, on the card's plane) */
  world(q: V2): V2 {
    return [this.o[0] + this.m * q[0], this.o[1] + this.m * q[1]];
  }

  /** the framing of a part of the sheet: its centre and height (sheet mm), seen with field of view fov */
  aim(cx: number, cy: number, h: number, fov = FOV0): Aim {
    const [x, y] = this.world([cx, cy]);
    return { x, y, h: h * this.m, z: this.z, fov };
  }

  /** screen mm per sheet mm as eye e sees it (≤ 0: at or behind the camera) */
  scale(e: Eye) {
    const D = e.z - this.z;
    return D <= 0 ? 0 : ((SCREEN.h / 2 / Math.tan(e.fov / 2)) * this.m) / D;
  }

  /** how many times larger it is on the screen than REF shows it */
  mag(e: Eye) {
    return this.scale(e) / this.scale(REF);
  }

  /** a box of the sheet on the screen (the screen's sheet mm, y up) as eye e sees it; null at or behind the camera */
  onScreen(e: Eye, b: Box): Box | null {
    const D = e.z - this.z;
    if (D <= 0) return null;
    const F = SCREEN.h / 2 / Math.tan(e.fov / 2);
    const [X, Y] = this.world([b.x0, b.y0]), k = this.scale(e);
    return {
      x0: SCREEN.w / 2 + F * ((X - e.x) / D - e.ax),
      y0: SCREEN.h / 2 + F * ((Y - e.y) / D - e.ay),
      w: b.w * k,
      h: b.h * k,
    };
  }
}
