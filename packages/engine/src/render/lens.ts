// Physical thin-lens camera for close-up work (millimetres throughout).
//
// A pose names what is in focus (target point), how the camera leans over the
// paper (tilt from the paper normal, azimuth around it) and how much paper the
// frame spans at the focus plane. The lens turns that into the thin-lens
// quantities the shaders need: object distance, image distance, aperture radius.

export type V3 = [number, number, number];

export interface Lens {
  focalMm: number;
  fNumber: number;
  /** sensor size, mm (16:9 crop of full frame by default) */
  sensorW?: number;
  sensorH?: number;
}

export interface Pose {
  target: V3;
  /** degrees from the paper normal (0 = looking straight down) */
  tiltDeg: number;
  /** degrees around the normal; 0 = camera on the −y side, image-up toward +y */
  azimuthDeg: number;
  /** paper width spanned by the frame at the focus plane, mm */
  fieldMm: number;
}

export interface CameraState {
  pos: V3;
  right: V3;
  up: V3;
  fwd: V3;
  focusDist: number;
  imgDist: number;
  aperture: number;
  sensorW: number;
  sensorH: number;
  magnification: number;
}

export function thinLensCamera(pose: Pose, lens: Lens): CameraState {
  const sensorW = lens.sensorW ?? 36;
  const sensorH = lens.sensorH ?? (36 * 9) / 16;
  const f = lens.focalMm;
  const m = sensorW / pose.fieldMm;
  const so = f * (1 + 1 / m);
  const si = f * (1 + m);
  const th = (pose.tiltDeg * Math.PI) / 180;
  const az = (pose.azimuthDeg * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az);
  const rot = (v: V3): V3 => [v[0] * ca - v[1] * sa, v[0] * sa + v[1] * ca, v[2]];
  const fwd = rot([0, Math.sin(th), -Math.cos(th)]);
  const right = rot([1, 0, 0]);
  const up = rot([0, Math.cos(th), Math.sin(th)]);
  const pos: V3 = [pose.target[0] - fwd[0] * so, pose.target[1] - fwd[1] * so, pose.target[2] - fwd[2] * so];
  return { pos, right, up, fwd, focusDist: so, imgDist: si, aperture: f / (2 * lens.fNumber), sensorW, sensorH, magnification: m };
}

/** Unit vector toward a light at the given elevation / azimuth (degrees; azimuth 0 = from +x). */
export function lightDir(elevDeg: number, azDeg: number): V3 {
  const e = (elevDeg * Math.PI) / 180, a = (azDeg * Math.PI) / 180;
  return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
}
