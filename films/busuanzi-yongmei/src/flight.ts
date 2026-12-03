/** APW-inspired falling ellipse, SI public API. See MODEL.md for scope and conventions. */
export type V3 = [number, number, number];
export interface PetalParams {
  name: 'flutter' | 'tumble' | 'mixed';
  length: number; thickness: number; density: number;
  airDensity: number; airNu: number; gravity: number;
  A: number; B: number; CT: number; CR: number; mu1: number; mu2: number;
  /** Fixed fit is the recalled APW closure. Continuation is our unvalidated sensitivity study. */
  torqueLaw: 'fixed-fit' | 'viscous-continuation';
  referenceRe: number;
  azimuth: number; initialTilt: number; initialOmega: number;
  precessionRate: number; precessionPeriod: number; wobble: number;
}
export interface Pose { t: number; p: V3; v: V3; n: V3; a: V3; omega: number }
export interface Track {
  t0: number; t1: number; dt: number;
  at(t: number): Pose;
  /** Rows of 14 doubles: t, px,py,pz, vx,vy,vz, nx,ny,nz, ax,ay,az, omega. SI. */
  samples: Float64Array;
}
export const STRIDE = 14;
const PI = 3.141592653589793, TWO_PI = 6.283185307179586;
const bits = new DataView(new ArrayBuffer(8));
/** Arithmetic-only sqrt: fixed iterations, no implementation-dependent libm calls. */
export function root(x: number): number {
  if (x === 0) return 0;
  if (!(x > 0) || !Number.isFinite(x)) return NaN;
  bits.setFloat64(0, x, false);
  const hi = bits.getUint32(0, false);
  bits.setUint32(0, (hi >>> 1) + 0x1ff80000, false);
  bits.setUint32(4, 0, false);
  let y = bits.getFloat64(0, false);
  for (let i = 0; i < 7; i++) y = 0.5 * (y + x / y);
  return y;
}
/** fdlibm-style sine polynomial, bounded reduction; all operations are binary64. */
function sine(x: number): number {
  x -= TWO_PI * Math.floor((x + PI) / TWO_PI);
  if (x > PI / 2) x = PI - x;
  else if (x < -PI / 2) x = -PI - x;
  const z = x * x;
  return x + x * z * (-1.6666666666666632e-1 + z * (8.33333333332249e-3 + z *
    (-1.984126982985795e-4 + z * (2.7557313707070068e-6 + z *
    (-2.5050760253406863e-8 + z * 1.58969099521155e-10)))));
}
function cosine(x: number): number { return sine(x + PI / 2); }
function atanSmall(x: number): number {
  let z = x, sum = x, xx = x * x;
  for (let k = 3; k <= 43; k += 2) { z *= -xx; sum += z / k; }
  return sum;
}
function atan(x: number): number {
  const sign = x < 0 ? -1 : 1; x = Math.abs(x);
  let answer: number;
  if (x > 1) answer = PI / 2 - atan(1 / x);
  else if (x > 0.41421356237309503) answer = PI / 4 + atanSmall((x - 1) / (x + 1));
  else answer = atanSmall(x);
  return sign * answer;
}
function atan2(y: number, x: number): number {
  if (x > 0) return atan(y / x);
  if (x < 0) return atan(y / x) + (y < 0 ? -PI : PI);
  return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : 0;
}
function hash(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x9e3779b9) >>> 0; return hash(s) / 4294967296; };
}
export function preset(name: 'flutter' | 'tumble' | 'mixed', seed: number): PetalParams {
  if (!['flutter', 'tumble', 'mixed'].includes(name)) throw new RangeError('Unknown preset');
  const r = random(seed);
  const I = name === 'flutter' ? 0.7 : name === 'tumble' ? 1.5 : 2;
  return {
    name, length: 0.012, thickness: 0.00015, density: I * 1.2 / 0.0125,
    airDensity: 1.2, airNu: 1.5e-5, gravity: name === 'flutter' ? 2.2 : 3,
    A: 1.4, B: 1, CT: 1.2, CR: PI, mu1: name === 'tumble' ? 0.4 : 0.2, mu2: 0.2,
    torqueLaw: 'fixed-fit', referenceRe: 1000,
    azimuth: (r() - 0.5) * TWO_PI, initialTilt: 0.2 + 0.08 * (r() - 0.5), initialOmega: 0,
    precessionRate: name === 'flutter' ? 0.1 : 0.18,
    precessionPeriod: 1.5, wobble: name === 'flutter' ? 0.035 : 0.07,
  };
}
export function scales(p: PetalParams) {
  const a = p.length / 2, b = p.thickness / 2, beta = b / a;
  const I = p.density / p.airDensity * beta;
  const U = root((p.density / p.airDensity - 1) * b * p.gravity);
  const Re = U * a / p.airNu, delta = 1 - beta * beta;
  return { a, b, beta, I, U, Re, J: I * (1 + beta * beta) / 4 + delta * delta / 8 };
}
interface Mechanical {
  I: number; beta: number; J: number;
  A: number; B: number; CT: number; CR: number; mu1: number; mu2: number;
}
/** Dimensionless acceleration components along a, n, b and angular acceleration. */
function forces(u: number, v: number, lateral: number, omega: number,
  st: number, ct: number, m: Mechanical, out: Float64Array): void {
  const q = root(u * u + v * v);
  // uv/q and cos(2 alpha) have removable singularities at rest.
  const D = q === 0 ? 0 : (m.A - m.B * (u * u - v * v) / (q * q)) * q / PI;
  const G = 2 / PI * (-m.CT * (q === 0 ? 0 : u * v / q) + m.CR * omega);
  const delta = 1 - m.beta * m.beta;
  out[0] = (delta * v * omega - G * v - D * u - st) / (m.I + m.beta * m.beta);
  out[1] = (delta * u * omega + G * u - D * v - ct) / (m.I + 1);
  out[2] = -(m.A - m.B) / PI * root(q * q + lateral * lateral) * lateral / (m.I + m.beta * m.beta);
  out[3] = (-delta * u * v - (m.mu1 + m.mu2 * Math.abs(omega)) * omega) / m.J;
}
function mechanical(p: PetalParams): Mechanical {
  const s = scales(p);
  return { ...s, A: p.A, B: p.B, CT: p.CT, CR: p.CR,
    mu1: p.mu1 * (p.torqueLaw === 'viscous-continuation' ? p.referenceRe / s.Re : 1), mu2: p.mu2 };
}
type RHS = (state: Float64Array, time: number, out: Float64Array) => void;
function stepper(n: number, rhs: RHS) {
  const k1 = new Float64Array(n), k2 = new Float64Array(n), k3 = new Float64Array(n),
    k4 = new Float64Array(n), temp = new Float64Array(n);
  return (s: Float64Array, t: number, h: number) => {
    rhs(s, t, k1);
    for (let i = 0; i < n; i++) temp[i] = s[i] + h * 0.5 * k1[i];
    rhs(temp, t + h * 0.5, k2);
    for (let i = 0; i < n; i++) temp[i] = s[i] + h * 0.5 * k2[i];
    rhs(temp, t + h * 0.5, k3);
    for (let i = 0; i < n; i++) temp[i] = s[i] + h * k3[i];
    rhs(temp, t + h, k4);
    for (let i = 0; i < n; i++) s[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  };
}
function validate(p: PetalParams): void {
  for (const [key, value] of Object.entries(p)) {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError(`Nonfinite parameter: ${key}`);
  }
  if (!(p.length > 0 && p.thickness > 0 && p.thickness < p.length && p.airDensity > 0 &&
    p.density > p.airDensity && p.airNu > 0 && p.gravity > 0 && p.A > Math.abs(p.B) &&
    p.mu1 >= 0 && p.mu2 >= 0 && p.precessionPeriod > 0 && p.referenceRe > 0))
    throw new RangeError('Invalid positive dimensions, density, damping, or time scale');
  if (!['fixed-fit', 'viscous-continuation'].includes(p.torqueLaw)) throw new RangeError('Unknown torqueLaw');
}
function unit(v: V3, fallback: V3): V3 {
  const l = root(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [...fallback];
}
function finiteV(v: V3): boolean { return v.length === 3 && v.every(Number.isFinite); }
export function fly(params: PetalParams, start: { t: number; p: V3; v?: V3; n?: V3 },
  t1: number, wind: (p: V3, t: number) => V3, seed: number, dt = 1 / 120): Track {
  // Snapshot mutable inputs: a returned track never reads them again.
  const p = { ...params }; validate(p);
  if (!Number.isFinite(start.t) || !Number.isFinite(t1) || t1 < start.t || !(dt > 0) || !Number.isFinite(dt) ||
    !finiteV(start.p) || (start.v && !finiteV(start.v)) || (start.n && !finiteV(start.n)))
    throw new RangeError('Invalid start, duration, or sample step');
  if (start.n && start.n.every(x => x === 0)) throw new RangeError('Initial normal must be nonzero');
  const { a, U } = scales(p), m = mechanical(p), t0 = start.t;
  const origin: V3 = [...start.p], velocity = start.v ?? [0, 0, 0];
  let phi0 = p.azimuth, tilt = p.initialTilt;
  if (start.n) {
    const n = unit(start.n, [0, 1, 0]), h = root(n[0] * n[0] + n[2] * n[2]);
    tilt = atan2(-h, n[1]); if (h > 1e-12) phi0 = atan2(n[2], n[0]);
  }
  const period = p.precessionPeriod, count = Math.ceil((t1 - t0) / period) + 2;
  const rates = new Float64Array(count), angles = new Float64Array(count), wobble = new Float64Array(count);
  const rng = random(seed);
  for (let i = 0; i < count; i++) {
    rates[i] = 2 * rng() - 1; wobble[i] = 2 * rng() - 1;
    if (i > 0) angles[i] = angles[i - 1] + p.precessionRate * period * (rates[i - 1] + rates[i]) / 2;
  }
  // Integral of a smoothstep-interpolated random angular velocity: C1 azimuth.
  function azimuth(time: number): number {
    const q = Math.max(0, Math.min((time - t0) / period, count - 1.0000000001));
    const i = Math.floor(q), f = q - i;
    return phi0 + angles[i] + p.precessionRate * period *
      (rates[i] * f + (rates[i + 1] - rates[i]) * (f * f * f - 0.5 * f * f * f * f));
  }
  function wobbleAt(time: number): number {
    const q = Math.max(0, Math.min((time - t0) / period, count - 1.0000000001));
    const i = Math.floor(q), f = q - i, s = f * f * (3 - 2 * f);
    return p.wobble * 0.5 * (wobble[i] + (wobble[i + 1] - wobble[i]) * s - wobble[0]);
  }
  const f = new Float64Array(4);
  const rhs: RHS = (s, tau, d) => {
    const time = t0 + tau * a / U, phi = azimuth(time);
    const cp = cosine(phi), sp = sine(phi), ct = cosine(s[6]), st = sine(s[6]);
    const w = wind([origin[0] + a * s[0], origin[1] + a * s[1], origin[2] + a * s[2]], time);
    const vx = s[3] - w[0] / U, vy = s[4] - w[1] / U, vz = s[5] - w[2] / U;
    const vh = vx * cp + vz * sp;
    const u = vh * ct + vy * st, v = -vh * st + vy * ct, lateral = -vx * sp + vz * cp;
    forces(u, v, lateral, s[7], st, ct, m, f);
    const horizontal = f[0] * ct - f[1] * st;
    d[0] = s[3]; d[1] = s[4]; d[2] = s[5];
    d[3] = horizontal * cp - f[2] * sp; d[4] = f[0] * st + f[1] * ct;
    d[5] = horizontal * sp + f[2] * cp; d[6] = s[7]; d[7] = f[3];
  };
  const integrate = stepper(8, rhs);
  const state = new Float64Array([0, 0, 0, velocity[0] / U, velocity[1] / U, velocity[2] / U, tilt, p.initialOmega * a / U]);
  // One uniform RK4 grid for the whole track; wind never changes the step size.
  const subdivisions = Math.max(1, Math.ceil(dt / (1 / 2880)));
  const h = dt / subdivisions;
  const full = Math.floor((t1 - t0) / dt);
  const hasTail = t1 - t0 > full * dt;
  const rows = full + 1 + (hasTail ? 1 : 0), samples = new Float64Array(rows * STRIDE);
  function save(row: number, time: number): void {
    const phi = azimuth(time), cp = cosine(phi), sp = sine(phi), ct = cosine(state[6]), st = sine(state[6]);
    const k = wobbleAt(time), z = 1 / root(1 + k * k), o = row * STRIDE;
    samples[o] = time;
    for (let j = 0; j < 3; j++) { samples[o + 1 + j] = origin[j] + a * state[j]; samples[o + 4 + j] = U * state[3 + j]; }
    samples[o + 7] = (-st * cp - k * sp) * z;
    samples[o + 8] = ct * z; samples[o + 9] = (-st * sp + k * cp) * z;
    samples[o + 10] = ct * cp; samples[o + 11] = st; samples[o + 12] = ct * sp;
    samples[o + 13] = state[7] * U / a;
    for (let j = 0; j < STRIDE; j++) if (!Number.isFinite(samples[o + j]))
      throw new RangeError(`Integration became nonfinite at ${time}; reduce dt/adjust non-preset inputs`);
  }
  save(0, t0);
  let elapsed = 0;
  for (let row = 1; row < rows; row++) {
    const target = row <= full ? row * dt : t1 - t0;
    const span = target - elapsed, n = row <= full ? subdivisions : Math.max(1, Math.ceil(span / h));
    const step = span / n;
    for (let j = 0; j < n; j++) integrate(state, (elapsed + j * step) * U / a, step * U / a);
    elapsed = target;
    // Keep arguments small for the polynomial trig. This does not change the frame.
    state[6] -= TWO_PI * Math.floor((state[6] + PI) / TWO_PI);
    save(row, row === rows - 1 ? t1 : t0 + target);
  }
  function unpack(row: number): Pose {
    const o = row * STRIDE;
    return { t: samples[o], p: [samples[o + 1], samples[o + 2], samples[o + 3]],
      v: [samples[o + 4], samples[o + 5], samples[o + 6]], n: [samples[o + 7], samples[o + 8], samples[o + 9]],
      a: [samples[o + 10], samples[o + 11], samples[o + 12]], omega: samples[o + 13] };
  }
  return { t0, t1, dt, samples, at(time: number): Pose {
    if (Number.isNaN(time)) throw new RangeError('NaN query time');
    const t = Math.max(t0, Math.min(t1, time));
    if (rows === 1 || t === t0) return unpack(0);
    if (t === t1) return unpack(rows - 1);
    const i = Math.min(rows - 2, Math.floor((t - t0) / dt));
    const l = unpack(i), r = unpack(i + 1), span = r.t - l.t, f = (t - l.t) / span;
    if (f === 0) return l;
    const f2 = f * f, f3 = f2 * f;
    const pos: V3 = [0, 0, 0], vel: V3 = [0, 0, 0], na: V3 = [0, 0, 0], aa: V3 = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      pos[j] = (2 * f3 - 3 * f2 + 1) * l.p[j] + (f3 - 2 * f2 + f) * span * l.v[j] +
        (-2 * f3 + 3 * f2) * r.p[j] + (f3 - f2) * span * r.v[j];
      vel[j] = ((6 * f2 - 6 * f) * l.p[j] + (-6 * f2 + 6 * f) * r.p[j]) / span +
        (3 * f2 - 4 * f + 1) * l.v[j] + (3 * f2 - 2 * f) * r.v[j];
      na[j] = (1 - f) * l.n[j] + f * r.n[j]; aa[j] = (1 - f) * l.a[j] + f * r.a[j];
    }
    const normal = unit(na, l.n), dot = normal[0] * aa[0] + normal[1] * aa[1] + normal[2] * aa[2];
    const axis = unit([aa[0] - dot * normal[0], aa[1] - dot * normal[1], aa[2] - dot * normal[2]], l.a);
    return { t, p: pos, v: vel, n: normal, a: axis, omega: l.omega + f * (r.omega - l.omega) };
  } };
}
/** Research helper. Same forces as fly, strict 2-D and dimensionless. Rows: tau,x,y,vx,vy,theta,omega. */
export function planar(I: number, beta = 0.0125, mu1 = 0.2, duration = 600, dt = 0.008,
  initial: [number, number, number, number] = [0, 0, 0.2, 0]): Float64Array {
  const delta = 1 - beta * beta;
  const m: Mechanical = { I, beta, J: I * (1 + beta * beta) / 4 + delta * delta / 8,
    A: 1.4, B: 1, CT: 1.2, CR: PI, mu1, mu2: 0.2 };
  const f = new Float64Array(4), s = new Float64Array([0, 0, ...initial]);
  const step = stepper(6, (s, _t, d) => {
    const ct = cosine(s[4]), st = sine(s[4]);
    const u = s[2] * ct + s[3] * st, v = -s[2] * st + s[3] * ct;
    forces(u, v, 0, s[5], st, ct, m, f);
    d[0] = s[2]; d[1] = s[3]; d[2] = f[0] * ct - f[1] * st;
    d[3] = f[0] * st + f[1] * ct; d[4] = s[5]; d[5] = f[3];
  });
  const n = Math.round(duration / dt), every = 10;
  const samples = new Float64Array((Math.floor(n / every) + 1) * 7);
  for (let j = 0; j <= n; j++) {
    if (j % every === 0) { const o = j / every * 7; samples[o] = j * dt; samples.set(s, o + 1); }
    if (j < n) step(s, j * dt, dt);
  }
  return samples;
}
