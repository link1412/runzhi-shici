// Spectral representation of the colour pipeline (films/busuanzi-yongmei/docs/vision/DESIGN.md §2.1).
//
// Every spectrum — reflectance, K, S, illuminant — is 16 box bands over 400–700 nm (18.75 nm each); the
// 380–400 and 700–780 nm tails fold into the end bands. Sensor responses are ∑_bands value × weight, where the
// weights are 1 nm sums of sensor × illuminant inside each band (exact for the tabulated illuminants, so the
// only error is reflectance varying inside a band: ΔE00 ≤ 0.8 on all 54 CHSOS masstones and on 2000 random
// KM recipes, under D65 and moonlight — tools/vision/fit_pigments.py).
//
// Colorimetry here is photopic CIE 1931 2°; the human-eye model (cones, rods, mesopia) is src/vision.

import { D65, N_BANDS, SENSOR_EE } from './data';

export { BAND_CENTERS, BAND_EDGES, N_BANDS } from './data';

/** a band spectrum (length N_BANDS) */
export type Spectrum = Float64Array;

export const spectrum = (v: number | ArrayLike<number> = 0): Spectrum => {
  const s = new Float64Array(N_BANDS);
  if (typeof v === 'number') s.fill(v);
  else s.set(v);
  return s;
};

export type V3 = [number, number, number];

/** Sensor weights for one light: per band, ∑ E(λ) s(λ) Δλ for x̄ ȳ z̄ and V′ (scotopic). */
export interface SensorWeights {
  X: ArrayLike<number>;
  Y: ArrayLike<number>;
  Z: ArrayLike<number>;
  V: ArrayLike<number>;
}

/** Weights of a light given only by its band means (approximate inside each band; use tabulated weights when known). */
export function weightsOf(E: ArrayLike<number>): SensorWeights {
  const m = (k: keyof typeof SENSOR_EE) => Float64Array.from(SENSOR_EE[k], (w, i) => w * E[i]);
  return { X: m('X'), Y: m('Y'), Z: m('Z'), V: m('V') };
}

/** Weighted sums a·b + c·d … of a combination of tabulated lights (mixtures of illuminants are linear). */
export function mixWeights(parts: { w: SensorWeights; k: number }[]): SensorWeights {
  const z = () => new Float64Array(N_BANDS);
  const o = { X: z(), Y: z(), Z: z(), V: z() };
  for (const { w, k } of parts)
    for (let i = 0; i < N_BANDS; i++) {
      o.X[i] += k * w.X[i];
      o.Y[i] += k * w.Y[i];
      o.Z[i] += k * w.Z[i];
      o.V[i] += k * w.V[i];
    }
  return o;
}

export const D65_WEIGHTS: SensorWeights = D65;

/** XYZ (and the scotopic V′ sum) of reflectance R under the light whose weights are W (same units as W). */
export function xyzOf(R: ArrayLike<number>, W: SensorWeights): V3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < N_BANDS; i++) {
    x += R[i] * W.X[i];
    y += R[i] * W.Y[i];
    z += R[i] * W.Z[i];
  }
  return [x, y, z];
}

export function scotopicOf(R: ArrayLike<number>, W: SensorWeights): number {
  let v = 0;
  for (let i = 0; i < N_BANDS; i++) v += R[i] * W.V[i];
  return v;
}

/** the perfect white's XYZ under W */
export const whiteOf = (W: SensorWeights) => xyzOf(spectrum(1), W);

// ------------------------------------------------------------------------------------------- CIELAB / ΔE2000

const LAB_E = (6 / 29) ** 3;
const labF = (t: number) => (t > LAB_E ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
const labFi = (f: number) => (f > 6 / 29 ? f * f * f : 3 * (6 / 29) ** 2 * (f - 4 / 29));

export function xyzToLab(c: V3, white: V3): V3 {
  const x = labF(c[0] / white[0]), y = labF(c[1] / white[1]), z = labF(c[2] / white[2]);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToXyz(l: V3, white: V3): V3 {
  const fy = (l[0] + 16) / 116;
  return [white[0] * labFi(fy + l[1] / 500), white[1] * labFi(fy), white[2] * labFi(fy - l[2] / 200)];
}

/** CIEDE2000 (Sharma, Wu & Dalal 2005 formulation), kL = kC = kH = 1. */
export function deltaE2000(a: V3, b: V3): number {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a[1], a[2]), C2 = Math.hypot(b[1], b[2]);
  const Cb = (C1 + C2) / 2, Cb7 = Cb ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + 25 ** 7)));
  const a1 = (1 + G) * a[1], a2 = (1 + G) * b[1];
  const C1p = Math.hypot(a1, a[2]), C2p = Math.hypot(a2, b[2]);
  const hue = (y: number, x: number) => (x === 0 && y === 0 ? 0 : ((Math.atan2(y, x) / rad) % 360 + 360) % 360);
  const h1 = hue(a[2], a1), h2 = hue(b[2], a2);
  const dL = b[0] - a[0], dC = C2p - C1p;
  let dh = h2 - h1;
  if (C1p * C2p === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * rad);
  const Lb = (a[0] + b[0]) / 2, Cbp = (C1p + C2p) / 2;
  let hb = h1 + h2;
  if (C1p * C2p !== 0) hb = Math.abs(h1 - h2) > 180 ? (hb < 360 ? (hb + 360) / 2 : (hb - 360) / 2) : hb / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad)
    - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dth = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const Cbp7 = Cbp ** 7;
  const RC = 2 * Math.sqrt(Cbp7 / (Cbp7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cbp, SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(2 * dth * rad) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// ------------------------------------------------------------------------------------------- display

/** XYZ (Y = 1 for the display white, D65) → linear sRGB (IEC 61966-2-1) */
export function xyzToLinearSrgb(c: V3): V3 {
  return [
    3.2404542 * c[0] - 1.5371385 * c[1] - 0.4985314 * c[2],
    -0.969266 * c[0] + 1.8760108 * c[1] + 0.041556 * c[2],
    0.0556434 * c[0] - 0.2040259 * c[1] + 1.0572252 * c[2],
  ];
}

/** Bradford chromatic adaptation of XYZ from white `src` to white `dst` (von Kries in sharpened cone space). */
export function bradford(c: V3, src: V3, dst: V3): V3 {
  const M = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
  ];
  const Mi = [
    [0.9869929, -0.1470543, 0.1599627],
    [0.4323053, 0.5183603, 0.0492912],
    [-0.0085287, 0.0400428, 0.9684867],
  ];
  const mul = (m: number[][], v: V3): V3 => [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
  const a = mul(M, c), s = mul(M, src), d = mul(M, dst);
  return mul(Mi, [(a[0] * d[0]) / s[0], (a[1] * d[1]) / s[1], (a[2] * d[2]) / s[2]]);
}

/** linear sRGB → '#rrggbb' (clipped) */
export function linearToHex(c: V3): string {
  const e = (v: number) => {
    const x = Math.min(1, Math.max(0, v));
    const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(s * 255).toString(16).padStart(2, '0');
  };
  return `#${e(c[0])}${e(c[1])}${e(c[2])}`;
}
