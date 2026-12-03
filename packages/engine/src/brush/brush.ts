// The brush (画笔): a tuft of hair on a handle, after Chu & Tai (Pacific Graphics 2002; IEEE CG&A 2004).
//
// The tuft is a spine of segments, shorter toward the tip; at each node, an elliptic section that flattens
// against the paper when pressed. Its shape each step is the minimum of an incremental potential:
//   - bending: the bundle's EI follows its radius; stiffening as it bends; plastic when wet (the rest bend
//     creeps toward the shape, up to α per joint);
//   - twist, carried down from the handle (捻管);
//   - flattening: a pressed section spreads wide and thin (its area kept), resisted by the water holding the
//     hairs together and the hairs fanning out of the ferrule;
//   - the water's internal friction on the change since the last step;
//   - friction with the paper: anisotropic (hair slides along itself more easily than across);
//   - the water's pull: wet hair that has touched wet paper is held to it by a bridge of water until it is
//     drawn a meniscus' reach away, which is what plants a touched tip (the bridge forms on contact only:
//     one that reached across the gap would snap whole lengths of belly down at once);
//   - never through the paper: each section may sink by `sink` of its thickness, the flat bottom of a
//     pressed brush;
//   - when the handle pushes the brush tip-first (逆锋), the paper's pores holding the tip back.
// Quasi-static: the hair is light and the water damps it, so the tuft is at equilibrium every step (no
// inertia). Solved in reduced coordinates (a rotation vector per joint: two bend angles and a twist; a
// flattening per node) by damped Newton, warm-started, in float64 with fixed caps, so a stroke is the same
// bit for bit every time. Friction drags a pressed section's patch to one side; that is carried from step
// to step after the solve.
//
// Units: mm and s. Energies are in an arbitrary unit: the handle is displacement-driven, so only the ratios
// of stiffness, contact and friction matter. Frame: x, y on the sheet (y down), z up from the paper.
// Design: films/busuanzi-yongmei/docs/brush/DESIGN.md §3.

import {
  add, col, cross, dot, expSO3, fromCols, jlInv, lerp3, logSO3, madd, mul, mulTv, mulv, norm, normalize, scale, sub,
  transpose, cholSolve, type M3, type V3,
} from './math3';

export interface BrushSpec {
  id: string;
  name: string;
  /** tuft length out of the ferrule, and its radius at the root, mm */
  length: number;
  radius: number;
  /** spine segments, and the ratio of consecutive segment lengths (shorter toward the tip) */
  segments: number;
  taper: number;
  /** tuft radius along its length (s: 0 root → 1 tip) as a fraction of `radius` */
  profile: (s: number) => number;
  /** bending: the bundle's EI follows its radius, EI ∝ profile^fall (2: hairs bend on their own, 4: a solid
   *  rod; wet hair clumps partway), with a floor on the profile at the very tip; `stiffness` is the joint
   *  stiffness a segment of mean length would have at the root; cubic stiffening (per rad) */
  stiffness: number;
  fall: number;
  tipStiff: number;
  cubic: number;
  /** the joint in the ferrule, relative to its neighbour */
  rootStiff: number;
  /** twist stiffness relative to bending */
  twist: number;
  /** plasticity: how far the rest bend may follow the shape, rad per joint, when soaked; how fast it creeps
   *  there (s) */
  plastic: number;
  plasticTime: number;
  /** the water's internal friction: relaxation time when soaked, s */
  relax: number;
  /** friction with the paper along / across the hair */
  muAlong: number;
  muAcross: number;
  /** capillary pull of the paper on wet hair that has touched it: energy per mm of radius and per mean
   *  segment of tuft (relative to `stiffness`), and how far the bridge stretches before it breaks (mm) */
  adhesion: number;
  adhesionRange: number;
  /** how deep a section may sink below the paper, as a fraction of its thickness, before it resists */
  sink: number;
  /** flattening: its stiffness (per mm of radius and per mean segment of tuft, relative to `stiffness`), the
   *  widest a section may get (× its radius), how fast the hairs gather back (s); how far friction may drag
   *  a pressed section's patch to one side (fraction of its half-width) */
  spreadStiff: number;
  spreadMax: number;
  spreadRelax: number;
  skewMax: number;
  /** pore resistance, when the handle pushes the brush tip-first (逆锋): how fast the tip can advance (mm/s)
   *  when nearly upright, its growth per rad of tilt beyond `poreTilt` */
  poreSpeed: number;
  poreSpeedTilt: number;
  poreTilt: number;
  /** radius of the very tip, mm */
  tipRadius: number;
  /** water: µL the tuft holds per mm³ when soaked; how hard it holds it as it empties (van Genuchten's
   *  retention curve: suction scale, kPa, and n — gaps between hairs of every size, so a full brush gives
   *  its water up easily and a nearly dry one holds its last in the tight wedges between hairs about as
   *  hard as the paper pulls); how much harder it holds toward the tip, where the hair packs closest (the
   *  suction scale at a node goes as (radius / its radius)^psiTaper, so the tip is the last to dry); how
   *  easily water moves along the tuft toward where it is held hardest: the soaked bundle's permeability
   *  over water's viscosity (mm²/(s·kPa); Darcy, through the tuft's section; Kozeny–Carman gives ~10 for
   *  60 µm hair half water) */
  hold: number;
  psi: number;
  psiN: number;
  psiTaper: number;
  conduct: number;
}

/** 白云 (mixed hair: goat around a stiff core), the plum painter's workhorse; values are first guesses to
 *  calibrate (DESIGN §3.4, §9) */
export const BAIYUN: BrushSpec = {
  id: 'baiyun', name: '白云(兼毫)',
  length: 32, radius: 4.0, segments: 10, taper: 0.86,
  profile: (s) => (1 + 1.2 * s) * Math.pow(Math.max(0, 1 - s), 0.9),
  stiffness: 1, fall: 5, tipStiff: 0.05, cubic: 1.5, rootStiff: 3, twist: 0.4,
  plastic: 0.03, plasticTime: 1, relax: 0.03,
  muAlong: 0.2, muAcross: 0.45, adhesion: 3e-5, adhesionRange: 0.3,
  sink: 0.5, spreadStiff: 0.0002, spreadMax: 4, spreadRelax: 0.03, skewMax: 0.35,
  poreSpeed: 25, poreSpeedTilt: 300, poreTilt: 0.35,
  tipRadius: 0.12,
  hold: 0.5, psi: 3, psiN: 2, psiTaper: 0.3, conduct: 10,
};

/** 狼毫兰竹 (weasel): springy, holds less water, little plasticity */
export const LANGHAO: BrushSpec = {
  ...BAIYUN, id: 'langhao', name: '狼毫(兰竹)',
  length: 35, radius: 4.5, stiffness: 2.2, fall: 4.5, tipStiff: 0.07, plastic: 0.015, relax: 0.015,
  muAcross: 0.3, spreadStiff: 0.0004, spreadMax: 3,
  hold: 0.38, psi: 4,
};

/** 羊毫 (goat): soft, absorbent, plastic, spreads */
export const YANGHAO: BrushSpec = {
  ...BAIYUN, id: 'yanghao', name: '羊毫',
  length: 40, radius: 5.0, stiffness: 0.45, fall: 5.5, tipStiff: 0.04, plastic: 0.05, plasticTime: 0.6, relax: 0.05,
  muAcross: 0.4, spreadStiff: 0.00015, spreadMax: 5,
  hold: 0.6, psi: 2.5,
};

/** 叶筋 (fine and stiff): outlines, stamens */
export const YEJIN: BrushSpec = {
  ...BAIYUN, id: 'yejin', name: '叶筋',
  length: 18, radius: 1.75, segments: 9, stiffness: 0.6, fall: 4.5, tipStiff: 0.07, plastic: 0.015, relax: 0.015,
  spreadStiff: 0.0004, spreadMax: 3, tipRadius: 0.05,
  hold: 0.4, psi: 4,
};

/** 叶筋 as 圈花 needs it (B5): the same tuft in 15 segments (the most BrushDeposit takes: 16 nodes), so its tip lies down a third of a
 *  mm at a time (at 9, the last segment is ~1.1 mm and every touch of the tip leaves a blot that long); held
 *  upright (its calibration, calib-yejin-xi.json, is measured at alt 0) */
export const YEJIN_XI: BrushSpec = { ...YEJIN, id: 'yejin-xi', name: '叶筋(细)', segments: 15 };

export const BRUSHES: Record<string, BrushSpec> = { baiyun: BAIYUN, langhao: LANGHAO, yanghao: YANGHAO, yejin: YEJIN, 'yejin-xi': YEJIN_XI };

/** Where the tuft's root (the ferrule's mouth) is and how the handle is held. */
export interface HandlePose {
  /** mm on the sheet, and height above the paper */
  x: number;
  y: number;
  z: number;
  /** handle's angle from upright, rad, and the direction its top leans toward (rad, sheet frame) */
  alt: number;
  azim: number;
  /** turn about the handle's own axis, rad (捻管) */
  twist: number;
}

/** The handle's frame: columns (e1, e2, t) with t along the hair, out of the ferrule (down when upright). */
export function handleFrame(p: HandlePose): M3 {
  const rz = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  const ry = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
  // base: e1 = x, e2 = −y, t = −z (right-handed: e1 × e2 = t); then twist about the handle, tilt, lean
  const base: M3 = [1, 0, 0, 0, -1, 0, 0, 0, -1];
  return mul(rz(p.azim), mul(ry(p.alt), mul(rz(p.twist), base)));
}

/** One cut of the tuft by the paper: where a section of the tuft is below the paper plane, projected onto it. */
export interface Chord {
  /** ends on the sheet (mm): toward −e_lat and +e_lat */
  a: [number, number];
  b: [number, number];
  /** the section's centre projected, and how far its lowest point is below the paper (mm) */
  c: [number, number];
  depth: number;
  /** position along the tuft (0 root → 1 tip) and the lateral coordinates of the ends (−1 … 1 of the
   *  section's half-widths; and in mm from the section's centre along its wide axis) */
  s: number;
  va: number;
  vb: number;
  la: number;
  lb: number;
}

interface Section {
  /** wide and thin axes (unit), half-widths toward −/+ e_lat, half-thickness */
  lat: V3;
  perp: V3;
  am: number;
  ap: number;
  c: number;
}

export interface StepStats {
  iters: number;
  /** final gradient norm, energy */
  grad: number;
  energy: number;
  /** nodes touching the paper; the tip's pore wall active */
  touching: number;
  wall: boolean;
}

const KC = 40; // contact penalty (energy per mm²)
/** Contact is a C² penalty on the gap C (> 0: deeper than allowed): quadratic beyond 0, eased in by a cubic
 *  over the last NEAR mm before it. A plain max(0, C)² has no curvature until a node arrives, so a Newton
 *  step plunges approaching nodes through the paper; any curvature added by hand without the matching
 *  gradient makes the iteration crawl. */
const NEAR = 0.05;
/** smoothing of sin β in the contact gap near upright */
const GAP_EPS = 0.02;
/** The meniscus' pull on a node at gap C (< 0: above the paper), −A·ψ(−C/range) with ψ a quintic step from
 *  1 (touching) to 0 (out of reach); d2 keeps only its convex part, for a positive Hessian. Only a node with
 *  a bridge feels it (Tuft.bridge), measured from where the contact eases in (C = −NEAR), so a bridge forms
 *  where it pulls with no force. */
function capillary(C: number, A: number, range: number): { E: number; d1: number; d2: number } {
  if (C >= 0) return { E: -A, d1: 0, d2: 0 };
  const u = -C / range;
  if (u >= 1) return { E: 0, d1: 0, d2: 0 };
  const u2 = u * u;
  const psi = 1 - u2 * u * (10 - 15 * u + 6 * u2);
  const dpsi = -30 * u2 * (1 - u) * (1 - u); // dψ/du
  const d2psi = -60 * u * (1 - u) * (1 - 2 * u);
  return { E: -A * psi, d1: (A * dpsi) / range, d2: Math.max(0, (-A * d2psi) / (range * range)) };
}
function penalty(C: number): { E: number; d1: number; d2: number } {
  const a = NEAR;
  if (C <= -a) return { E: 0, d1: 0, d2: 0 };
  if (C < 0) {
    const u = C + a;
    return { E: (KC * u * u * u) / (6 * a), d1: (KC * u * u) / (2 * a), d2: (KC * u) / a };
  }
  return { E: KC * ((a * a) / 6 + (a * C) / 2 + (C * C) / 2), d1: KC * (a / 2 + C), d2: KC };
}

export class Tuft {
  readonly spec: BrushSpec;
  readonly n: number;
  /** segment lengths; arc-length fraction at each node (0 … 1); tuft radius at each node */
  readonly len: Float64Array;
  readonly s: Float64Array;
  readonly r: Float64Array;
  /** joint rotation vectors (3 per joint, in the parent's frame); last step's; plastic rest bends (2 per joint) */
  w: Float64Array;
  private wPrev: Float64Array;
  private rho: Float64Array;
  /** flattening per node (1: round; half-width rφ, half-thickness r/φ), last step's; the pressed patch's
   *  shift to one side (fraction of the half-width) and where on the sheet it sits */
  phi: Float64Array;
  private phiPrev: Float64Array;
  skew: Float64Array;
  private patch: [number, number][] = [];
  /** segment frames (columns e1, e2, t) and nodes (0 = root … n = tip) */
  frames: M3[] = [];
  nodes: V3[] = [];
  private prevNodes: V3[] = [];
  /** per node: normal force last step, its in-plane hair direction (unit), how deep its section is below the paper */
  force: Float64Array;
  /** per node: a bridge of water holds it to the paper (formed when it touched; broken when drawn
   *  `adhesionRange` beyond touching) */
  private bridge: Uint8Array;
  private along: [number, number][] = [];
  depth: Float64Array;
  sections: Section[] = [];
  /** 0 dry … 1 soaked: one wetness for the mechanics (the water itself is the brush source's, on the GPU:
   *  deposit.ts) */
  wet = 1;
  pose: HandlePose;
  private hf: M3;
  stats: StepStats = { iters: 0, grad: 0, energy: 0, touching: 0, wall: false };
  /** log the Newton iterations */
  debug = false;
  // per-step constants
  private dt = 1e-3;
  private eps = 1e-3;
  private wall: { p: V3; d: V3 } | null = null;

  constructor(spec: BrushSpec, pose: HandlePose) {
    this.spec = spec;
    const n = (this.n = spec.segments);
    this.len = new Float64Array(n);
    const q = spec.taper;
    const l0 = (spec.length * (1 - q)) / (1 - Math.pow(q, n));
    for (let k = 0; k < n; k++) this.len[k] = l0 * Math.pow(q, k);
    this.s = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) this.s[k + 1] = this.s[k] + this.len[k] / spec.length;
    this.r = new Float64Array(n + 1);
    for (let k = 0; k <= n; k++) this.r[k] = Math.max(spec.tipRadius, spec.radius * spec.profile(this.s[k]));
    this.w = new Float64Array(3 * n);
    this.wPrev = new Float64Array(3 * n);
    this.rho = new Float64Array(2 * n);
    this.phi = new Float64Array(n + 1);
    this.phiPrev = new Float64Array(n + 1);
    this.skew = new Float64Array(n + 1);
    this.force = new Float64Array(n + 1);
    this.bridge = new Uint8Array(n + 1);
    this.depth = new Float64Array(n + 1);
    this.pose = pose;
    this.hf = handleFrame(pose);
    this.reset(pose);
  }

  /** degrees of freedom: 3 per joint, then a flattening for each node between the root and the tip */
  get dofs() {
    return 4 * this.n - 1;
  }

  /** Straight from the ferrule, sections round, nothing touching; the plastic memory cleared (理笔). */
  reset(pose: HandlePose) {
    this.pose = { ...pose };
    this.hf = handleFrame(pose);
    this.w.fill(0);
    // a hair of curvature so a straight press has a side to bend to (Chu & Tai do the same)
    for (let k = 1; k < this.n; k++) this.w[3 * k] = 1e-3;
    this.wPrev.set(this.w);
    this.rho.fill(0);
    this.phi.fill(1);
    this.phiPrev.fill(1);
    this.skew.fill(0);
    this.fk(this.w, this.frames, this.nodes);
    this.prevNodes = this.nodes.map((p) => [...p] as V3);
    this.patch = this.nodes.map((p) => [p[0], p[1]]);
    this.force.fill(0);
    this.bridge.fill(0);
    this.depth.fill(0);
    this.along = this.nodes.map(() => [1, 0]);
    this.updateSections();
  }

  /** 理笔 / 掭笔: the plastic bend forgotten, the tip gathered (shape memory only; the water is B3's). */
  reshape() {
    this.rho.fill(0);
  }

  /** forward kinematics: frames and nodes from joint rotations */
  private fk(w: Float64Array, frames: M3[], nodes: V3[]) {
    let F = this.hf;
    let p: V3 = [this.pose.x, this.pose.y, this.pose.z];
    nodes[0] = p;
    for (let k = 0; k < this.n; k++) {
      F = mul(F, expSO3([w[3 * k], w[3 * k + 1], w[3 * k + 2]]));
      frames[k] = F;
      p = madd(p, col(F, 2), this.len[k]);
      nodes[k + 1] = p;
    }
  }

  /** axes at node k (between segments k−1 and k): the hair's direction (their bisector), and the section's
   *  wide axis. A round tuft has no wide axis of its own: pressed, it flattens against the paper, so the wide
   *  axis is the horizontal one across the hair (the material e1 only where the hair stands nearly upright). */
  private axesAt(frames: M3[], k: number): { t: V3; lat: V3; perp: V3 } {
    const a = frames[Math.max(0, k - 1)], b = frames[Math.min(this.n - 1, k)];
    const t = normalize(add(col(a, 2), col(b, 2)));
    let m = add(col(a, 0), col(b, 0));
    m = normalize(madd(m, t, -dot(m, t)));
    const h = Math.hypot(t[0], t[1]);
    const u = Math.min(1, Math.max(0, (h - 0.02) / 0.13));
    const wgt = u * u * (3 - 2 * u);
    const lh: V3 = h > 1e-12 ? [-t[1] / h, t[0] / h, 0] : m;
    const lat = normalize(add(scale(lh, wgt), scale(m, (1 - wgt) * (dot(m, lh) < 0 ? -1 : 1))));
    return { t, lat, perp: cross(t, lat) };
  }

  /** joint k's bending stiffness: EI at its node over the length of tuft it stands for */
  private bendStiff(k: number) {
    const sp = this.spec;
    const prof = Math.max(sp.tipStiff, sp.profile(this.s[k]) / sp.profile(0));
    const span = k === 0 ? this.len[0] : 0.5 * (this.len[k - 1] + this.len[k]);
    const kb = (sp.stiffness * Math.pow(prof, sp.fall) * (sp.length / this.n)) / span;
    return k === 0 ? kb * sp.rootStiff : kb;
  }

  /** node i's flattening stiffness: the water's hold grows with the section's girth and the length it spans */
  private spreadK(i: number) {
    const sp = this.spec;
    const span = 0.5 * (this.len[i - 1] + this.len[i]);
    return (sp.spreadStiff * sp.stiffness * this.r[i] * span) / (sp.length / this.n);
  }

  /** node i's capillary pull: the meniscus grows with the section's girth and the length it spans (none
   *  without a bridge) */
  private adhesionA(i: number) {
    if (!this.bridge[i]) return 0;
    const sp = this.spec;
    const span = i === this.n ? this.len[i - 1] / 2 : 0.5 * (this.len[i - 1] + this.len[i]);
    return (sp.adhesion * sp.stiffness * this.wet * this.r[i] * span) / (sp.length / this.n);
  }

  /** the contact gap of node i (> 0: deeper than allowed): the section's lowest point, shrunk by `sink`,
   *  below the paper. The section lies flat (its wide axis horizontal), so its lowest point is c·sin β below
   *  the spine, β the hair's angle from upright; sin β is smoothed near upright, where it has no derivative. */
  private gap(i: number, frames: M3[], nodes: V3[], phi: Float64Array) {
    const c = i === this.n ? this.spec.tipRadius : this.r[i] / phi[i];
    const t = this.axesAt(frames, i).t;
    const e = GAP_EPS, q = Math.sqrt(Math.max(0, 1 - t[2] * t[2]) + e * e), nrm = Math.sqrt(1 + e * e) - e;
    const sb = (q - e) / nrm;
    const k = 1 - this.spec.sink;
    return {
      C: k * c * sb - nodes[i][2],
      t,
      /** the full section's lowest point below the spine */
      S: c * sb,
      /** ∂C/∂t_z, ∂C/∂φ and ∂²C/∂φ² */
      dz: (-k * c * t[2]) / (q * nrm),
      dphi: i === this.n ? 0 : (-k * sb * this.r[i]) / (phi[i] * phi[i]),
      dphi2: i === this.n ? 0 : (2 * k * sb * this.r[i]) / (phi[i] * phi[i] * phi[i]),
    };
  }

  /** Set the step's constants: the handle, the time step, the pore wall in front of the tip (if the tip
   *  touched last step and the handle is pushing the brush the way the tip points). */
  private prepare(pose: HandlePose, dt: number) {
    const sp = this.spec, n = this.n;
    const vx = (pose.x - this.pose.x) / dt, vy = (pose.y - this.pose.y) / dt;
    this.dt = dt;
    this.pose = { ...pose };
    this.hf = handleFrame(pose);
    this.eps = 1.0 * dt; // friction smoothing: sliding below 1 mm/s counts as sticking
    this.wall = null;
    if (this.force[n] > 0) {
      const tTip = col(this.frames[n - 1], 2);
      const hor = Math.hypot(tTip[0], tTip[1]);
      const beta = Math.atan2(hor, -tTip[2]); // angle from the downward normal
      // (a tip that slides out because the tuft is bending over is not pushed into the pores)
      if (hor > 1e-6 && vx * tTip[0] + vy * tTip[1] > 0) {
        const d: V3 = [tTip[0] / hor, tTip[1] / hor, 0];
        const lead = (sp.poreSpeed + sp.poreSpeedTilt * Math.max(0, beta - sp.poreTilt)) * dt;
        this.wall = { p: madd(this.prevNodes[n], d, lead), d };
      }
    }
  }

  // per-step constants of the incremental potential: the water's internal friction on bending and on
  // flattening
  private eta = (k: number) => (this.bendStiff(k) * this.spec.relax * (0.3 + 0.7 * this.wet)) / this.dt;
  private etaPhi = (i: number) => (this.spreadK(i) * this.spec.spreadRelax) / this.dt;

  /** the flattening's own energy and its first two derivatives (the bounds, 1 and `spreadMax`, are stiff) */
  private spreadE(i: number, f: number): { E: number; d1: number; d2: number } {
    const k = this.spreadK(i), e = this.etaPhi(i), over = f - this.spec.spreadMax;
    const dp = f - this.phiPrev[i];
    let E = 0.5 * k * (f - 1) * (f - 1) + 0.5 * e * dp * dp, d1 = k * (f - 1) + e * dp, d2 = k + e;
    if (over > 0) {
      E += 50 * k * over * over;
      d1 += 100 * k * over;
      d2 += 100 * k;
    }
    // (and never rounder than round)
    if (f < 1) {
      E += 50 * k * (1 - f) * (1 - f);
      d1 -= 100 * k * (1 - f);
      d2 += 100 * k;
    }
    return { E, d1, d2 };
  }

  /** the incremental potential at joint rotations w and flattenings phi (fills frames and nodes) */
  private energy(w: Float64Array, phi: Float64Array, frames: M3[], nodes: V3[]): number {
    const sp = this.spec, n = this.n;
    this.fk(w, frames, nodes);
    let E = 0;
    for (let k = 0; k < n; k++) {
      const b0 = w[3 * k] - this.rho[2 * k], b1 = w[3 * k + 1] - this.rho[2 * k + 1], tw = w[3 * k + 2];
      const q = Math.hypot(b0, b1), kb = this.bendStiff(k);
      E += kb * (0.5 * q * q + (sp.cubic / 3) * q * q * q) + 0.5 * kb * sp.twist * (k === 0 ? 20 : 1) * tw * tw;
      const e = this.eta(k);
      for (let j = 0; j < 3; j++) E += 0.5 * e * (w[3 * k + j] - this.wPrev[3 * k + j]) ** 2;
    }
    for (let i = 1; i < n; i++) E += this.spreadE(i, phi[i]).E;
    for (let i = 1; i <= n; i++) {
      const C = this.gap(i, frames, nodes, phi).C;
      E += penalty(C).E + capillary(C + NEAR, this.adhesionA(i), sp.adhesionRange).E;
      if (this.force[i] > 0) E += this.frictionE(i, nodes[i]).E;
    }
    if (this.wall) E += penalty(dot(sub(nodes[n], this.wall.p), this.wall.d)).E;
    return E;
  }

  /** its gradient and (Gauss–Newton) Hessian in the joints' world-frame rotation increments and the
   *  flattenings, at the w, phi that `frames` and `nodes` were made from */
  private gradHess(w: Float64Array, phi: Float64Array, frames: M3[], nodes: V3[], g: Float64Array, H: Float64Array) {
    const sp = this.spec, n = this.n, N = this.dofs;
    g.fill(0);
    H.fill(0);
    // joint terms (bending, twist, internal friction) through M_k = J_l⁻¹(w_k) · F_{k−1}ᵀ
    for (let k = 0; k < n; k++) {
      const wk: V3 = [w[3 * k], w[3 * k + 1], w[3 * k + 2]];
      const Fp = k === 0 ? this.hf : frames[k - 1];
      const M = mul(jlInv(wk), transpose(Fp));
      const kb = this.bendStiff(k), kt = kb * sp.twist * (k === 0 ? 20 : 1), e = this.eta(k);
      const b0 = wk[0] - this.rho[2 * k], b1 = wk[1] - this.rho[2 * k + 1], q = Math.hypot(b0, b1);
      const f = kb * (1 + sp.cubic * q);
      const gw: V3 = [f * b0 + e * (wk[0] - this.wPrev[3 * k]), f * b1 + e * (wk[1] - this.wPrev[3 * k + 1]), kt * wk[2] + e * (wk[2] - this.wPrev[3 * k + 2])];
      const c3 = q > 1e-12 ? (kb * sp.cubic) / q : 0;
      const Hw: M3 = [f + c3 * b0 * b0 + e, c3 * b0 * b1, 0, c3 * b0 * b1, f + c3 * b1 * b1 + e, 0, 0, 0, kt + e];
      const gd = mulTv(M, gw);
      for (let j = 0; j < 3; j++) g[3 * k + j] += gd[j];
      const HM = mul(transpose(M), mul(Hw, M));
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) H[(3 * k + a) * N + 3 * k + b] += HM[a * 3 + b];
    }
    // flattening
    for (let i = 1; i < n; i++) {
      const j = 3 * n + i - 1, se = this.spreadE(i, phi[i]);
      g[j] += se.d1;
      H[j * N + j] += se.d2;
    }
    // contact and the meniscus: functions of C = h(tilt, flattening) − z, as rank-one updates (plus C's own
    // curvature in φ where the net push is up)
    const G = new Float64Array(N);
    for (let i = 1; i <= n; i++) {
      const gp = this.gap(i, frames, nodes, phi);
      const pe = penalty(gp.C), ca = capillary(gp.C + NEAR, this.adhesionA(i), sp.adhesionRange);
      const d1 = pe.d1 + ca.d1, d2 = pe.d2 + ca.d2;
      if (d1 === 0 && d2 === 0) continue;
      this.gapGrad(i, nodes, gp, G);
      rankOne(g, H, G, d1, d2, N);
      if (i < n) H[(3 * n + i - 1) * (N + 1)] += Math.max(0, d1) * gp.dphi2;
    }
    // friction at the nodes that touched last step (its 2×2 Hessian on the sheet, factored LDLᵀ, as two
    // rank-one updates through the node's Jacobians), and the pore wall
    const Jx = new Float64Array(N), Jy = new Float64Array(N);
    for (let i = 1; i <= n; i++) {
      if (!(this.force[i] > 0)) continue;
      const fr = this.frictionE(i, nodes[i]);
      // ∂p_i/∂δ_k = −[r_ik]×: its x row is (0, r_z, −r_y), its y row (−r_z, 0, r_x)
      Jx.fill(0);
      Jy.fill(0);
      for (let k = 0; k < i; k++) {
        const rx = nodes[i][0] - nodes[k][0], ry = nodes[i][1] - nodes[k][1], rz = nodes[i][2] - nodes[k][2];
        Jx[3 * k + 1] = rz;
        Jx[3 * k + 2] = -ry;
        Jy[3 * k] = -rz;
        Jy[3 * k + 2] = rx;
      }
      const [hxx, hxy, , , hyy] = fr.H;
      for (let k = 0; k < 3 * i; k++) g[k] += Jx[k] * fr.gx + Jy[k] * fr.gy;
      if (hxx > 1e-300) {
        const l = hxy / hxx, d2 = Math.max(0, hyy - hxy * l);
        for (let k = 0; k < 3 * i; k++) Jx[k] += l * Jy[k];
        rankOne(g, H, Jx, 0, hxx, N);
        rankOne(g, H, Jy, 0, d2, N);
      } else rankOne(g, H, Jy, 0, Math.max(0, hyy), N);
    }
    if (this.wall) {
      const pe = penalty(dot(sub(nodes[n], this.wall.p), this.wall.d));
      if (pe.d2 > 0) {
        G.fill(0);
        for (let k = 0; k < n; k++) {
          const rd = cross(sub(nodes[n], nodes[k]), this.wall.d);
          for (let j = 0; j < 3; j++) G[3 * k + j] = rd[j];
        }
        rankOne(g, H, G, pe.d1, pe.d2, N);
      }
    }
  }

  /** ∂C_i/∂(δ, φ) for node i's contact gap: its height (moved by the joints above it), its hair's tilt
   *  (turned by them, and by half of the joint below it, which turns one of its two segments: a rotation δ
   *  changes t_z by δ·(t × e_z)), and its own flattening */
  private gapGrad(i: number, nodes: V3[], gp: ReturnType<Tuft['gap']>, G: Float64Array) {
    const n = this.n;
    G.fill(0);
    const ez: V3 = [0, 0, 1];
    const dh = scale(cross(gp.t, ez), gp.dz);
    for (let k = 0; k < i; k++) {
      const rz = cross(sub(nodes[i], nodes[k]), ez);
      for (let j = 0; j < 3; j++) G[3 * k + j] = dh[j] - rz[j];
    }
    if (i < n) {
      for (let j = 0; j < 3; j++) G[3 * i + j] = 0.5 * dh[j];
      G[3 * n + i - 1] = gp.dphi;
    }
  }

  /** Debug: the gradient against central differences of the energy, per degree of freedom. */
  gradCheck(pose: HandlePose, dt: number, h = 1e-6) {
    this.prepare(pose, dt);
    const N = this.dofs;
    const frames: M3[] = [], nodes: V3[] = [];
    this.energy(this.w, this.phi, frames, nodes);
    const g = new Float64Array(N), H = new Float64Array(N * N);
    this.gradHess(this.w, this.phi, frames, nodes, g, H);
    const x = new Float64Array(N), wp = new Float64Array(3 * this.n), wm = new Float64Array(3 * this.n);
    const pp = new Float64Array(this.n + 1), pm = new Float64Array(this.n + 1);
    const out: { j: number; ana: number; num: number }[] = [];
    for (let j = 0; j < N; j++) {
      x.fill(0);
      x[j] = 1;
      this.fk(this.w, frames, nodes);
      this.apply(this.w, this.phi, x, h, frames, wp, pp);
      this.apply(this.w, this.phi, x, -h, frames, wm, pm);
      const f2: M3[] = [], n2: V3[] = [];
      const num = (this.energy(wp, pp, f2, n2) - this.energy(wm, pm, f2, n2)) / (2 * h);
      out.push({ j, ana: g[j], num });
    }
    return out;
  }

  /** Bring the tuft to equilibrium with the handle at `pose`, `dt` seconds after the last step. */
  step(pose: HandlePose, dt: number) {
    const n = this.n, N = this.dofs;
    this.prepare(pose, dt);
    const frames: M3[] = [], nodes: V3[] = [];
    const g = new Float64Array(N), H = new Float64Array(N * N), A = new Float64Array(N * N), x = new Float64Array(N);
    const wTry = new Float64Array(3 * n), pTry = new Float64Array(n + 1);
    let E = this.energy(this.w, this.phi, frames, nodes);
    let it = 0, gn = 0;
    let lambda = 0;
    for (; it < 30; it++) {
      this.gradHess(this.w, this.phi, frames, nodes, g, H);
      gn = 0;
      for (let j = 0; j < N; j++) gn = Math.max(gn, Math.abs(g[j]));
      if (gn < 1e-9) break;
      // damped Newton (Levenberg–Marquardt: λ grows when a step fails, shrinks when one succeeds)
      let tr = 0;
      for (let j = 0; j < N; j++) tr += H[j * N + j];
      const lam0 = (1e-10 * tr) / N;
      let ok = false;
      for (let tries = 0; tries < 12 && !ok; tries++) {
        A.set(H);
        for (let j = 0; j < N; j++) {
          A[j * N + j] += lam0 + lambda * A[j * N + j];
          x[j] = -g[j];
        }
        ok = cholSolve(A, x, N);
        if (!ok) lambda = Math.max(lambda * 10, 1e-6);
      }
      if (!ok) break;
      let gx = 0;
      for (let j = 0; j < N; j++) gx += g[j] * x[j];
      let alpha = 1, accepted = false;
      for (let ls = 0; ls < 6; ls++) {
        this.apply(this.w, this.phi, x, alpha, frames, wTry, pTry);
        const f2: M3[] = [], n2: V3[] = [];
        const E1 = this.energy(wTry, pTry, f2, n2);
        if (E1 <= E + 1e-4 * alpha * gx) {
          this.w.set(wTry);
          this.phi.set(pTry);
          E = E1;
          frames.splice(0, frames.length, ...f2);
          nodes.splice(0, nodes.length, ...n2);
          accepted = true;
          break;
        }
        alpha *= 0.5;
      }
      if (this.debug) console.log(`it ${it} E=${E.toExponential(8)} |g|=${gn.toExponential(2)} λ=${lambda.toExponential(1)} acc=${accepted} α=${alpha} g·x=${gx.toExponential(2)}`);
      if (!accepted) {
        // the quadratic model is wrong here: a shorter, more gradient-like step next time
        lambda = Math.max(lambda * 10, 1e-3);
        if (lambda > 1e6) break;
        continue;
      }
      lambda *= 0.3;
      if (lambda < 1e-8) lambda = 0;
      let dx = 0;
      for (let j = 0; j < N; j++) dx = Math.max(dx, Math.abs(alpha * x[j]));
      if (dx < 1e-10) break;
    }
    this.fk(this.w, this.frames, this.nodes);
    this.finish();
    this.stats = { iters: it, grad: gn, energy: E, touching: [...this.force].filter((f, i) => i > 0 && f > 0).length, wall: !!this.wall };
  }

  /** (w, φ) ⊕ α x: each joint's rotation composed with its subtree's rotation increment (taken in world
   *  frame); the flattenings added to */
  private apply(w: Float64Array, phi: Float64Array, x: Float64Array, alpha: number, frames: M3[], wOut: Float64Array, phiOut: Float64Array) {
    const n = this.n;
    for (let k = 0; k < n; k++) {
      const Fp = k === 0 ? this.hf : frames[k - 1];
      const dl = mulTv(Fp, [alpha * x[3 * k], alpha * x[3 * k + 1], alpha * x[3 * k + 2]]);
      const r = logSO3(mul(expSO3(dl), expSO3([w[3 * k], w[3 * k + 1], w[3 * k + 2]])));
      wOut[3 * k] = r[0];
      wOut[3 * k + 1] = r[1];
      wOut[3 * k + 2] = r[2];
    }
    phiOut[0] = phi[0];
    phiOut[n] = phi[n];
    for (let i = 1; i < n; i++) phiOut[i] = Math.max(0.5, phi[i] + alpha * x[3 * n + i - 1]);
  }

  /** anisotropic, smoothed Coulomb friction of node i against where it was last step (lagged normal force) */
  private frictionE(i: number, p: V3) {
    const eps = this.eps;
    const sp = this.spec;
    const R = this.force[i];
    const [ax, ay] = this.along[i];
    const dx = p[0] - this.prevNodes[i][0], dy = p[1] - this.prevNodes[i][1];
    const da = dx * ax + dy * ay, dc = -dx * ay + dy * ax;
    const ma = sp.muAlong, mc = sp.muAcross;
    const S = Math.sqrt(ma * ma * da * da + mc * mc * dc * dc + eps * eps);
    const ga = (ma * ma * da) / S, gc = (mc * mc * dc) / S;
    // gradient in x, y
    const gx = R * (ga * ax - gc * ay), gy = R * (ga * ay + gc * ax);
    // Hessian in (a, c), then rotated to (x, y)
    const haa = (R * (ma * ma - ga * ga)) / S, hcc = (R * (mc * mc - gc * gc)) / S, hac = (-R * ga * gc) / S;
    const c = ax, s = ay; // a = (c, s), c-axis = (−s, c)
    const hxx = haa * c * c - 2 * hac * c * s + hcc * s * s;
    const hyy = haa * s * s + 2 * hac * c * s + hcc * c * c;
    const hxy = haa * c * s + hac * (c * c - s * s) - hcc * c * s;
    const H: M3 = [hxx, hxy, 0, hxy, hyy, 0, 0, 0, 0];
    return { E: R * (S - eps), gx, gy, H };
  }

  /** after the solve: normal forces, sinking depths, the pressed patches' shift, sections, plastic memory */
  private finish() {
    const sp = this.spec, n = this.n, wet = this.wet;
    this.force[0] = 0;
    this.depth[0] = 0;
    for (let i = 1; i <= n; i++) {
      const gp = this.gap(i, this.frames, this.nodes, this.phi);
      const deep = gp.S - this.nodes[i][2]; // the full section's lowest point below the paper
      this.depth[i] = Math.max(0, deep);
      // the paper's push on it (which carries the meniscus' pull too)
      this.force[i] = penalty(gp.C).d1;
      this.bridge[i] = this.force[i] > 0 || (this.bridge[i] && gp.C > -NEAR - sp.adhesionRange) ? 1 : 0;
      // the hair's direction on the paper here (for anisotropic friction next step)
      const t = gp.t;
      const h = Math.hypot(t[0], t[1]);
      this.along[i] = h > 1e-6 ? [t[0] / h, t[1] / h] : this.along[i] ?? [1, 0];
    }
    // a pressed patch stays where it is on the paper (stick) while the spine moves across it, until it hangs
    // `skewMax` of the half-width to one side; then it is dragged along. Free, it recentres.
    for (let i = 1; i < n; i++) {
      const lat = this.axesAt(this.frames, i).lat;
      const a = this.r[i] * this.phi[i];
      const p = this.nodes[i];
      let sk: number;
      if (this.force[i] > 0) {
        const off = (this.patch[i][0] - p[0]) * lat[0] + (this.patch[i][1] - p[1]) * lat[1];
        sk = Math.max(-sp.skewMax, Math.min(sp.skewMax, off / a));
      } else sk = this.skew[i] * Math.exp(-this.dt / Math.max(1e-4, sp.spreadRelax));
      this.skew[i] = sk;
      this.patch[i] = [p[0] + lat[0] * sk * a, p[1] + lat[1] * sk * a];
    }
    this.updateSections();
    // plastic memory: the rest bend creeps toward the shape, up to α (Chu & Tai: ρ = clamp(θ′, −α, α))
    const alpha = sp.plastic * wet, creep = 1 - Math.exp(-this.dt / Math.max(1e-4, sp.plasticTime));
    for (let k = 0; k < n; k++) {
      const b0 = this.w[3 * k], b1 = this.w[3 * k + 1], q = Math.hypot(b0, b1);
      const f = q > alpha ? alpha / q : 1;
      this.rho[2 * k] += (b0 * f - this.rho[2 * k]) * creep;
      this.rho[2 * k + 1] += (b1 * f - this.rho[2 * k + 1]) * creep;
    }
    this.wPrev.set(this.w);
    this.phiPrev.set(this.phi);
    this.prevNodes = this.nodes.map((p) => [...p] as V3);
  }

  private updateSections() {
    const sp = this.spec, n = this.n;
    this.sections = [];
    for (let i = 0; i <= n; i++) {
      const ax = this.axesAt(this.frames, i);
      if (i === n) {
        this.sections.push({ lat: ax.lat, perp: ax.perp, am: sp.tipRadius, ap: sp.tipRadius, c: sp.tipRadius });
        continue;
      }
      const a = this.r[i] * this.phi[i], sk = this.skew[i];
      this.sections.push({ lat: ax.lat, perp: ax.perp, am: a * (1 - sk), ap: a * (1 + sk), c: this.r[i] / this.phi[i] });
    }
  }

  /** The footprint: the tuft cut by the paper at `perSeg` sections per segment, root to tip. Consecutive
   *  chords bound the quads of the footprint (MoXi's stretched tuft, in space rather than time). With `all`,
   *  every section and the tip, n·perSeg + 1 of them: one clear of the paper as a chord of no width at its
   *  lowest point, its depth negative (the height of that point), so the patch can taper to where the tuft
   *  comes down onto the paper. */
  footprint(perSeg = 4, all = false): Chord[] {
    const out: Chord[] = [];
    const n = this.n;
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < perSeg; j++) {
        const u = j / perSeg;
        const p = lerp3(this.nodes[k], this.nodes[k + 1], u);
        const s0 = this.sections[k], s1 = this.sections[k + 1];
        const t = col(this.frames[k], 2);
        let lat = lerp3(s0.lat, s1.lat, u);
        lat = normalize(madd(lat, t, -dot(lat, t)));
        const perp = cross(t, lat);
        const am = s0.am + (s1.am - s0.am) * u, ap = s0.ap + (s1.ap - s0.ap) * u, c = s0.c + (s1.c - s0.c) * u;
        // the part of the outline below the paper, solved: on each half (v = cos θ ≥ 0 with half-width ap, < 0
        // with am) the height is z = p_z + A cos θ + B sin θ, so it meets the paper where R cos(θ − φ) = −p_z.
        // The outline is convex: it is below the paper on one arc, and the chord between the two crossings is
        // where this cut of the tuft lies on the paper.
        const B = perp[2] * c;
        const th: number[] = [];
        let minZ = Infinity, low = 0;
        for (const h of [1, -1]) {
          const A = lat[2] * (h > 0 ? ap : am);
          const R = Math.hypot(A, B), ph = Math.atan2(B, A);
          const inHalf = (x: number) => h * Math.cos(x) >= -1e-12;
          // lowest on this half: opposite the phase, or else on the seam
          const [z, x] = inHalf(ph + Math.PI) ? [p[2] - R, ph + Math.PI] : [p[2] - Math.abs(B), B > 0 ? -Math.PI / 2 : Math.PI / 2];
          if (z < minZ) [minZ, low] = [z, x];
          if (R > 1e-12 && Math.abs(p[2]) <= R) {
            const d = Math.acos(-p[2] / R);
            for (const x of [ph + d, ph - d]) {
              if (!inHalf(x)) continue;
              // (a crossing on the seam between the halves is found from both)
              if (!th.some((y) => Math.abs(Math.cos(y) - Math.cos(x)) + Math.abs(Math.sin(y) - Math.sin(x)) < 1e-9)) th.push(x);
            }
          }
        }
        if (minZ > 0 && !all) continue;
        const at = (x: number): [number, number, number, number] => {
          const v = Math.cos(x), aw = v >= 0 ? ap : am, w = Math.sin(x);
          return [p[0] + lat[0] * aw * v + perp[0] * c * w, p[1] + lat[1] * aw * v + perp[1] * c * w, v, aw * v];
        };
        // clear of the paper, or just touching it: a point; wholly under it: the full width
        if (minZ > 0 || th.length === 1) th.splice(0, th.length, low, low);
        else if (th.length === 0) th.push(Math.PI, 0);
        let [ea, eb] = [at(th[0]), at(th[1])];
        if (ea[2] > eb[2]) [ea, eb] = [eb, ea];
        out.push({
          a: [ea[0], ea[1]], b: [eb[0], eb[1]], c: [(ea[0] + eb[0]) / 2, (ea[1] + eb[1]) / 2], depth: -minZ,
          s: this.s[k] + (this.s[k + 1] - this.s[k]) * u, va: ea[2], vb: eb[2], la: ea[3], lb: eb[3],
        });
      }
    }
    // the tip itself
    const tip = this.nodes[n];
    if (all || tip[2] <= this.spec.tipRadius) {
      out.push({ a: [tip[0], tip[1]], b: [tip[0], tip[1]], c: [tip[0], tip[1]], depth: this.spec.tipRadius - tip[2], s: 1, va: 0, vb: 0, la: 0, lb: 0 });
    }
    return out;
  }

  /** Water the tuft holds when soaked, µL per node: each node the hair halfway to its neighbours (a frustum
   *  per segment) times `hold`. (The same halves give a node's share of the tuft's length: nodeSpan.) */
  waterCapacity(): Float64Array {
    const n = this.n, cap = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) {
      const r0 = this.r[k], r1 = this.r[k + 1];
      const v = ((Math.PI * this.len[k]) / 3) * (r0 * r0 + r0 * r1 + r1 * r1) * this.spec.hold;
      cap[k] += v / 2;
      cap[k + 1] += v / 2;
    }
    return cap;
  }

  /** node k's share of the tuft's length, as arc-length fractions (0 root → 1 tip): halfway to its neighbours */
  nodeSpan(k: number): [number, number] {
    return [k > 0 ? (this.s[k - 1] + this.s[k]) / 2 : 0, k < this.n ? (this.s[k] + this.s[k + 1]) / 2 : 1];
  }

  /** the handle's axis (unit, from the ferrule up toward the hand) */
  handleAxis(): V3 {
    return scale(col(this.hf, 2), -1);
  }

  /** total bend, rad, and the largest per-joint bend */
  bend(): { total: number; max: number } {
    let total = 0, max = 0;
    for (let k = 0; k < this.n; k++) {
      const q = Math.hypot(this.w[3 * k], this.w[3 * k + 1]);
      total += q;
      max = Math.max(max, q);
    }
    return { total, max };
  }

  /** the solver's own consistency: lengths of segments as built (for tests) */
  segmentLengths(): number[] {
    return this.nodes.slice(1).map((p, k) => norm(sub(p, this.nodes[k])));
  }

  /** a point's frame-free sanity: the root sits at the handle */
  rootOffset(): number {
    return norm(sub(this.nodes[0], [this.pose.x, this.pose.y, this.pose.z]));
  }

  /** the section frames as rotation matrices for rendering */
  sectionFrame(i: number): M3 {
    const s = this.sections[i];
    return fromCols(s.lat, s.perp, cross(s.lat, s.perp));
  }

  /** world point of a section's outline at angle θ (for drawing) */
  sectionPoint(i: number, th: number): V3 {
    const s = this.sections[i];
    const v = Math.cos(th);
    return add(this.nodes[i], add(scale(s.lat, (v >= 0 ? s.ap : s.am) * v), scale(s.perp, s.c * Math.sin(th))));
  }

  /** handle frame applied to a vector (for drawing the handle) */
  handleVec(v: V3): V3 {
    return mulv(this.hf, v);
  }
}

/** g += f·G, H += h·G Gᵀ */
function rankOne(g: Float64Array, H: Float64Array, G: Float64Array, f: number, h: number, n: number) {
  for (let a = 0; a < n; a++) {
    const Ga = G[a];
    if (Ga === 0) continue;
    g[a] += f * Ga;
    const row = a * n;
    for (let b = 0; b < n; b++) H[row + b] += h * Ga * G[b];
  }
}
