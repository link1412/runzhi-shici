// The light of the film's night (films/busuanzi-yongmei/docs/vision/DESIGN.md §3.1): measured twilight skies, a modelled full moon and
// a clear-air sun, as band sensor weights (packages/engine/src/pigments/spectral.ts SensorWeights) in absolute units: a white
// (R = 1) under a light has XYZ in lux and V in scotopic lux; a Lambertian surface's luminance is that / π.
//
// Positions come from a plain spherical-astronomy model of the night of 1961-12-22/23 at 庐山 (29.56° N): full
// moon opposite the sun, both at their December declinations. Clock time is local apparent solar time.

import { N_BANDS, type SensorWeights } from '../pigments/spectral';
import { D65_10K, MOON_ALT, MOON_BEAM, MOON_DIFFUSE, NIGHT_SKY, SKY, SUN_BEAM, SUN_ELEV, type BandLight } from './light-data';

const zero = (): SensorWeights => ({ X: new Float64Array(N_BANDS), Y: new Float64Array(N_BANDS), Z: new Float64Array(N_BANDS), V: new Float64Array(N_BANDS) });

/** out += k · light */
function addTo(out: SensorWeights, l: BandLight | SensorWeights, k: number) {
  if (!(k > 0)) return out;
  for (let i = 0; i < N_BANDS; i++) {
    (out.X as Float64Array)[i] += k * l.X[i];
    (out.Y as Float64Array)[i] += k * l.Y[i];
    (out.Z as Float64Array)[i] += k * l.Z[i];
    (out.V as Float64Array)[i] += k * l.V[i];
  }
  return out;
}

/** a table of lights over a grid, interpolated linearly (irradiances add, so this is exact between spectra) */
function lerpTable(grid: number[], table: BandLight[], x: number, out: SensorWeights, k = 1) {
  if (x <= grid[0]) return addTo(out, table[0], k);
  const n = grid.length - 1;
  if (x >= grid[n]) return addTo(out, table[n], k);
  let i = 0;
  while (grid[i + 1] < x) i++;
  const t = (x - grid[i]) / (grid[i + 1] - grid[i]);
  addTo(out, table[i], k * (1 - t));
  return addTo(out, table[i + 1], k * t);
}

export const sum = (W: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < N_BANDS; i++) s += W[i];
  return s;
};
/** illuminance (lux) and scotopic illuminance of a light */
export const luxOf = (W: SensorWeights) => sum(W.Y);
export const scotLuxOf = (W: SensorWeights) => sum(W.V);

/** sky light with no moon on a horizontal surface, sun at elevation e (°); below −18° the night sky */
export function skyLight(sunElev: number, out = zero()) {
  if (sunElev <= SUN_ELEV[0]) {
    // fade the last twilight into the moonless night between −18° and −20°
    const t = Math.min(1, (SUN_ELEV[0] - sunElev) / 2);
    addTo(out, SKY[0], 1 - t);
    return addTo(out, NIGHT_SKY, t);
  }
  return lerpTable(SUN_ELEV, SKY, sunElev, out);
}

/** the sun's beam at normal incidence (zero once the disk is below the horizon) */
export const sunBeam = (sunElev: number, out = zero()) => (sunElev < -1.2 ? out : lerpTable(SUN_ELEV, SUN_BEAM, sunElev, out));

/** the full moon's beam at normal incidence and its moonlit sky (horizontal), moon at altitude h (°) */
export function moonBeam(alt: number, out = zero()) {
  if (alt <= 0) return out;
  const k = alt < MOON_ALT[0] ? alt / MOON_ALT[0] : 1; // fade to nothing at the horizon
  return lerpTable(MOON_ALT, MOON_BEAM, Math.max(alt, MOON_ALT[0]), out, k);
}
export function moonSky(alt: number, out = zero()) {
  if (alt <= 0) return out;
  const k = alt < MOON_ALT[0] ? alt / MOON_ALT[0] : 1;
  return lerpTable(MOON_ALT, MOON_DIFFUSE, Math.max(alt, MOON_ALT[0]), out, k);
}

export const D65_DAYLIGHT: SensorWeights = D65_10K;

// ------------------------------------------------------------------------------------------- the sky's geometry

export interface SkyState {
  /** local apparent solar time (hours, may exceed 24) */
  clock: number;
  /** elevations and azimuths (° from north, clockwise) */
  sunElev: number;
  sunAz: number;
  moonAlt: number;
  moonAz: number;
}

export const LUSHAN_LAT = 29.56;
const DEC_SUN = -23.43; // 22 Dec
const DEC_MOON = 23.0; // the full moon opposite (its ecliptic latitude ignored)

function altAz(lat: number, dec: number, hourAngle: number): [number, number] {
  const r = Math.PI / 180;
  const sa = Math.sin(lat * r) * Math.sin(dec * r) + Math.cos(lat * r) * Math.cos(dec * r) * Math.cos(hourAngle * r);
  const alt = Math.asin(Math.max(-1, Math.min(1, sa)));
  const az = Math.atan2(-Math.sin(hourAngle * r) * Math.cos(dec * r), Math.cos(lat * r) * Math.sin(dec * r) - Math.sin(lat * r) * Math.cos(dec * r) * Math.cos(hourAngle * r));
  return [alt / r, ((az / r) % 360 + 360) % 360];
}

/** where the sun and the full moon are at a clock time (hours; 24 = midnight, 31 = 7 am next day) */
export function skyAt(clock: number, lat = LUSHAN_LAT): SkyState {
  const H = (clock - 12) * 15;
  const [sunElev, sunAz] = altAz(lat, DEC_SUN, H);
  const [moonAlt, moonAz] = altAz(lat, DEC_MOON, H + 180);
  return { clock, sunElev, sunAz, moonAlt, moonAz };
}

export interface Illumination {
  /** horizontal global irradiance: sky + moonlit sky + beams × sin(elevation) */
  global: SensorWeights;
  /** diffuse parts only (sky + moonlit sky), horizontal */
  diffuse: SensorWeights;
  /** beams at normal incidence */
  sun: SensorWeights;
  moon: SensorWeights;
  sky: SkyState;
}

export function illuminationAt(s: SkyState): Illumination {
  const diffuse = moonSky(s.moonAlt, skyLight(s.sunElev));
  const sun = sunBeam(s.sunElev), moon = moonBeam(s.moonAlt);
  const r = Math.PI / 180;
  const global = addTo(addTo(addTo(zero(), diffuse, 1), sun, Math.sin(Math.max(0, s.sunElev) * r)), moon, Math.sin(Math.max(0, s.moonAlt) * r));
  return { global, diffuse, sun, moon, sky: s };
}

export { addTo as addLight, zero as noLight };
