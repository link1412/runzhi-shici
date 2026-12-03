// A drop striking the sheet, host side: the parts of the splash that leave it.
//
// The splash itself (sheet, rim, fingers) is drawn and fed to the sim by media/ink_sim.wgsl
// (`impactH`); everything random in it comes from the same integer hash of the drop's seed, mirrored
// here exactly, so the host can add what the splash throws off:
//   satellites — the beads the long fingers pinch off, which slide on and stay as dots beyond the
//                stain (added to the sim as small laid-on drops where and when they come to rest);
//   spray      — the prompt splash: fine droplets the sheet's edge throws off in the first fraction
//                of a millisecond, fast and low, out of the shot (drawn, never landed).

import type { V3 } from '../render/lens';

/** PCG hash (as in ink_sim.wgsl `pcg`): u32 → u32 */
export function pcg(v: number) {
  const st = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((st >>> ((st >>> 28) + 4)) ^ st) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}

/** uniform [0, 1) from a drop's key and an index (ink_sim.wgsl `rndU`) */
export function rndU(key: number, j: number) {
  return (pcg((Math.imul(key >>> 0, 2654435769) + pcg(j)) >>> 0) >>> 8) / 16777216;
}

const NF = 16;
const RIM_X = 0.9404;
const BULB_V = 3.1213;
const RIM_A = 2.2376;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Impact {
  pos: [number, number];
  /** furthest spread, mm */
  radius: number;
  /** falling drop: radius (mm), speed (mm/ms) */
  R: number;
  vel: number;
  /** integer seed (the drop's `seed` in the sim) */
  seed: number;
}

export function lamellaR(d: Impact, tau: number) {
  if (tau <= 0) return 0;
  return d.radius * Math.tanh(Math.sqrt(3 * d.R * d.vel * tau) / d.radius);
}

function rimR(d: Impact, th: number, tau: number) {
  let s = 0;
  for (let m = 2; m <= 5; m++) s += (Math.cos(m * th + 2 * Math.PI * rndU(d.seed, 100 + m)) * (0.3 + 0.7 * rndU(d.seed, 110 + m))) / m;
  return lamellaR(d, tau) * (1 + 0.05 * smoothstep(0.2, 1.5, tau) * s);
}

/** how strongly the rim fingers (ink_sim.wgsl `fingering`): the splashing parameter We·Oh^−0.4 */
export function fingering(d: { R: number; vel: number }) {
  const D = 2e-3 * d.R;
  const we = (1000 * d.vel * d.vel * D) / 0.072;
  const oh = 1e-3 / Math.sqrt(1000 * 0.072 * D);
  const t = Math.min(1, Math.max(0, (we * oh ** -0.4 - 900) / 1500));
  return t * t * (3 - 2 * t);
}

function fingerOf(d: Impact, j: number) {
  const a = rndU(d.seed, 8 * j + 1);
  const fk = fingering(d);
  return {
    th: ((j + 0.85 * (rndU(d.seed, 8 * j) - 0.5)) * 2 * Math.PI) / NF,
    len: fk * d.radius * (0.05 + 0.24 * a * Math.sqrt(a)),
    w: fk * (0.5 + 0.4 * rndU(d.seed, 8 * j + 2)),
    pinch: a > 0.72 && fk > 0.6 ? 1.6 + 2.4 * rndU(d.seed, 8 * j + 3) : Infinity,
    slide: d.radius * (0.05 + 0.1 * rndU(d.seed, 8 * j + 4)),
  };
}

const bRef = (d: Impact) => Math.sqrt((0.55 * (4 / 3) * d.R ** 3) / (2 * d.radius * RIM_A));

/** the drop's body (ink_sim.wgsl `bodyCap`): a spherical cap of height hc and base radius a, mm */
export function bodyCap(R: number, vel: number, tau: number): [number, number] {
  const x = (vel * Math.max(tau, 0)) / R;
  if (x <= 0.6) {
    const hc = (2 - x) * R;
    return [hc, Math.sqrt(hc * (2 * R - hc))];
  }
  return [R * 1.4 * Math.exp(-(x - 0.6) / 1.4), R * (0.9165 + 0.5 * (1 - Math.exp(-(x - 0.6) / 1.5)))];
}

export interface Satellite {
  pos: [number, number];
  /** contact radius (mm), volume (mm³) */
  a: number;
  vol: number;
  /** when it comes to rest, ms after contact */
  tau: number;
}

/** the beads pinched off the fingers, where they come to rest */
export function satellites(d: Impact): Satellite[] {
  const out: Satellite[] = [];
  for (let j = 0; j < NF; j++) {
    const f = fingerOf(d, j);
    if (!Number.isFinite(f.pinch)) continue;
    const tau = f.pinch + 1.5;
    const bt = f.w * bRef(d) * 1.05;
    const c = rimR(d, f.th, tau) + f.len - RIM_X * bt + f.slide * (1 - Math.exp(-1.5 / 0.6));
    out.push({ pos: [d.pos[0] + c * Math.cos(f.th), d.pos[1] + c * Math.sin(f.th)], a: RIM_X * bt, vol: BULB_V * bt ** 3, tau });
  }
  return out;
}

export interface SprayDrop {
  /** ms after contact it leaves the sheet's edge */
  t0: number;
  p0: V3;
  /** mm/ms */
  v: V3;
  /** mm */
  rad: number;
}

/** The prompt splash (rough sheets: no corona). The edge of the sheet, r = √(3Rvt), moves at
 *  √(3Rv/4t) — 16 m/s at 8 µs — and throws fine droplets from it at about that speed, a few degrees
 *  to the sheet; the earliest are the fastest and smallest. */
export function splashSpray(d: Impact, n = 48): SprayDrop[] {
  const out: SprayDrop[] = [];
  for (let k = 0; k < n; k++) {
    const u = (m: number) => rndU(d.seed, 1000 + 8 * k + m);
    const t0 = 0.008 + 0.22 * u(0) * u(0);
    const re = lamellaR(d, t0);
    const vt = Math.sqrt((3 * d.R * d.vel) / (4 * t0));
    const s = vt * (0.7 + 0.5 * u(1));
    const phi = 2 * Math.PI * u(2);
    const el = ((4 + 22 * u(3)) * Math.PI) / 180;
    const rad = (0.008 + 0.035 * u(4) * u(4)) * Math.sqrt(t0 / 0.23 + 0.3);
    out.push({
      t0,
      p0: [d.pos[0] + re * Math.cos(phi), d.pos[1] + re * Math.sin(phi), rad],
      v: [s * Math.cos(el) * Math.cos(phi), s * Math.cos(el) * Math.sin(phi), s * Math.sin(el)],
      rad,
    });
  }
  return out;
}

/** spray droplets in the air at `tau` ms after contact: centre + radius */
export function sprayAt(spray: SprayDrop[], tau: number): [number, number, number, number][] {
  const g = 9.81e-3; // mm/ms²
  const out: [number, number, number, number][] = [];
  for (const s of spray) {
    const dt = tau - s.t0;
    if (dt <= 0) continue;
    const z = s.p0[2] + s.v[2] * dt - 0.5 * g * dt * dt;
    if (z <= s.rad) continue;
    out.push([s.p0[0] + s.v[0] * dt, s.p0[1] + s.v[1] * dt, z, s.rad]);
  }
  return out;
}
