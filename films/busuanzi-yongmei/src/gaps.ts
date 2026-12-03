/** the cloud the camera rises through before the cliff (painted.ts 'gaps'): 云断山腰 — horizontal strata, not
 *  holes. A density over the gaps' box (the cliff's mm), as its rank among the points the rise sees, so a share q of
 *  what is seen is opening where the rank is under q. Painted strata (STRATA): lenses thick in the middle and gone to
 *  nothing at their ends, the ends staggered, their edges waving, a lobe now and then on top, thin and thick ones
 *  alternating, tilted a little; between them a thin mist, where the first slits open; the cloud sea under the waist
 *  thicker, so the foot stays in it longest. A stratum thins from its ends and its edges as the cloud parts */
import { fbm } from '@runzhi/engine/paint/frame/swath';
import type { Box } from '@runzhi/engine/paint/frame/plan';

export const GAPS_BOX: Box = { x0: -100, y0: -60, w: 520, h: 320 };
/** the share of the field's range (painting.wgsl opens a body over 0.3 of it): the rank × RANK_K, so a point opens over
 *  0.3 / RANK_K of the rank — wide, so a slit first seen is faint, the rock in it grey, and dark only once the lane is
 *  well open (the threshold for q: gapsAt) */
const RANK_K = 0.45;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** a stratum: a lens of cloud — its middle (mm), half-length, thickness at the middle (tapering to nothing at its
 *  ends), tilt (rad), its edges' waves (amplitude as a share of the thickness, wavelength mm, phase), its lobes (云头)
 *  on the upper edge (where along it, mm from the middle; height as a share of the thickness; width mm), how thick a
 *  cloud it is (it goes last where it is thickest) */
interface Stratum {
  cx: number; cy: number; L: number; T: number; tilt: number;
  up: [number, number, number]; lo: [number, number, number];
  lobes: [number, number, number][];
  h: number;
}

/** the strata, laid in rows up the box at uneven spacing, two or three to a row with their ends staggered, the
 *  thin and the thick alternating (2:1 and more between neighbours), each tilted a little */
const STRATA: Stratum[] = (() => {
  let a = 829;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const U = (lo: number, hi: number) => lo + (hi - lo) * r();
  const out: Stratum[] = [];
  let thick = r() < 0.5;
  for (let y = 26; y < 200; ) {
    const T = thick ? U(7, 12) : U(2.5, 5);
    let x = U(-40, 30);
    while (x < 340) {
      const L = r() < 0.15 ? U(80, 100) : U(32, 72);
      const cx = x + L * U(0.8, 1.0);
      out.push({
        cx, cy: y + U(-3, 3), L, T: T * U(0.8, 1.2), tilt: ((r() < 0.5 ? -1 : 1) * U(3, 6) * Math.PI) / 180,
        up: [U(0.34, 0.42), U(50, 85), U(0, 2 * Math.PI)], lo: [U(0.12, 0.22), U(55, 95), U(0, 2 * Math.PI)],
        lobes: r() < 0.55 ? Array.from({ length: 1 + Math.floor(2 * r()) }, (): [number, number, number] => [U(-0.55, 0.55) * L, U(0.35, 0.6), U(8, 14)]) : [],
        h: U(0.75, 1.05),
      });
      x = cx + L * U(0.55, 1.05);
    }
    y += (thick ? 0.6 : 0.9) * T + U(4, 10);
    thick = !thick;
  }
  return out;
})();

/** how far into a stratum (0 out … 1 in its body): its top graded over FEATHER[0] mm (the rock's foot sinking into
 *  the cloud), its underside over FEATHER[1] */
const FEATHER: [number, number] = [7, 4];
function inStratum(b: Stratum, x: number, y: number) {
  const c = Math.cos(b.tilt), s = Math.sin(b.tilt);
  const al = (x - b.cx) * c + (y - b.cy) * s, v = -(x - b.cx) * s + (y - b.cy) * c, u = al / b.L;
  if (u <= -1 || u >= 1) return 0;
  const w = (1 - u * u) ** 0.6;
  let lobe = 0;
  for (const [at, hh, wd] of b.lobes) lobe += hh * b.T * Math.exp(-(((al - at) / wd) ** 2));
  const up = w * (0.5 * b.T + b.up[0] * b.T * Math.sin((2 * Math.PI * al) / b.up[1] + b.up[2]) + lobe);
  const lo = w * (-0.5 * b.T + b.lo[0] * b.T * Math.sin((2 * Math.PI * al) / b.lo[1] + b.lo[2]));
  if (up <= lo) return 0;
  return smooth(-1, 1, (up - v) / FEATHER[0]) * smooth(-1, 1, (v - lo) / FEATHER[1]) * Math.min(1, (up - lo) / 3);
}

/** the raw density (higher: thicker): a thin mist everywhere (long, slow, so the first slits open between the
 *  strata), the strata over it, the cloud sea under the waist */
function strata(x: number, y: number) {
  const mist = 0.28 * fbm(x / 160, (y + 0.05 * x) / 14, 823, 3);
  let d = 0;
  for (const b of STRATA) {
    if (Math.abs(y - b.cy) > 30 || Math.abs(x - b.cx) > b.L + 5) continue;
    d = Math.max(d, b.h * inStratum(b, x, y));
  }
  return mist + d + 0.35 * (1 - smooth(40, 85, y));
}

/** the field: [the rank × RANK_K, 0] */
export const gapsField = (() => {
  const v: number[] = [];
  for (let y = 40; y < 180; y += 2) for (let x = 60; x < 280; x += 2) v.push(strata(x, y));
  v.sort((a, b) => a - b);
  return (x: number, y: number): [number, number] => {
    const d = strata(x, y);
    let lo = 0, hi = v.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (v[m] < d) lo = m + 1;
      else hi = m;
    }
    return [RANK_K * (lo / v.length), 0];
  };
})();

/** the threshold for an opening q (0 shut … 1 gone): where the rank is under 1.5 q a point has begun to open, at
 *  most 1 − smoothstep(1 − 3 q) — at q 0.1 a quarter, 0.17 a half, 0.25 most; all of it by q 1 */
export const gapsAt = (q: number) => -0.3 + 0.75 * Math.min(Math.max(q, 0), 1);

/** how far the strata have drifted (mm, to the left) by t s since they came: with the wind, faster once they part */
export const gapsDrift = (dt: number, dPart: number) => 4.5 * Math.max(0, dt) + 2.2 * Math.max(0, dPart) ** 2;

/** the cloud base the dive comes down out of before the bridge's sheet (painted.ts 'kai'; 云开, the rise's gaps turned
 *  round), on A's screen (mm; a little before the bridge's sheet, over all of it and its mist, so it hides it from
 *  wherever the dive sees it): thicker up the frame, in billows with wisps between — as its rank among the frame's
 *  points, so as it thins it opens from the frame's foot in ragged lanes, holes opening above them */
export const KAI_BOX: Box = { x0: -380, y0: -140, w: 1080, h: 480 };
function kaiDensity(x: number, y: number) {
  const wx = x / 55 + 0.8 * fbm(x / 120, y / 60, 911, 2), wy = y / 30 + 0.5 * fbm(x / 80, y / 40, 912, 2);
  // (thicker up the frame, but not so much that it opens as a line rising: holes open over the crown too — at 0.62 the
  // old plum came up through it cut off at a level line, its top half missing for a quarter of a second)
  return 0.32 * smooth(-40, 230, y) + 0.6 * fbm(wx, wy, 913, 4);
}
export const kaiField = (() => {
  const v: number[] = [];
  for (let y = 0; y < 180; y += 2) for (let x = 0; x < 320; x += 2) v.push(kaiDensity(x, y));
  v.sort((a, b) => a - b);
  return (x: number, y: number): [number, number] => {
    const d = kaiDensity(x, y);
    let lo = 0, hi = v.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (v[m] < d) lo = m + 1;
      else hi = m;
    }
    return [lo / v.length, 0];
  };
})();

/** the threshold for the cloud base's opening q (0 shut … 1 gone): a point opens over 0.3 of the rank */
export const kaiAt = (q: number) => -0.3 + 1.3 * Math.min(Math.max(q, 0), 1);
