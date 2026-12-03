// 卜算子·咏梅: the world in metres, for the 3-D greybox now and the painted shots later (films/busuanzi-yongmei/docs/DESIGN.md §2).
//
// y is up. The cliff's face is roughly the plane z = 0 and faces +z, which is azimuth 95° (E): the face takes
// the sunrise (az ≈ 117° on 23 Dec at 庐山, a little to the right of straight on) and the full moon sets behind it
// (az ≈ 295°, upper right in the wide view). −z is az 275°, +x az 5° (north).
// The cliff is 百丈 = 333 m. The waterfall falls in a gully at x = 0; the plum grows on the gully's right shoulder
// at the top and leans out over the fall. The stream leaves the pool at the foot towards +z, under the broken
// bridge, with Lu You's old plum on its bank. Side walls close the valley into a gorge that opens downstream.
//
// The smooth parts of the terrain are here and in yongmei/greybox.wgsl (keep the two the same); the shader adds
// the noise, calmed near the places things stand on.

import { Rng } from '@runzhi/engine/core/rng';

export type V3 = [number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
export const lerp3 = (a: V3, b: V3, u: number): V3 => add(a, scale(sub(b, a), u));

const RAD = Math.PI / 180;
const smoothstep = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// ------------------------------------------------------------------------------------------------ the compass

/** azimuth (° from north, clockwise) of −z */
export const AZ_MINUS_Z = 275;

/** unit vector towards azimuth az (°) at altitude alt (°) */
export function dirOf(az: number, alt: number): V3 {
  const d = (az - AZ_MINUS_Z) * RAD, h = alt * RAD;
  return [Math.cos(h) * Math.sin(d), Math.sin(h), -Math.cos(h) * Math.cos(d)];
}

/** [azimuth, altitude] (°) of a direction */
export function azAltOf(v: V3): [number, number] {
  const az = AZ_MINUS_Z + Math.atan2(v[0], -v[2]) / RAD;
  return [((az % 360) + 360) % 360, Math.asin(Math.max(-1, Math.min(1, v[1] / (len(v) || 1)))) / RAD];
}

// ------------------------------------------------------------------------------------------------ the terrain

export const CLIFF_H = 333;

/** x of the stream's middle at z (it leaves the pool at x = 0) */
export const streamX = (z: number) => -50 * Math.sin((z * Math.PI) / 240) + 18 * (Math.sin(z * 0.0057 + 1) - Math.sin(1));

/** z of the cliff's face (smooth part): the gully of the fall at x = 0, the head wall curving forward into the gorge */
export const faceZ = (x: number) => -16 * Math.exp((-x * x) / 392) + 0.0025 * x * x;

/** the top of the cliff and the land behind it (smooth part): the fall's channel, the range in the south-west */
export const topY = (x: number, z: number) =>
  CLIFF_H -
  0.24 * Math.max(z, 0) -
  5 * Math.exp((-x * x) / 12.5) +
  (55 + 40 * smoothstep(30, -30, x)) * smoothstep(40, 150, Math.abs(x)) +
  330 * smoothstep(-300, -2600, z) * smoothstep(150, -700, x);

/** the inner faces of the gorge's side walls (|x|) and their tops */
export const wallX = (y: number, z: number) => 170 + 0.16 * Math.max(z, 0) + 0.22 * y;
export const wallTop = (z: number) => CLIFF_H - 60 - 0.22 * Math.max(z, 0);

/** the valley floor (smooth part): falling downstream, the stream's channel, the pool at the foot, scree */
export function floorY(x: number, z: number) {
  const s = Math.abs(x - streamX(z));
  return (
    -0.02 * z -
    1.6 * (1 - smoothstep(2, 6, s)) +
    0.08 * Math.max(s - 6, 0) -
    3.5 * (1 - smoothstep(18, 32, Math.hypot(x, z - 18))) +
    14 * (1 - smoothstep(0, 45, z - faceZ(x))) * smoothstep(14, 40, Math.abs(x))
  );
}
export const waterY = (z: number) => -0.6 - 0.02 * z;

// ------------------------------------------------------------------------------------------------ places

/** the broken stone bridge: centre on the stream at z = 120, spanning across it (along x) */
export const BRIDGE: V3 = [streamX(120), floorY(streamX(120) + 8, 120), 120];

/** where the cliff's plum is rooted: in the crack at the edge, on the gully's right shoulder */
export const PLUM_ROOT: V3 = [5.5, topY(5.5, -10) - 0.2, faceZ(5.5) - 0.25];
/** the horizontal direction the plum leans: out over the lip of the fall, towards the gully and a little forward */
export const PLUM_LEAN: V3 = [-0.9397, 0, 0.342];

/** Lu You's plum on the left bank by the bridge */
export const LY_ROOT: V3 = [streamX(127) - 8, floorY(streamX(127) - 8, 127) - 0.15, 127];

/** where the petal the camera follows leaves Lu You's tree: under the long limb, over the water */
export const PETAL_FROM: V3 = [-50.9, -0.55, 124.7];

/**
 * The petal the camera follows down (camera3d.ts; drawn with the others in greybox.ts): it leaves the long limb at
 * tr (读), falls swaying to the stream and lands on the water at tl (反), in front of the bridge's arch, then drifts
 * away down the stream.
 */
export function heroPetal(t: number, tr: number, tl: number): V3 {
  const z0 = 125.6, off = -3.0;
  if (t >= tl) {
    const z = z0 + 0.5 * (t - tl);
    return [streamX(z) + off, waterY(z) + 0.02, z];
  }
  const to: V3 = [streamX(z0) + off, waterY(z0) + 0.02, z0];
  // it lets go slowly, then falls at its own speed, swaying less as it nears the water
  const a = Math.max(0, t - tr), T = tl - tr;
  const u = Math.max(0, Math.min(1, (a - 0.25 * (1 - Math.exp(-a / 0.25))) / (T - 0.25 * (1 - Math.exp(-T / 0.25)))));
  const k = 1 - u, sw = Math.min(1, a / 0.5) * k;
  return [to[0] + (PETAL_FROM[0] - to[0]) * k + 0.25 * Math.sin(2.7 * a) * sw, to[1] + (PETAL_FROM[1] - to[1]) * k, to[2] + (PETAL_FROM[2] - to[2]) * k + 0.18 * Math.sin(1.9 * a + 1) * sw];
}

// ------------------------------------------------------------------------------------------------ the trees

/** round cone a→b (radii ra, rb) */
export interface Cap {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
}
/** a disc: a petal, a flower seen far, a bud (rounded) */
export interface Disc {
  c: V3;
  n: V3;
  r: number;
  /** half thickness */
  h: number;
  /** rounding radius */
  round: number;
  mat: number;
  /** 0–80 for the 消寒 petals, else −1 */
  petal: number;
}

/** material ids shared with greybox.wgsl */
export const MAT = { rock: 1, ice: 3, water: 4, bridge: 5, wood: 6, flower: 7, petal: 8, bud: 9, lyWood: 10, lyFlower: 11 } as const;

export interface Tree {
  caps: Cap[];
  discs: Disc[];
}

interface Limb {
  pts: V3[];
  rs: number[];
  dirs: V3[];
}

function randUnit(rng: Rng): V3 {
  const z = rng.range(-1, 1), a = rng.range(0, Math.PI * 2), s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

/** a limb as a polyline: n segments of length l, radius r0 → r1, turning by `wiggle` and pulled by `trop` each step */
function grow(rng: Rng, p0: V3, d0: V3, n: number, l: number, r0: number, r1: number, wiggle: number, trop: V3): Limb {
  const pts: V3[] = [p0], rs = [r0], dirs: V3[] = [];
  let d = norm(d0), p = p0;
  for (let i = 1; i <= n; i++) {
    d = norm(add(add(d, scale(randUnit(rng), wiggle)), trop));
    p = add(p, scale(d, l * rng.range(0.85, 1.15)));
    pts.push(p);
    rs.push(r0 + ((r1 - r0) * i) / n);
    dirs.push(d);
  }
  return { pts, rs, dirs };
}

function capsOf(l: Limb, out: Cap[]) {
  for (let i = 0; i + 1 < l.pts.length; i++) out.push({ a: l.pts[i], b: l.pts[i + 1], ra: l.rs[i], rb: l.rs[i + 1] });
}

/** a direction turned from d by `deg` towards a random side, biased up */
function branchOff(rng: Rng, d: V3, deg: number, up = 0.3): V3 {
  let side = cross(d, randUnit(rng));
  if (len(side) < 1e-3) side = cross(d, [0, 1, 0]);
  side = norm(side);
  const a = deg * RAD;
  return norm(add(add(scale(d, Math.cos(a)), scale(side, Math.sin(a))), [0, up, 0]));
}

/** the five or nine petals of a flower at c facing n (radius R); `petal0` ≥ 0 numbers a 消寒 flower's petals */
function flowerDiscs(rng: Rng, c: V3, n: V3, R: number, mat: number, petal0: number, out: Disc[]) {
  let e1 = cross(n, [0.3, 1, 0.2]);
  e1 = norm(len(e1) < 1e-3 ? cross(n, [1, 0, 0]) : e1);
  const e2 = cross(n, e1);
  const ring = (k: number, count: number, a0: number, off: number, r: number, lift: number, tilt: number, idx: number) => {
    const a = a0 + (k / count) * Math.PI * 2;
    const radial = add(scale(e1, Math.cos(a)), scale(e2, Math.sin(a)));
    const pc = add(add(c, scale(radial, off)), scale(n, lift));
    // cupped: the petal's normal leans in towards the axis
    const pn = norm(add(scale(n, Math.cos(tilt * RAD)), scale(radial, -Math.sin(tilt * RAD))));
    out.push({ c: pc, n: pn, r, h: 0.0006, round: 0.0004, mat, petal: idx });
  };
  const a0 = rng.range(0, Math.PI * 2);
  if (petal0 < 0) {
    for (let k = 0; k < 5; k++) ring(k, 5, a0, 0.56 * R, 0.46 * R, 0, 22, -1);
  } else {
    // 复瓣: five outer petals (dyed first), four inner ones lifted
    for (let k = 0; k < 5; k++) ring(k, 5, a0, 0.58 * R, 0.45 * R, 0, 16, petal0 + k);
    for (let k = 0; k < 4; k++) ring(k, 4, a0 + 0.6, 0.3 * R, 0.34 * R, 0.14 * R, 34, petal0 + 5 + k);
  }
}

export interface PlumBuilt extends Tree {
  /** centre of the nine 消寒 flowers (the push's subject) */
  centre: V3;
  /** the nine 消寒 flowers' centres, in dyeing order */
  calendar: V3[];
  /** where flowers sit (for the falling snow at 俏, the drop) */
  tip: V3;
}

/**
 * The plum on the cliff (greybox): an old trunk out of the crack, the main branch reaching left and up over the
 * lip of the fall, a lower branch out towards the valley, a hanging twig, the 气条 shooting straight up with no
 * flowers, short twigs with flowers and buds, and nine nine-petalled 消寒 flowers on the main branch.
 */
export function buildPlum(seed = 1961): PlumBuilt {
  const rng = new Rng(seed);
  const caps: Cap[] = [], discs: Disc[] = [];
  const lean = PLUM_LEAN;
  const trunk = grow(rng, PLUM_ROOT, [lean[0] * 0.35, 0.5, 0.8], 4, 0.2, 0.05, 0.032, 0.45, scale(lean, 0.1));
  capsOf(trunk, caps);
  const tEnd = trunk.pts[trunk.pts.length - 1];
  const main = grow(rng, tEnd, [lean[0] * 0.85, 0.55, lean[2] * 0.5 + 0.1], 7, 0.2, 0.03, 0.005, 0.32, [lean[0] * 0.04, 0.012, 0]);
  const low = grow(rng, trunk.pts[2], [lean[0] * 0.25, 0.1, 0.95], 5, 0.17, 0.02, 0.004, 0.32, [0, -0.04, 0]);
  const hang = grow(rng, main.pts[2], [lean[0] * 0.4, -0.45, 0.5], 4, 0.12, 0.009, 0.003, 0.25, [0, -0.06, 0]);
  const shoot = grow(rng, trunk.pts[3], [0.04, 1, 0.1], 3, 0.3, 0.008, 0.003, 0.015, [0, 0, 0]);
  for (const l of [main, low, hang, shoot]) capsOf(l, caps);

  // flower sites: short twigs off the flowering limbs (flowers at their nodes and tips), flowers on the nodes
  interface Site {
    p: V3;
    on: V3;
    score: number;
  }
  const sites: Site[] = [];
  const toCam: V3 = norm([0, 0.17, 0.98]);
  for (const [li, l] of [main, low, hang].entries()) {
    for (let i = 1; i < l.pts.length; i++) {
      const d = l.dirs[i - 1];
      const nTw = 1 + Math.floor(rng.next() * 2.4);
      for (let k = 0; k < nTw; k++) {
        const tw = grow(rng, l.pts[i], branchOff(rng, d, rng.range(35, 65)), 3, rng.range(0.04, 0.08), 0.0045, 0.002, 0.25, [0, 0.03, 0]);
        capsOf(tw, caps);
        for (let j = 1; j <= 3; j++) if (j === 3 || rng.next() < 0.45) sites.push({ p: tw.pts[j], on: tw.dirs[j - 1], score: li === 0 ? 1 : 0.5 });
      }
      if (rng.next() < 0.7) {
        const off = norm(cross(d, randUnit(rng)));
        sites.push({ p: add(l.pts[i], scale(off, l.rs[i] + 0.012)), on: off, score: li === 0 ? 1.2 : 0.6 });
      }
    }
  }
  // the 消寒 flowers: the main branch's best-placed sites, spaced
  const centreGuess = main.pts[3];
  const order = sites.map((s, i) => ({ i, k: s.score - 0.8 * len(sub(s.p, centreGuess)) })).sort((a, b) => b.k - a.k);
  const cal: number[] = [];
  for (const o of order) {
    if (cal.length === 9) break;
    if (cal.every((j) => len(sub(sites[j].p, sites[o.i].p)) > 0.075)) cal.push(o.i);
  }
  // dye order: along the branch from the trunk outwards
  cal.sort((a, b) => len(sub(sites[a].p, tEnd)) - len(sub(sites[b].p, tEnd)));
  const calendar: V3[] = cal.map((i) => sites[i].p);
  for (const [si, s] of sites.entries()) {
    const ci = cal.indexOf(si);
    if (ci >= 0) {
      const n = norm(add(add(scale(toCam, 0.75), [0, 0.2, 0]), scale(randUnit(rng), 0.3)));
      flowerDiscs(rng, s.p, n, 0.025, MAT.petal, ci * 9, discs);
    } else if (cal.some((j) => len(sub(sites[j].p, s.p)) < 0.03)) {
      continue;
    } else if (rng.next() < 0.35) {
      discs.push({ c: s.p, n: s.on, r: 0.003, h: 0.0028, round: 0.0035, mat: MAT.bud, petal: -1 });
    } else {
      const facing = rng.next() < 0.2 ? randUnit(rng) : add(scale(toCam, 0.6), scale(randUnit(rng), 0.5));
      flowerDiscs(rng, s.p, norm(facing), 0.02, MAT.flower, -1, discs);
    }
  }
  // the 气条 ends in a bud
  const tip = shoot.pts[shoot.pts.length - 1];
  discs.push({ c: tip, n: shoot.dirs[2], r: 0.003, h: 0.004, round: 0.0035, mat: MAT.bud, petal: -1 });

  const centre = scale(calendar.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / calendar.length);
  return { caps, discs, centre, calendar, tip: main.pts[main.pts.length - 1] };
}

/**
 * Lu You's plum by the bridge: an old tree some five metres tall leaning to the water, one long limb slanting low
 * over the stream towards the bridge (疏影横斜水清浅), white flowers thinning in the rain
 */
export function buildLuYou(seed = 1168): Tree & { centre: V3; flowers: V3[] } {
  const rng = new Rng(seed);
  const caps: Cap[] = [], discs: Disc[] = [];
  const trunk = grow(rng, LY_ROOT, [0.35, 1, -0.05], 5, 0.5, 0.2, 0.11, 0.22, [0.04, 0, 0]);
  capsOf(trunk, caps);
  const top = trunk.pts[5];
  const limbs = [
    // the long limb over the water, drooping a little
    grow(rng, trunk.pts[2], [0.8, 0.25, -0.55], 9, 0.6, 0.11, 0.015, 0.12, [0, -0.025, 0]),
    grow(rng, top, [-0.55, 0.8, 0.15], 6, 0.45, 0.09, 0.012, 0.25, [0, 0.02, 0]),
    grow(rng, top, [0.45, 0.85, -0.15], 6, 0.45, 0.085, 0.01, 0.25, [0, 0.02, 0]),
    grow(rng, trunk.pts[4], [0.1, 0.8, 0.6], 5, 0.45, 0.07, 0.009, 0.25, [0, 0.01, 0]),
  ];
  let fy = 0;
  for (const l of limbs) {
    capsOf(l, caps);
    for (let i = 2; i < l.pts.length; i++) {
      for (let k = 0; k < 3; k++) {
        const tw = grow(rng, l.pts[i], branchOff(rng, l.dirs[i - 1], rng.range(30, 60), 0.2), 3, rng.range(0.1, 0.2), 0.012, 0.003, 0.2, [0, 0.02, 0]);
        capsOf(tw, caps);
        for (let j = 1; j <= 3; j++) {
          if (rng.next() < 0.55) {
            const p = add(tw.pts[j], scale(randUnit(rng), 0.02));
            discs.push({ c: p, n: norm(add([0, 0.5, 0], randUnit(rng))), r: 0.025, h: 0.003, round: 0.002, mat: MAT.lyFlower, petal: -1 });
            fy += p[1];
          }
        }
      }
    }
  }
  const n = discs.length || 1;
  const centre = scale(discs.reduce((s, d) => add(s, d.c), [0, 0, 0] as V3), 1 / n);
  centre[1] = fy / n;
  return { caps, discs, centre, flowers: discs.map((d) => d.c) };
}

// ------------------------------------------------------------------------------------------------ GPU packing

export interface PackedTrees {
  caps: Float32Array;
  discs: Float32Array;
  clusters: Float32Array;
  /** per tree: [first cluster, cluster count] and a bounding sphere [x, y, z, r] */
  trees: { first: number; count: number; bound: [number, number, number, number] }[];
}

/**
 * Bin each tree's primitives into a grid (cell `cell` m); each cell is a cluster with a bounding sphere, so a
 * point far from a cluster skips its primitives.
 */
export function packTrees(list: { tree: Tree; cell: number; wood: number }[]): PackedTrees {
  const caps: number[] = [], discs: number[] = [], clusters: number[] = [];
  const trees: PackedTrees['trees'] = [];
  let nCaps = 0, nDiscs = 0, nClu = 0;
  for (const { tree, cell, wood } of list) {
    const bins = new Map<string, { caps: Cap[]; discs: Disc[] }>();
    const bin = (p: V3) => {
      const k = p.map((v) => Math.floor(v / cell)).join(',');
      let b = bins.get(k);
      if (!b) bins.set(k, (b = { caps: [], discs: [] }));
      return b;
    };
    for (const c of tree.caps) bin(lerp3(c.a, c.b, 0.5)).caps.push(c);
    for (const d of tree.discs) bin(d.c).discs.push(d);
    const first = nClu;
    let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const b of bins.values()) {
      // bounding sphere: centre of the box of the primitives' extents
      let blo: V3 = [Infinity, Infinity, Infinity], bhi: V3 = [-Infinity, -Infinity, -Infinity];
      const grow3 = (p: V3, r: number) => {
        for (let i = 0; i < 3; i++) {
          blo[i] = Math.min(blo[i], p[i] - r);
          bhi[i] = Math.max(bhi[i], p[i] + r);
        }
      };
      for (const c of b.caps) {
        grow3(c.a, c.ra);
        grow3(c.b, c.rb);
      }
      for (const d of b.discs) grow3(d.c, d.r + d.h + d.round);
      const cc = lerp3(blo, bhi, 0.5);
      let R = 0;
      for (const c of b.caps) R = Math.max(R, len(sub(c.a, cc)) + c.ra, len(sub(c.b, cc)) + c.rb);
      for (const d of b.discs) R = Math.max(R, len(sub(d.c, cc)) + d.r + d.h + d.round);
      clusters.push(cc[0], cc[1], cc[2], R * 1.001 + 1e-4, nCaps, b.caps.length, nDiscs, b.discs.length);
      nClu++;
      for (const c of b.caps) {
        caps.push(c.a[0], c.a[1], c.a[2], c.ra, c.b[0], c.b[1], c.b[2], c.rb, wood, 0, 0, 0);
        nCaps++;
      }
      for (const d of b.discs) {
        discs.push(d.c[0], d.c[1], d.c[2], d.r, d.n[0], d.n[1], d.n[2], d.h, d.mat, d.petal, d.round, 0);
        nDiscs++;
      }
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], blo[i]);
        hi[i] = Math.max(hi[i], bhi[i]);
      }
    }
    const c = lerp3(lo, hi, 0.5);
    trees.push({ first, count: nClu - first, bound: [c[0], c[1], c[2], len(sub(hi, lo)) / 2 + 0.05] });
  }
  return { caps: new Float32Array(caps), discs: new Float32Array(discs), clusters: new Float32Array(clusters), trees };
}
