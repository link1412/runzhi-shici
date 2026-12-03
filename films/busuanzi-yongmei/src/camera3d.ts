// 卜算子·咏梅: the one-take camera in the 3-D world (world.ts), for the greybox (greybox.ts). camera.ts is the same
// take as framings of the 2-D scroll. Design: films/busuanzi-yongmei/docs/DESIGN.md §2.1 (运镜) and §3.
//
// The take never parks. It is made of shots, each a camera that moves on its own (a dolly through keyed poses, or
// a rig about a subject), and of blends that hand the picture from whatever the camera is doing to the next shot
// while both keep moving: during a blend the camera is mix(before(t), next(t), ease(u)). The eases are flat at
// both ends, so the velocity runs on through every hand-over and nothing stops at a key. Keys are joined by
// monotone cubics (no overshoot: a channel only comes to rest where it turns back).
//
// A blend about a subject mixes in the subject's frame: the distance in log space, the direction from the subject
// (azimuth, elevation) and the subject's place on the screen linearly, and log tan(fov/2). So a 400× push reads as
// one steady motion with the subject gliding to its place, and a dolly-zoom keeps the subject's size. A blend can
// bow out of that line (in azimuth, elevation) so that pushes and pulls fly rather than zoom.
//
// Over the take lie a breath (a slow wander of a tenth of a degree or two, scaled to the lens, so the stillest frame
// is alive) and knocks: the gust on 风 shoves the camera, the branch springing on 俏 jolts it.

import { ease, type Ease } from '@runzhi/engine/core/curves';
import type { SkyNow } from './sky';
import { add, azAltOf, cross, dirOf, dot, heroPetal, len, norm, scale, sub, type V3 } from './world';

/** a camera: where it stands, where it looks (yaw = azimuth, pitch = altitude, °), its roll (> 0 banks right) and vertical fov (°) */
export interface Pose {
  pos: V3;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
}

/** what the renderer takes: forward, right, up (rolled) */
export interface Cam {
  pos: V3;
  f: V3;
  r: V3;
  u: V3;
  fov: number;
}

export type Shot = (t: number) => Pose;

const RAD = Math.PI / 180;
const wrap180 = (a: number) => ((((a % 360) + 540) % 360) - 180);

export function camOf(p: Pose): Cam {
  const f = dirOf(p.yaw, p.pitch), r0 = dirOf(p.yaw + 90, 0), u0 = cross(r0, f);
  const c = Math.cos(p.roll * RAD), s = Math.sin(p.roll * RAD);
  return { pos: p.pos, f, r: add(scale(r0, c), scale(u0, -s)), u: add(scale(u0, c), scale(r0, s)), fov: p.fov };
}

export function poseAt(pos: V3, look: V3, fov: number, roll = 0): Pose {
  const [yaw, pitch] = azAltOf(sub(look, pos));
  return { pos, yaw, pitch, roll, fov };
}

// ------------------------------------------------------------------------------------------------ curves

/**
 * A C1 curve through keys (t, v): cubic Hermite, the slope at each key that of the parabola through it and its
 * neighbours, limited so that no segment overshoots (Fritsch–Carlson); a key where the curve turns back has slope 0.
 * `slopes` fixes a key's slope. At the ends the end segment's slope; straight on beyond them.
 */
function curve(ts: number[], vs: number[], slopes: (number | undefined)[] = []): (t: number) => number {
  const n = ts.length;
  if (n === 1) return () => vs[0];
  const h = ts.slice(1).map((t, i) => t - ts[i]);
  const d = h.map((hi, i) => (vs[i + 1] - vs[i]) / hi);
  const m = vs.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    if (d[i - 1] * d[i] <= 0) return 0;
    return (h[i] * d[i - 1] + h[i - 1] * d[i]) / (h[i - 1] + h[i]);
  });
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    if (a < 0) m[i] = 0;
    if (b < 0) m[i + 1] = 0;
    const r = Math.hypot(a, b);
    if (r > 3) {
      m[i] = ((3 * a) / r) * d[i];
      m[i + 1] = ((3 * b) / r) * d[i];
    }
  }
  slopes.forEach((s, i) => {
    if (s !== undefined) m[i] = s;
  });
  return (t: number) => {
    if (t <= ts[0]) return vs[0] + m[0] * (t - ts[0]);
    if (t >= ts[n - 1]) return vs[n - 1] + m[n - 1] * (t - ts[n - 1]);
    let i = 0;
    while (t > ts[i + 1]) i++;
    const x = (t - ts[i]) / h[i], x2 = x * x, x3 = x2 * x;
    return (2 * x3 - 3 * x2 + 1) * vs[i] + (x3 - 2 * x2 + x) * h[i] * m[i] + (3 * x2 - 2 * x3) * vs[i + 1] + (x3 - x2) * h[i] * m[i + 1];
  };
}

/**
 * An ease whose speed is shaped like x^p (1 − x)^q: it peaks at p / (p + q), and is flat at both ends. (1, 2)
 * is a shove that dies away; (3, 1.5) gathers speed and lands late.
 */
export function shaped(p: number, q: number): Ease {
  const N = 512, cum = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const x = (i - 0.5) / N;
    cum[i] = cum[i - 1] + Math.pow(x, p) * Math.pow(1 - x, q);
  }
  for (let i = 1; i <= N; i++) cum[i] /= cum[N];
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const s = x * N, i = Math.floor(s);
    return cum[i] + (cum[i + 1] - cum[i]) * (s - i);
  };
}

// ------------------------------------------------------------------------------------------------ shots

export interface DollyKey {
  t: number;
  pos: V3;
  /** a point to look at, or the angles (each yaw is taken the short way from the key before: a long turn needs keys) */
  look?: V3;
  yaw?: number;
  pitch?: number;
  roll?: number;
  fov: number;
  /** the camera is at rest here */
  rest?: boolean;
}

/** a camera moving through keyed poses */
export function dolly(keys: DollyKey[]): Shot {
  const ts = keys.map((k) => k.t);
  const yaws: number[] = [], pitches: number[] = [];
  keys.forEach((k, i) => {
    const [a, e] = k.look ? azAltOf(sub(k.look, k.pos)) : [k.yaw ?? 0, k.pitch ?? 0];
    const y = k.yaw ?? a;
    yaws.push(i === 0 ? y : yaws[i - 1] + wrap180(y - yaws[i - 1]));
    pitches.push(k.pitch ?? e);
  });
  const rest = keys.map((k) => (k.rest ? 0 : undefined));
  const P = [0, 1, 2].map((c) => curve(ts, keys.map((k) => k.pos[c]), rest));
  const Y = curve(ts, yaws, rest), E = curve(ts, pitches, rest), R = curve(ts, keys.map((k) => k.roll ?? 0), rest);
  const T = curve(ts, keys.map((k) => Math.log(Math.tan((k.fov * RAD) / 2))), rest);
  return (t) => ({ pos: [P[0](t), P[1](t), P[2](t)], yaw: Y(t), pitch: E(t), roll: R(t), fov: (2 * Math.atan(Math.exp(T(t)))) / RAD });
}

/** a camera about a subject: distance, direction from the subject (°), the subject on the screen (half-heights) */
export interface Rig {
  d: number;
  az: number;
  el: number;
  ox: number;
  oy: number;
  /** tan(fov/2) */
  tv: number;
  roll: number;
}

export function toRig(p: Pose, s: V3): Rig {
  const v = sub(p.pos, s);
  const [az, el] = azAltOf(v);
  const q = scale(v, -1);
  const f = dirOf(p.yaw, p.pitch), r = dirOf(p.yaw + 90, 0), u = cross(r, f);
  const tv = Math.tan((p.fov * RAD) / 2);
  const cz = dot(q, f);
  return { d: len(v), az, el, ox: dot(q, r) / (cz * tv), oy: dot(q, u) / (cz * tv), tv, roll: p.roll };
}

export function fromRig(g: Rig, s: V3): Pose {
  const pos = add(s, scale(dirOf(g.az, g.el), g.d));
  // turn the camera (before its roll) so that the subject, seen at azimuth az + 180 and elevation −el, lands on (ox, oy)
  const v = norm([g.ox * g.tv, g.oy * g.tv, 1]);
  const rho = Math.hypot(v[1], v[2]), phi = Math.atan2(v[1], v[2]);
  const th = Math.asin(Math.max(-1, Math.min(1, Math.sin(-g.el * RAD) / rho))) - phi;
  const h = v[2] * Math.cos(th) - v[1] * Math.sin(th);
  const yaw = g.az + 180 - Math.atan2(v[0], h) / RAD;
  return { pos, yaw, pitch: th / RAD, roll: g.roll, fov: (2 * Math.atan(g.tv)) / RAD };
}

export interface RigKey {
  t: number;
  rig: Rig;
  rest?: boolean;
}

/** a camera moving about a subject through keyed rigs (each azimuth taken the short way from the one before) */
export function rigShot(s: V3, keys: RigKey[]): Shot {
  const ts = keys.map((k) => k.t);
  const rest = keys.map((k) => (k.rest ? 0 : undefined));
  const az: number[] = [];
  keys.forEach((k, i) => az.push(i === 0 ? k.rig.az : az[i - 1] + wrap180(k.rig.az - az[i - 1])));
  const ch = (f: (g: Rig) => number) => curve(ts, keys.map((k) => f(k.rig)), rest);
  const D = ch((g) => Math.log(g.d)), A = curve(ts, az, rest), E = ch((g) => g.el), X = ch((g) => g.ox), Y = ch((g) => g.oy);
  const T = ch((g) => Math.log(g.tv)), R = ch((g) => g.roll);
  return (t) => fromRig({ d: Math.exp(D(t)), az: A(t), el: E(t), ox: X(t), oy: Y(t), tv: Math.exp(T(t)), roll: R(t) }, s);
}

/** a rig key from a pose, with changes */
export function rigKey(t: number, s: V3, p: Pose, change: Partial<Rig> & { dz?: number; daz?: number; del?: number } = {}, rest?: boolean): RigKey {
  const g = toRig(p, s);
  const { dz = 1, daz = 0, del = 0, ...set } = change;
  return { t, rig: { ...g, d: g.d * dz, az: g.az + daz, el: g.el + del, ...set }, rest };
}

// ------------------------------------------------------------------------------------------------ the take

export interface Blend {
  t0: number;
  t1: number;
  to: Shot;
  /** mix in this subject's frame (else positions and angles straight) */
  about?: V3;
  ease?: Ease;
  /** a separate ease for the lens (tan(fov/2)), so a pull can open the lens before it flies */
  lens?: Ease;
  /** a bow out of the straight line: degrees of azimuth and elevation at its height, which is at u = peak (½) */
  bow?: { az?: number; el?: number; peak?: number };
}

function mixWorld(a: Pose, b: Pose, u: number): Pose {
  const ta = Math.log(Math.tan((a.fov * RAD) / 2)), tb = Math.log(Math.tan((b.fov * RAD) / 2));
  return {
    pos: add(a.pos, scale(sub(b.pos, a.pos), u)),
    yaw: a.yaw + wrap180(b.yaw - a.yaw) * u,
    pitch: a.pitch + (b.pitch - a.pitch) * u,
    roll: a.roll + (b.roll - a.roll) * u,
    fov: (2 * Math.atan(Math.exp(ta + (tb - ta) * u))) / RAD,
  };
}

function mixAbout(a: Pose, b: Pose, s: V3, u: number, ul: number, bow: Blend['bow']): Pose {
  const ra = toRig(a, s), rb = toRig(b, s);
  const l = (x: number, y: number) => x + (y - x) * u;
  const g = (x: number, y: number, v = u) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * v);
  const k = Math.sin(Math.PI * Math.pow(u, Math.log(0.5) / Math.log(bow?.peak ?? 0.5)));
  return fromRig(
    {
      d: g(ra.d, rb.d),
      az: ra.az + wrap180(rb.az - ra.az) * u + (bow?.az ?? 0) * k,
      el: l(ra.el, rb.el) + (bow?.el ?? 0) * k,
      ox: l(ra.ox, rb.ox),
      oy: l(ra.oy, rb.oy),
      tv: g(ra.tv, rb.tv, ul),
      roll: l(ra.roll, rb.roll),
    },
    s,
  );
}

/** the first shot, handed on by each blend in turn (blends in order of t0; they may overlap) */
export function take(first: Shot, blends: Blend[]): Shot {
  return (t) => {
    let p = first(t);
    for (const b of blends) {
      if (t <= b.t0) break;
      const q = b.to(t);
      if (t >= b.t1) {
        p = q;
        continue;
      }
      const x = (t - b.t0) / (b.t1 - b.t0), u = (b.ease ?? ease.smoother)(x);
      p = b.about ? mixAbout(p, q, b.about, u, b.lens ? b.lens(x) : u, b.bow) : mixWorld(p, q, u);
    }
    return p;
  };
}

/** a slow wander on each axis (yaw, pitch, roll), about ±1: three sines a channel at unrelated rates */
function breath(t: number): [number, number, number] {
  const w = (a: number, b: number, c: number, ph: number) =>
    (Math.sin(2 * Math.PI * a * t + ph) + 0.6 * Math.sin(2 * Math.PI * b * t + 2.1 * ph) + 0.35 * Math.sin(2 * Math.PI * c * t + 3.7 * ph)) / 1.95;
  return [w(0.11, 0.23, 0.41, 0.7), w(0.13, 0.29, 0.47, 2.3), w(0.07, 0.19, 0.37, 4.1)];
}

/** a knock at t0: a damped swing, starting smoothly */
function knock(t: number, t0: number, hz: number, tau: number): number {
  if (t <= t0) return 0;
  const a = t - t0;
  return (1 - Math.exp(-a / 0.04)) * Math.exp(-a / tau) * Math.sin(2 * Math.PI * hz * a);
}

// ------------------------------------------------------------------------------------------------ the film's take

/** the hanging composition of 百丈冰 and 丛中笑: the cliff on the axis, the moon above it, the bridge at the foot */
export const WIDE: Pose = poseAt([0, 150, 1040], [0, 150 + 1040 * Math.tan(6.5 * RAD), 0], 34);

/**
 * The film's take (DESIGN §2.1, §3). `plum`: the middle of the nine 消寒 flowers; `ly`: Lu You's flowers; `sky(t)`:
 * the sky at film time t (the moon's line).
 *
 * Every frame is to hang on a wall, not only the ones the camera passes through slowly: while it moves, something
 * holds the picture (the old tree, the bridge, the fall's thread, the plum, the gorge), and the camera goes round
 * it, along it or past it. It never looks flat at the cliff from closer than half a kilometre (a wall of rock is not
 * a picture). The route is a palindrome: the bridge → the cliff → the plum → down the gorge with the light → the
 * bridge → the cliff.
 */
export function filmCamera3d(
  c: (ref: string, off?: number) => number,
  hit: (ref: string) => number,
  places: { plum: V3; ly: V3 },
  sky: (t: number) => SkyNow,
  end: number,
): (t: number) => Cam {
  const { plum, ly } = places;
  const tRead = c('读'), tTurn = hit('反');
  const petal = (t: number) => heroPetal(t, tRead, tTurn);
  // the line from the fall's foot through the bridge's gap, run on downstream: from it the fall stands in the gap
  const gapX = (z: number) => -47.76 - (47.76 / 136) * (z - 120);

  // ---- 序: 平远, dusk, rain, mist; the cliff is lost in the mist and only the fall's thread comes down out of it.
  // From the far bank: the old tree on the left, its long limb reaching over the water to the broken bridge (title,
  // date); the camera drifts in under the limb's tip. 读: a petal lets go of the limb and the camera goes down with
  // it to the water; it lands on 反, in front of the arch and its reflection. 反: the camera turns its eyes up and
  // backs away along the line on which the fall stands in the bridge's gap, until the limb points at the gap from
  // the foreground and the thread rises out of it into the mist.
  const tl = tTurn;
  const atPetal = (t: number, dx: number, dy: number, dz: number): DollyKey => {
    const q = petal(t);
    return { t, pos: [q[0] + dx, q[1] + dy, q[2] + dz], look: q, fov: 40 };
  };
  const prologue = dolly([
    { t: 0, pos: [-39.0, 0.7, 140.5], look: [-50.2, 0.4, 122.4], fov: 38 },
    { t: c('卜'), pos: [-40.6, 0.4, 137.2], look: [-50.4, 0.1, 122.8], fov: 39 },
    { t: c('梅[一]'), pos: [-43.0, -0.3, 133.6], look: [-50.6, -0.3, 123.4], fov: 40 },
    { t: c('月'), pos: [-45.3, -0.9, 131.0], look: [-50.8, -0.5, 124.0], fov: 40 },
    atPetal(tRead, 3.7, -0.75, 4.6),
    atPetal(tRead + 0.35 * (tl - tRead), 3.1, -0.15, 4.1),
    atPetal(tRead + 0.7 * (tl - tRead), 2.5, 0.25, 3.6),
    atPetal(tl, 2.0, 0.55, 3.2),
    { t: c('其'), pos: [-48.7, -2.3, 129.5], look: [-48.2, -1.6, 120], fov: 40 },
    { t: c('意'), pos: [-49.8, -1.6, 130.6], look: [-47.6, 1.2, 119.5], fov: 42 },
    { t: c('用'), pos: [gapX(132.2), -0.4, 132.2], look: [-30, 20, 70], fov: 44 },
    { t: c('之'), pos: [gapX(133.3), 0.0, 133.3], look: [0, 40, -16], fov: 44 },
    { t: c('之>', 1.6), pos: [gapX(137.6), 0.5, 137.6], look: [0, 46, -16], fov: 44 },
    { t: hit('风'), pos: [gapX(141.0), 0.8, 141.0], look: [0, 50, -16], fov: 44 },
    { t: hit('风') + 1, pos: [gapX(143.0), 1.2, 143.0], look: [0, 53, -16], fov: 44 },
  ]);

  // ---- 风雨送春归 · 飞雪迎春到: the gust throws the camera back and up. 送: it looks down on the bridge and the old
  // tree as the petals are torn off and the mist takes them; 归: up the stream's bends to the pool and the thread of
  // the fall; through the storm the cliff comes out of the cloud from the left, oblique, its top line against the
  // sky; the year blows past (petals, leaves, snow) and the fall freezes. It comes round onto the axis and to rest in
  // the hanging composition through 百丈冰: the one still moment, on 冰.
  const tWind = hit('风');
  const atWind = prologue(tWind);
  const wide = dolly([
    { t: tWind, pos: atWind.pos, yaw: atWind.yaw, pitch: atWind.pitch, fov: atWind.fov },
    { t: c('雨'), pos: [-57.5, 3.2, 147], look: [-49, 3, 119], roll: -1.5, fov: 46 },
    { t: c('送'), pos: [-62, 11, 157], look: [-48.5, -0.5, 121], roll: -2, fov: 47 },
    { t: c('归'), pos: [-73, 26, 188], look: [-43, 8, 106], roll: -2.5, fov: 47 },
    { t: c('飞'), pos: [-92, 58, 282], look: [-22, 95, 22], roll: -2.5, fov: 46 },
    { t: c('雪'), pos: [-97, 71, 332], look: [-14, 128, 12], roll: -2, fov: 45 },
    { t: c('迎春[到]'), pos: [-84, 109, 525], look: [0, 200, 0], roll: -1.5, fov: 40 },
    { t: c('已'), pos: [-36, 138, 852], look: [0, 255, 0], roll: -0.5, fov: 36 },
    { t: c('百'), pos: add(WIDE.pos, [-3.5, -1.2, -24]), look: [0, 267.2, 0], fov: 34.4 },
    { t: c('冰'), pos: add(WIDE.pos, [-0.4, -0.2, -4]), look: [0, 268.4, 0], fov: WIDE.fov },
    { t: hit('犹'), pos: WIDE.pos, yaw: WIDE.yaw, pitch: WIDE.pitch, fov: WIDE.fov, rest: true },
  ]);

  // ---- 犹有花枝俏 · 俏也不争春: the push, kept a picture all the way: the plum low in the frame on the cliff's lip,
  // the sky over it and the moon coming in from the upper right to stand behind the flowers on 枝. Then round the
  // branch, slowly, rising a little, and on into the moon's line.
  const tBranch = hit('枝');
  const atBranch = sky(tBranch);
  const near = poseAt(add(plum, scale(dirOf(atBranch.moonAz, atBranch.moonAlt), -2.4)), add(plum, [-0.22, 0.2, 0]), 28);
  const gN = toRig(near, plum), gW = toRig(WIDE, plum);
  const rk = (t: number, g: Partial<Rig>): RigKey => ({ t, rig: { ...gN, ...g } });
  const branch = rigShot(plum, [
    { t: hit('犹'), rig: gW },
    rk(c('有'), { d: 560, az: gW.az + 0.2 * (gN.az - gW.az), el: gW.el - 1.5, ox: -0.04, oy: 0.04, tv: Math.tan(16.6 * RAD) }),
    rk(c('有[花]'), { d: 120, az: gW.az + 0.55 * (gN.az - gW.az), el: gW.el + 0.5 * (gN.el - gW.el), ox: -0.08, oy: -0.16, tv: Math.tan(16 * RAD) }),
    rk(c('有[花]', 0.36), { d: 16, az: gW.az + 0.85 * (gN.az - gW.az), el: gW.el + 0.85 * (gN.el - gW.el), ox: -0.04, oy: -0.1, tv: Math.tan(15 * RAD) }),
    rk(tBranch, {}),
    rk(hit('枝[俏]'), { az: gN.az + 1.5, el: gN.el + 0.5, d: gN.d * 1.01 }),
    rk(c('[俏]也'), { az: gN.az + 5, el: gN.el + 2.5, d: gN.d * 1.04 }),
    rk(c('争'), { az: gN.az + 8, el: gN.el + 4.5, d: gN.d * 1.08, tv: Math.tan(15 * RAD) }),
    rk(c('只'), { az: gN.az + 10, el: gN.el + 6, d: gN.d * 1.1, tv: Math.tan(15 * RAD) }),
    rk(hit('报'), { az: gN.az + 12, el: gN.el + 7, d: gN.d * 1.12, tv: Math.tan(15 * RAD) }),
  ]);

  // ---- 只把春来报: back away down the moon's line while zooming in, the branch keeping its size: the moon swells
  // behind it, and on 报 the sun rises behind the camera (日、人、梅、月四点一线); a little after, the drop.
  const heightAtPlum = 2 * 2.4 * Math.tan(14 * RAD);
  const tSun = hit('报');
  const moonLine: Shot = (t) => {
    const s = sky(t);
    const d = 25 * (1 + 0.12 * Math.max(0, t - tSun) / (1 + 0.25 * Math.max(0, t - tSun)));
    return fromRig({ d, az: s.moonAz + 180, el: -s.moonAlt, ox: 0, oy: 0, tv: heightAtPlum / 2 / d, roll: 0 }, plum);
  };

  // ---- 待到山花烂漫时: the camera lets the moon go and comes round the plum by the north, over the lip, the lens
  // opening, until it stands behind the flowers and sees what they see: the sun up at the gorge's mouth and the
  // light pouring down its walls, the mist burning off (烂). Then it goes over the edge and down the gorge with the
  // light (漫, 时), pulls out over the pool and skims down the stream to the bridge.
  const tLet = c('报>', 0.55);
  const gL = toRig(moonLine(tLet), plum);
  const round = rigShot(plum, [
    { t: tLet, rig: gL },
    { t: c('待'), rig: { ...gL, d: 19, az: gL.az - 14, el: -1, ox: 0, oy: -0.05, tv: Math.tan(5 * RAD) } },
    { t: c('山'), rig: { ...gL, d: 13, az: 58, el: 9, ox: 0.04, oy: -0.15, tv: Math.tan(17 * RAD), roll: 3 } },
    { t: c('山[花]'), rig: { ...gL, d: 11, az: 18, el: 15, ox: 0.05, oy: -0.25, tv: Math.tan(23 * RAD), roll: 4 } },
    { t: c('烂'), rig: { ...gL, d: 10, az: -40, el: 20, ox: 0.02, oy: -0.42, tv: Math.tan(27 * RAD), roll: 2 } },
    { t: c('漫'), rig: { ...gL, d: 11, az: -62, el: 22, ox: 0, oy: -0.55, tv: Math.tan(28 * RAD), roll: 0 } },
  ]);
  const tOver = c('漫');
  const atOver = round(tOver);
  const plunge = dolly([
    { t: tOver, pos: atOver.pos, yaw: atOver.yaw, pitch: atOver.pitch, roll: atOver.roll, fov: atOver.fov },
    { t: c('时'), pos: [1, 328, 12], look: [-14, 150, 360], roll: -3, fov: 56 },
    { t: c('时', 0.5), pos: [-12, 262, 50], look: [-26, 70, 380], roll: -5, fov: 56 },
    { t: c('时', 1.0), pos: [-24, 160, 82], look: [-36, 20, 360], roll: -5, fov: 54 },
    { t: c('时', 1.45), pos: [-35, 70, 98], look: [-44, 0, 280], roll: -3, fov: 51 },
    { t: c('她', -0.2), pos: [-44, 16, 106], look: [-49, 1, 190], roll: -1, fov: 48 },
    { t: c('她'), pos: [-46.5, 6, 109], look: [-50, 1.2, 160], fov: 46 },
  ]);

  // ---- 她在丛中笑: round Lu You's old tree, in flower now (丛: 断桥边陆游的梅也在花里), from upstream to the far
  // bank, until it stands where the film began: the tree on the left, its limb to the bridge, the cliff behind in
  // flower. Then back and up away from them, looking down on the bridge and the stream as the gust once took us,
  // the cliff's top coming into the frame only once it is far enough to be a picture, into the hanging composition
  // (首尾同框); through the inscription it drifts back a little and comes to rest at the seal.
  const tree: V3 = [ly[0], ly[1], ly[2]];
  const tHer = c('她');
  const gH = toRig(plunge(tHer), tree);
  const smile = rigShot(tree, [
    { t: tHer, rig: gH },
    { t: c('在'), rig: { ...gH, d: gH.d * 0.95, az: gH.az + 38, el: gH.el - 6, roll: 2 } },
    { t: c('丛'), rig: { ...gH, d: gH.d * 0.95, az: gH.az + 68, el: gH.el - 9, roll: 2 } },
    { t: c('中'), rig: { ...gH, d: gH.d * 1.05, az: gH.az + 100, el: gH.el - 10, roll: 1 } },
  ]);
  const tBack = c('中');
  const atBack = smile(tBack);
  const away = dolly([
    { t: tBack, pos: atBack.pos, yaw: atBack.yaw, pitch: atBack.pitch, roll: atBack.roll, fov: atBack.fov },
    { t: c('中', 0.6), pos: [-38, 12, 165], look: [-48, 1, 119], roll: 1, fov: 46 },
    { t: hit('笑'), pos: [-30, 62, 285], look: [-34, 18, 85], roll: 0.5, fov: 46 },
    { t: hit('笑') + 1, pos: [-16, 128, 520], look: [-4, 150, 0], fov: 42 },
    { t: hit('笑') + 2.2, pos: [-4, 148, 860], look: [0, 255, 0], fov: 36 },
    { t: hit('笑') + 4, pos: [0, 151, 1030], look: [0, 268, 0], fov: 34.1 },
    { t: end, pos: add(WIDE.pos, [0, 4, 36]), yaw: WIDE.yaw, pitch: WIDE.pitch, fov: WIDE.fov, rest: true },
  ]);

  const film = take(prologue, [
    { t0: tWind, t1: tWind + 0.9, to: wide, ease: shaped(1.2, 2.6) },
    { t0: hit('犹'), t1: c('有'), to: branch, about: plum },
    { t0: c('争'), t1: tSun, to: moonLine, about: plum, ease: shaped(2.6, 1.6) },
    { t0: tLet, t1: c('待'), to: round, about: plum, ease: shaped(2, 1.5) },
    { t0: tOver, t1: c('时'), to: plunge },
    { t0: tHer, t1: c('在'), to: smile, about: tree },
    { t0: tBack, t1: c('中', 0.5), to: away },
  ]);

  // the breath: wider by the water, nearly still in the hanging compositions; the knocks of 风 and 俏
  const tSpring = hit('枝[俏]');
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const amp = (t: number) =>
    0.22 -
    0.1 * sm(tWind, tWind + 3, t) -
    0.07 * sm(c('已'), c('百'), t) +
    0.05 * sm(hit('犹'), hit('枝'), t) -
    0.04 * sm(c('她'), hit('笑'), t) -
    0.02 * sm(hit('笑'), end, t);

  return (t: number): Cam => {
    const p = film(t);
    const k = p.fov / 40;
    const [by, bp, br] = breath(t);
    const a = amp(t) * k;
    const kw = knock(t, tWind, 1.3, 0.7) * k, ks = knock(t, tSpring, 2.2, 0.35) * k;
    return camOf({
      ...p,
      yaw: p.yaw + a * by + 0.5 * kw + 0.2 * ks,
      pitch: p.pitch + a * bp + 0.35 * kw - 0.35 * ks,
      roll: p.roll + 1.4 * a * br + 0.8 * kw,
    });
  };
}
