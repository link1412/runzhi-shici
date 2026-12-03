// Small 3-vector / 3×3 helpers for the brush solver (float64, plain arrays; matrices are row-major).

export type V3 = [number, number, number];
/** row-major 3×3 */
export type M3 = [number, number, number, number, number, number, number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const madd = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const lerp3 = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
export function normalize(a: V3): V3 {
  const n = norm(a);
  return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
}

export const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** column j of a matrix whose columns are a frame's axes */
export const col = (m: M3, j: number): V3 => [m[j], m[3 + j], m[6 + j]];
export const fromCols = (a: V3, b: V3, c: V3): M3 => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];

export function mul(a: M3, b: M3): M3 {
  const r = new Array(9) as M3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
}
export const transpose = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const mulv = (m: M3, v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
/** mᵀ v */
export const mulTv = (m: M3, v: V3): V3 => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

/** rotation about a unit-free axis vector w by |w| (Rodrigues) */
export function expSO3(w: V3): M3 {
  const th2 = dot(w, w);
  const th = Math.sqrt(th2);
  // (series below 1e-4 rad: a, b to double precision)
  const a = th < 1e-4 ? 1 - th2 / 6 : Math.sin(th) / th;
  const b = th < 1e-4 ? 0.5 - th2 / 24 : (1 - Math.cos(th)) / th2;
  const [x, y, z] = w;
  return [
    1 - b * (y * y + z * z), -a * z + b * x * y, a * y + b * x * z,
    a * z + b * x * y, 1 - b * (x * x + z * z), -a * x + b * y * z,
    -a * y + b * x * z, a * x + b * y * z, 1 - b * (x * x + y * y),
  ];
}

/** the rotation vector of R (|w| ≤ π) */
export function logSO3(R: M3): V3 {
  const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2));
  const th = Math.acos(c);
  const v: V3 = [R[7] - R[5], R[2] - R[6], R[3] - R[1]];
  if (th < 1e-4) return scale(v, 0.5 + th * th / 12);
  if (Math.PI - th < 1e-4) {
    // near π: the axis from the symmetric part
    const xx = Math.sqrt(Math.max(0, (R[0] + 1) / 2)), yy = Math.sqrt(Math.max(0, (R[4] + 1) / 2)), zz = Math.sqrt(Math.max(0, (R[8] + 1) / 2));
    let ax: V3 = xx >= yy && xx >= zz ? [xx, (R[1] + R[3]) / (4 * xx), (R[2] + R[6]) / (4 * xx)]
      : yy >= zz ? [(R[1] + R[3]) / (4 * yy), yy, (R[5] + R[7]) / (4 * yy)]
        : [(R[2] + R[6]) / (4 * zz), (R[5] + R[7]) / (4 * zz), zz];
    ax = normalize(ax);
    return scale(ax, th);
  }
  return scale(v, th / (2 * Math.sin(th)));
}

/** J_l⁻¹(w): Exp(δ)·Exp(w) = Exp(w + J_l⁻¹(w) δ) to first order in δ */
export function jlInv(w: V3): M3 {
  const th2 = dot(w, w);
  const th = Math.sqrt(th2);
  const k = th < 1e-3 ? 1 / 12 + th2 / 720 : 1 / th2 - (1 + Math.cos(th)) / (2 * th * Math.sin(th));
  const [x, y, z] = w;
  // I − ½[w]× + k [w]×²
  return [
    1 - k * (y * y + z * z), 0.5 * z + k * x * y, -0.5 * y + k * x * z,
    -0.5 * z + k * x * y, 1 - k * (x * x + z * z), 0.5 * x + k * y * z,
    0.5 * y + k * x * z, -0.5 * x + k * y * z, 1 - k * (x * x + y * y),
  ];
}

/** Solve A x = b for symmetric positive definite A (n × n, row-major, overwritten) by Cholesky. Returns
 *  false if A is not positive definite. */
export function cholSolve(A: Float64Array, b: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let s = A[j * n + j];
    for (let k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k];
    if (!(s > 0)) return false;
    const d = Math.sqrt(s);
    A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let t = A[i * n + j];
      for (let k = 0; k < j; k++) t -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = t / d;
    }
  }
  for (let i = 0; i < n; i++) {
    let t = b[i];
    for (let k = 0; k < i; k++) t -= A[i * n + k] * b[k];
    b[i] = t / A[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let t = b[i];
    for (let k = i + 1; k < n; k++) t -= A[k * n + i] * b[k];
    b[i] = t / A[i * n + i];
  }
  return true;
}
