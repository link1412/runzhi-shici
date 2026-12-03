// 卜算子·咏梅: the sky over the film's one night, from its clock (the `clock` param, sequence.ts): where the sun
// and the full moon stand, and how much light each gives, from the colour pipeline's light model (src/vision).

import type { SensorWeights } from '@runzhi/engine/pigments/spectral';
import { moonBeam, moonSky, skyAt, skyLight, sum, sunBeam } from '@runzhi/engine/vision/light';

/**
 * The model's full moon stands exactly opposite the sun, so it sets as the sun rises. The real one was a day past
 * full (full at 08:42 on 22 Dec, Beijing time) and set at 07:49 on the 23rd, 42 minutes after the sun rose at 07:07
 * (PyEphem at 庐山). We lag it 0.7 h: on 报 it stands some 8° above the north-western horizon.
 */
export const MOON_LAG_H = 0.7;

export type RGB = [number, number, number];

export interface SkyNow {
  clock: number;
  sunAz: number;
  sunAlt: number;
  moonAz: number;
  moonAlt: number;
  /** illuminances (lux): the beams at normal incidence, the diffuse sky (sun's and moon's) on a horizontal */
  sunLux: number;
  moonLux: number;
  skyLux: number;
  /** a white horizontal surface's illuminance: what the eye adapts to */
  globalLux: number;
  /** colours of the lights (linear sRGB, luminance 1) */
  sunRGB: RGB;
  moonRGB: RGB;
  skyRGB: RGB;
}

function rgbOf(W: SensorWeights): RGB {
  const X = sum(W.X), Y = sum(W.Y), Z = sum(W.Z);
  if (!(Y > 0)) return [1, 1, 1];
  const r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  return [Math.max(0, r / Y), Math.max(0, g / Y), Math.max(0, b / Y)];
}

export function skyNow(clock: number): SkyNow {
  const s = skyAt(clock), m = skyAt(clock - MOON_LAG_H);
  const sun = sunBeam(s.sunElev), moon = moonBeam(m.moonAlt);
  const diffuse = moonSky(m.moonAlt, skyLight(s.sunElev));
  const sunLux = sum(sun.Y), moonLux = sum(moon.Y), skyLux = sum(diffuse.Y);
  const r = Math.PI / 180;
  return {
    clock,
    sunAz: s.sunAz,
    sunAlt: s.sunElev,
    moonAz: m.moonAz,
    moonAlt: m.moonAlt,
    sunLux,
    moonLux,
    skyLux,
    globalLux: skyLux + sunLux * Math.sin(Math.max(0, s.sunElev) * r) + moonLux * Math.sin(Math.max(0, m.moonAlt) * r),
    sunRGB: rgbOf(sun),
    moonRGB: rgbOf(moon),
    skyRGB: rgbOf(diffuse),
  };
}

/** hh:mm of a clock time (hours past the evening's midnight wrap) */
export function clockText(clock: number): string {
  const h = Math.floor(clock) % 24, mm = Math.floor((clock - Math.floor(clock)) * 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
