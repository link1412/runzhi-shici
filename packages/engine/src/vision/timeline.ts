// The lab's compressed night (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.2): film seconds → clock hours, and the eye adapting
// along it. The eye's state is integrated from t = 0 at a fixed step and tabulated once, so any frame reads the
// same state however it was reached (seeks, sub-frames).

import { adaptedTo, EYE, stepEye, stimulusOf, type EyeParams, type EyeState, type Stimulus } from './eye';
import { illuminationAt, skyAt, type Illumination, type SkyState } from './light';
import { spectrum } from '../pigments/spectral';

/** [film s, clock h] keys: dusk, the moonlit night, the last dark and the blue hour (ice in 花青), then civil
 *  twilight squeezed into a second before sunrise (the colour comes back at sun ≈ −7°, half an hour before the sun
 *  is up; the film wants the petal red at sunrise), and the morning */
export const NIGHT_KEYS: [number, number][] = [
  [0, 16.9],
  [6, 17.6],
  [10, 18.3],
  [14, 19.5],
  [24, 24.0],
  [34, 29.5],
  [42, 30.0],
  [46.2, 30.3],
  [46.6, 30.42],
  [47.3, 30.9],
  [52, 31.15],
  [60, 31.8],
];

/** clock time at film time t (piecewise linear in the keys, clamped) */
export function clockAt(t: number, keys: [number, number][] = NIGHT_KEYS): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, c1] = keys[i];
    if (t <= t1) {
      const [t0, c0] = keys[i - 1];
      return c0 + ((c1 - c0) * (t - t0)) / (t1 - t0);
    }
  }
  return keys[keys.length - 1][1];
}

/** film time at which the clock reaches c (inverse of clockAt; keys are increasing) */
export function filmTimeOf(c: number, keys: [number, number][] = NIGHT_KEYS): number {
  if (c <= keys[0][1]) return keys[0][0];
  for (let i = 1; i < keys.length; i++) {
    const [t1, c1] = keys[i];
    if (c <= c1) {
      const [t0, c0] = keys[i - 1];
      return t0 + ((t1 - t0) * (c - c0)) / (c1 - c0);
    }
  }
  return keys[keys.length - 1][0];
}

/** mean reflectance of the snowy scene the eye adapts to (assumed; a grey-card scene would be 0.18) */
export const SCENE_MEAN = 0.5;

export interface Moment {
  t: number;
  sky: SkyState;
  light: Illumination;
  /** stimulus of a perfect white under the global light, and the adapting luminances (cd m⁻², scot. cd m⁻²) */
  white: Stimulus;
  La: number;
  Las: number;
}

export function momentAt(t: number, keys: [number, number][] = NIGHT_KEYS): Moment {
  const sky = skyAt(clockAt(t, keys));
  const light = illuminationAt(sky);
  const white = stimulusOf(spectrum(1), light.global);
  return { t, sky, light, white, La: white.Y * SCENE_MEAN, Las: white.V * SCENE_MEAN };
}

/** The eye's adaptation along a timeline, tabulated every dt film seconds from an eye adapted to the first frame.
 *  followClock: the eye runs on the clock (its compression is the timeline's own rate, clock seconds per film second,
 *  so it keeps pace with the light as a real eye does through a real dusk); otherwise on p.compression. */
export class EyeTrack {
  readonly dt: number;
  readonly t1: number;
  readonly cone: Float64Array;
  readonly rod: Float64Array;
  constructor(
    t1: number,
    opts: { dt?: number; p?: EyeParams; keys?: [number, number][]; adapting?: (t: number) => [number, number]; followClock?: boolean } = {},
  ) {
    const dt = opts.dt ?? 1 / 240;
    const keys = opts.keys ?? NIGHT_KEYS;
    const p0 = opts.p ?? EYE;
    const adapting = opts.adapting ?? ((t: number) => {
      const m = momentAt(t, keys);
      return [m.La, m.Las] as [number, number];
    });
    const n = Math.ceil(t1 / dt) + 1;
    this.dt = dt;
    this.t1 = t1;
    this.cone = new Float64Array(n);
    this.rod = new Float64Array(n);
    let s: EyeState = adaptedTo(...adapting(0));
    for (let i = 0; i < n; i++) {
      this.cone[i] = s.logCone;
      this.rod[i] = s.logRod;
      // step with the light at the middle of the interval
      const [La, Las] = adapting((i + 0.5) * dt);
      const p = opts.followClock ? { ...p0, compression: ((clockAt((i + 1) * dt, keys) - clockAt(i * dt, keys)) * 3600) / dt } : p0;
      s = stepEye(s, La, Las, dt, p);
    }
  }
  /** state at film time t (linear between table entries) */
  at(t: number): EyeState {
    const x = Math.min(this.cone.length - 1, Math.max(0, t / this.dt));
    const i = Math.min(this.cone.length - 2, Math.floor(x)), u = x - i;
    return { logCone: this.cone[i] + (this.cone[i + 1] - this.cone[i]) * u, logRod: this.rod[i] + (this.rod[i + 1] - this.rod[i]) * u };
  }
}
