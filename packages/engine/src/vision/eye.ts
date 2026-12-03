// The human eye at night (films/busuanzi-yongmei/docs/vision/DESIGN.md §3.2–3.5): what a painter standing in the snow sees.
//
//   stimulus (XYZ cd m⁻², V′ scot. cd m⁻²)
//     → retinal illuminance through the pupil (de Groot & Gebhard 1952): L M S cone trolands (Smith–Pokorny from
//       CIE 1931), R scotopic trolands
//     → rod intrusion into the cone pathways (Cao, Pokorny, Smith & Zele 2008, as fitted by Ashraf et al. 2022):
//       L′ = L + α1 R/lmax, M′ = M + α1 R/mmax, S′ = S + α2 R/smax, α falling with the adapting trolands
//     → von Kries adaptation to the white (complete for the painting; CIECAM02's degree D for the eye)
//     → lightness from CIE 191:2010 mesopic luminance (luminance only, as CIE 191 intends)
//     → chroma scaled by cone photon noise: DeVries–Rose below I0, Weber above, and the cone colour threshold
//     → where rods carry the percept and see more than the cones, the rod hue (night blue shift)
//     → CIELAB (D65 frame) of the percept
//
// Adaptation (Ferwerda 1996, Pattanaik 2000): cones and rods each hold an adaptation luminance that follows the
// light asymmetrically — up in a fraction of a second (neural), down in minutes (pigment regeneration: cones
// ~2 min, rods ~7 min, Rushton; Hollins & Alpern 1973) — on an eye clock that runs `compression` × film time.
// The structure of the colour shift is Kirk & O'Brien 2011's (rod signals added to the cone signals, then
// opponent); their exposure-tuned constants are replaced by Cao's luminance-dependent weights, which we can use
// because our stimulus is in absolute units.

import { xyzToLab, labToXyz, xyzToLinearSrgb, type SensorWeights, type V3 } from '../pigments/spectral';
import { N_BANDS } from '../pigments/spectral';

/** absolute stimulus: XYZ in cd m⁻² and V the scotopic luminance (scot. cd m⁻², 1700 lm/W) */
export interface Stimulus {
  X: number;
  Y: number;
  Z: number;
  V: number;
}

/** stimulus of a Lambertian reflectance R lit by W (weights in lux units): luminance = E R / π */
export function stimulusOf(R: ArrayLike<number>, W: SensorWeights, k = 1): Stimulus {
  let X = 0, Y = 0, Z = 0, V = 0;
  for (let i = 0; i < N_BANDS; i++) {
    X += R[i] * W.X[i];
    Y += R[i] * W.Y[i];
    Z += R[i] * W.Z[i];
    V += R[i] * W.V[i];
  }
  const s = k / Math.PI;
  return { X: X * s, Y: Y * s, Z: Z * s, V: V * s };
}

// ------------------------------------------------------------------------------------------- receptors

/** Smith–Pokorny cone fundamentals from CIE 1931 XYZ: L + M = Y, S = Z (S/(L+M) = 1 for equal energy) */
export const lms = (X: number, Y: number, Z: number): V3 => [
  0.15514 * X + 0.54312 * Y - 0.03286 * Z,
  -0.15514 * X + 0.45684 * Y + 0.03286 * Z,
  Z,
];
const lmsToXyz = (c: V3): V3 => [2.94481291 * c[0] - 3.50097799 * c[1] + 0.21180869 * c[2], 1.00004 * (c[0] + c[1]), c[2]];

/** peak values of those fundamentals (566, 543, 446 nm); Kirk & O'Brien quote 0.637, 0.392 (and 1.606 for an S
 *  normalised differently: what matters is S / smax, which this pair keeps) */
export const LMAX = 0.6368, MMAX = 0.3928, SMAX = 1.783;

/** D65 white (Y = 1) */
export const D65_WHITE: V3 = [0.95042, 1, 1.08861];
const D65_LMS = lms(...D65_WHITE);

/** pupil diameter (mm) for an adapting luminance (cd m⁻²), de Groot & Gebhard 1952 */
export const pupilDiameter = (La: number) => 7.175 * Math.exp(-0.00092 * (7.597 + Math.log10(Math.max(La, 1e-6))) ** 3);
export const pupilArea = (La: number) => (Math.PI / 4) * pupilDiameter(La) ** 2;

// ------------------------------------------------------------------------------------------- mesopic

/** CIE 191:2010 (MES2) V′(λ0) = 683 / 1699 */
const V0 = 683 / 1699;

/** CIE 191 adaptation coefficient m for photopic / scotopic adapting luminances (cd m⁻²): 0 scotopic, 1 photopic */
export function mesopicM(Lp: number, Ls: number): number {
  // the fixed point m = 0.767 + 0.3334 log10 L_mes(m), clamped to [0, 1]; m − that is negative at 0 and positive at
  // 1, so bisect (CIE 191's own iteration can oscillate when the photopic and scotopic levels differ a lot)
  const h = (m: number) => {
    const Lmes = (m * Lp + (1 - m) * Ls * V0) / (m + (1 - m) * V0);
    return m - Math.min(1, Math.max(0, 0.767 + 0.3334 * Math.log10(Math.max(Lmes, 1e-12))));
  };
  let lo = 0, hi = 1;
  if (h(lo) >= 0) return 0;
  if (h(hi) <= 0) return 1;
  for (let i = 0; i < 30; i++) {
    const mid = 0.5 * (lo + hi);
    if (h(mid) < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** mesopic luminance of a stimulus at coefficient m (cd m⁻²) */
export const mesopicLuminance = (Lp: number, Ls: number, m: number) => (m * Lp + (1 - m) * Ls * V0) / (m + (1 - m) * V0);

/** rod weights in the cone pathways vs log10 adapting retinal illuminance (photopic Td): Ashraf et al. 2022's
 *  logistic fit to Cao et al. 2008 Fig. 3 (α1 into L and M, α2 into S) */
export const rodAlpha1 = (ltr: number) => 0.2053 / (1 + Math.exp(6.065 * (ltr - 0.62)));
export const rodAlpha2 = (ltr: number) => 0.7247 / (1 + Math.exp(8.465 * (ltr - 0.62)));

// ------------------------------------------------------------------------------------------- parameters

export interface EyeParams {
  /** eye seconds per film second (the night is compressed; adaptation with it) */
  compression: number;
  /** no film-time constant shorter than this (s), so nothing pops */
  tauMinFilm: number;
  /** time constants in eye seconds: up = light adaptation, down = dark adaptation */
  coneUp: number;
  coneDown: number;
  rodUp: number;
  rodDown: number;
  /** cone chroma: DeVries–Rose → Weber knee (photopic Td) and the cone absolute threshold (Td) */
  chromaKnee: number;
  chromaFloor: number;
  /** Weber "dark light" of the transient gain (cones cd m⁻², rods scot. cd m⁻²) */
  coneDark: number;
  rodDark: number;
  /** the hue of rod vision: a*, b* per 100 L* taken by a rod-carried percept that the rods see at least 1.5 × as
   *  bright (relative to the white) as the cones do (assumed; Thompson et al. 2002 push scotopic pixels much further,
   *  to x, y = 0.25, 0.25, about b* −26 at L* 50) */
  nightBlue: [number, number];
  /** eye panel: dimmest display range (Kirk & O'Brien's γ) and the scotopic level of half brightness */
  rangeFloor: number;
  nightHalf: number;
  /** eye panel degree of adaptation; null = CIECAM02's D(L_A) */
  degree: number | null;
}

export const EYE: EyeParams = {
  compression: 60,
  tauMinFilm: 0.12,
  coneUp: 0.1,
  coneDown: 110,
  rodUp: 0.25,
  rodDown: 400,
  chromaKnee: 50,
  chromaFloor: 1.0,
  coneDark: 1e-3,
  rodDark: 3e-5,
  nightBlue: [0, -8],
  rangeFloor: 0.3,
  nightHalf: 5e-4,
  degree: null,
};

// ------------------------------------------------------------------------------------------- adaptation

/** what the receptors are adapted to: log10 adapting luminance, photopic (cones) and scotopic (rods), cd m⁻² */
export interface EyeState {
  logCone: number;
  logRod: number;
}

export const adaptedTo = (La: number, Las: number): EyeState => ({ logCone: Math.log10(Math.max(La, 1e-7)), logRod: Math.log10(Math.max(Las, 1e-7)) });

/** advance the adaptation by dtFilm seconds of film toward adapting luminances La (cd m⁻²), Las (scot. cd m⁻²) */
export function stepEye(s: EyeState, La: number, Las: number, dtFilm: number, p: EyeParams = EYE): EyeState {
  const go = (x: number, target: number, up: number, down: number) => {
    const tau = Math.max((target > x ? up : down) / p.compression, p.tauMinFilm);
    return target + (x - target) * Math.exp(-dtFilm / tau);
  };
  const t = adaptedTo(La, Las);
  return { logCone: go(s.logCone, t.logCone, p.coneUp, p.coneDown), logRod: go(s.logRod, t.logRod, p.rodUp, p.rodDown) };
}

// ------------------------------------------------------------------------------------------- one frame

/** everything per frame that does not depend on the pixel (the GPU gets this as uniforms) */
export interface EyeFrame {
  /** pupil area (mm²) */
  area: number;
  /** adapting retinal illuminance now (photopic Td) and the receptors' adaptation (Td, scot. Td) */
  tdNow: number;
  tdCone: number;
  tdRod: number;
  /** rod readiness (1 when dark adapted to this light, < 1 while still adapted to brighter) */
  rodReady: number;
  /** effective rod weights (α × readiness) */
  a1: number;
  a2: number;
  /** CIE 191 coefficient of the adaptation state */
  m: number;
  /** chroma gain from the adapting level (DeVries–Rose → Weber) */
  chromaAdapt: number;
  /** the white (perfect diffuser under this light): L′ M′ S′ (Td) and its mesopic luminance (cd m⁻²) */
  white: V3;
  whiteMes: number;
  /** the white's luminance and scotopic luminance (cd m⁻², scot. cd m⁻²) */
  whiteY: number;
  whiteV: number;
  /** eye panel: degree of adaptation, display brightness, transient gain */
  D: number;
  brightness: number;
  transient: number;
}

/** rod-intruded cone signals (Td) of a stimulus */
function intrude(st: Stimulus, area: number, a1: number, a2: number): V3 {
  const c = lms(st.X, st.Y, st.Z);
  const R = st.V * area;
  return [c[0] * area + (a1 * R) / LMAX, c[1] * area + (a1 * R) / MMAX, c[2] * area + (a2 * R) / SMAX];
}

/**
 * @param s      adaptation state (stepEye)
 * @param La     adapting luminance now (cd m⁻²) and Las its scotopic value
 * @param white  the stimulus of a perfect white under the scene's light (stimulusOf(1, light))
 */
export function eyeFrame(s: EyeState, La: number, Las: number, white: Stimulus, p: EyeParams = EYE): EyeFrame {
  const Lc = 10 ** s.logCone, Lr = 10 ** s.logRod;
  const area = pupilArea(Lc);
  const tdNow = La * area, tdCone = Lc * area, tdRod = Lr * area;
  const rodReady = Math.min(1, (p.rodDark + Las) / (p.rodDark + Lr));
  const coneGain = (p.coneDark + La) / (p.coneDark + Lc);
  const ltr = Math.log10(Math.max(tdCone, 1e-6));
  const a1 = rodAlpha1(ltr) * rodReady, a2 = rodAlpha2(ltr) * rodReady;
  const m = mesopicM(Lc, Lr);
  const chromaAdapt = 1 / Math.sqrt(1 + p.chromaKnee / Math.max(tdNow, 1e-9));
  const D = p.degree ?? Math.min(1, Math.max(0, 1 - (1 / 3.6) * Math.exp((-La - 42) / 92)));
  const brightness = (p.rangeFloor + (1 - p.rangeFloor) * m) * (Las / (Las + p.nightHalf));
  const rodGain = (p.rodDark + Las) / (p.rodDark + Lr);
  const transient = Math.min(8, Math.max(0.02, m * coneGain + (1 - m) * rodGain));
  return {
    area, tdNow, tdCone, tdRod, rodReady, a1, a2, m, chromaAdapt,
    white: intrude(white, area, a1, a2),
    whiteMes: mesopicLuminance(white.Y, white.V, m),
    whiteY: white.Y, whiteV: white.V, D, brightness, transient,
  };
}

// ------------------------------------------------------------------------------------------- one pixel

export interface Percept {
  /** CIELAB (D65 frame) of the percept, the white fully discounted: what the painter paints */
  lab: V3;
  /** linear sRGB of what the eye sees, for display (incomplete adaptation, dimmed by night) */
  eye: V3;
  /** the chroma gain applied (0…1) and the weight of the rod hue (0…1) */
  chromaGain: number;
  rodHue: number;
}

const labOfRatios = (r: V3): V3 => xyzToLab(lmsToXyz([r[0] * D65_LMS[0], r[1] * D65_LMS[1], r[2] * D65_LMS[2]]), D65_WHITE);

export function perceive(st: Stimulus, f: EyeFrame, p: EyeParams = EYE): Percept {
  const q = intrude(st, f.area, f.a1, f.a2);
  const W = f.white;
  // lightness: CIE 191 mesopic luminance relative to the white
  const Lstar = xyzToLab([0, Math.max(mesopicLuminance(st.Y, st.V, f.m), 0) / Math.max(f.whiteMes, 1e-12), 0], [1, 1, 1])[0];
  // chroma gain: adapting level × the pixel's own distance from the cone threshold
  const tdPx = st.Y * f.area;
  const coneSeen = (tdPx * tdPx) / (tdPx * tdPx + p.chromaFloor * p.chromaFloor);
  const gain = f.chromaAdapt * coneSeen;
  // night blue shift: where rods carry the percept (CIE 191 weight 1 − m) and the cones see no colour, what the rods
  // see brighter than the cones do (relative to the white) takes the rod hue — rod increments look blue (Cao et al.
  // 2008; Zele & Cao 2015), blue things stay bluish while reds go grey (Shin et al. 2004), the night is blue
  // (Khan & Pattanaik 2004; Thompson et al. 2002). In proportion to lightness; the white has ratio 1 and stays white.
  const ratio = st.Y > 0 ? (st.V / f.whiteV) / (st.Y / f.whiteY) : 1;
  const rodHue = (1 - f.m) * (1 - coneSeen) * f.rodReady * Math.min(1, Math.max(0, (ratio - 1) / 0.5));
  const nb = (rodHue * Lstar) / 100;
  const finish = (r: V3, g: number): V3 => {
    const eq = labOfRatios(r);
    const k = eq[0] > 0.5 ? (Lstar / eq[0]) * g : 0;
    return [Lstar, eq[1] * k + nb * p.nightBlue[0], eq[2] * k + nb * p.nightBlue[1]];
  };
  // complete adaptation: each cone channel relative to the white's
  const lab = finish([q[0] / W[0], q[1] / W[1], q[2] / W[2]], gain);
  // eye: blend with no adaptation (relative to the white's luminance only, keeping its tint against D65)
  const wl = (W[0] + W[1]) / (D65_LMS[0] + D65_LMS[1]);
  const D = f.D;
  const eyeLab = finish([
    D * (q[0] / W[0]) + (1 - D) * (q[0] / (wl * D65_LMS[0])),
    D * (q[1] / W[1]) + (1 - D) * (q[1] / (wl * D65_LMS[1])),
    D * (q[2] / W[2]) + (1 - D) * (q[2] / (wl * D65_LMS[2])),
  ], gain);
  const xyz = labToXyz(eyeLab, D65_WHITE);
  const k = f.brightness * f.transient;
  const rgb = xyzToLinearSrgb([xyz[0] * k, xyz[1] * k, xyz[2] * k]);
  return { lab, eye: rgb, chromaGain: gain, rodHue };
}
