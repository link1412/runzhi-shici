// 暴 (the storm the camera rises into, 送春归 … 飞雪迎春到; films/busuanzi-yongmei/docs/shots/v7.md): three banks of storm cloud before the
// cliff — 泼墨 swept up and to the left by the wind, so that the rain and then the snow show against them (以墨衬雪).
// Each bank is a level of one sheet laid out as the cliff's (the 百丈冰 sheet's mm, as REF sees it), over the part of
// it the rise sees: the cards lie nearer than the cliff and the camera rises past them, the near bank sliding by
// fastest and seen largest (its cell the finest).
//
// Painted as a painter throws ink at a storm, wet into wet: each mass's water laid out past its ink, so the ink runs
// soft into the damp round it — thin 淡墨 at its edge, deepening to its core — and into the wet, darker ink dropped
// (破墨), blooming in the cores; here and there an edge dried where the water stopped on dry paper (水渍: crisp, its
// ink gathered at the line). The masses wander as a wash does (the noise's lattice warped both ways: unwarped, its
// contours ran in straight runs and corners — polygons cut out of paper). The near two banks hide nothing: their ink
// lies over what is behind them (积墨), the near one the darkest, the far ones greys (近浓远淡), and the rise parts
// them; the far one hides all of the cliff, a pale grey ground under its masses — the storm's light between them, so
// the frame is never a black hole and the snow has a grey to show on. On 迎春到 the storm cracks where painted.ts says
// (a line down the 百丈冰, as the camera sees it on 迎), then tears out to either side, the thin parts before the
// cores; a bank's ink goes with its mask (painting.wgsl: bodyFrac, inkGoes).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { MO } from '@runzhi/engine/paint/ink';
import type { Box, FramePlan, LevelPlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { bodyOf } from './bingya';
import { fbm, field, streak, type V2 } from '@runzhi/engine/paint/frame/swath';

const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** the wind across the sheet (up and to the left, as on the bridge's: painted.ts WIND) */
const W: V2 = [-1 / Math.hypot(1, 0.5), 0.5 / Math.hypot(1, 0.5)];

export type BaoId = 'baoN' | 'baoM' | 'baoF';

/** the three banks — the near one (the camera passes it as it leaves the tree), the middle, the far one at the
 *  cliff — each its seed; the size of its masses on its sheet (mm along the wind, across it: the near one's broad,
 *  a dark shape across the frame as the climb passes it; the farther ones' smaller, two or three of them across the
 *  frame, the storm's light between them); how dark its cores are (近浓远淡: their ink adds where they cross); the
 *  share of its box its masses' ink covers (the rest the storm's light, or only the banks behind); the part of its
 *  sheet the rise sees (painted.ts's cameras, with a margin) and its cell (the scale it is seen at: ≈ 2 px at 540
 *  lines). `over`: a mass laid where it must be — the middle bank's over the far bridge sheet's 题画 as the rise sees
 *  it going out at the frame's foot (送 → 飞: that sheet lies behind the middle bank, and in a gap of the storm's
 *  light its title was read again): its middle and half-widths on the sheet (mm), how much it thickens the bank.
 *  `sky`: how much the far bank thins along the cliff's skyline (skylineAt) */
export const BAO: Record<BaoId, { seed: number; L: V2; k: number; cover: number; box: Box; cell: number; z: number; over?: { at: V2; r: V2; k: number }; sky?: number }> = {
  // (墨分五色 — the paper's light given back to the storm (sequence.ts expo), the dark the ink's: the near bank
  // 焦墨 in its cores, the middle 浓 to 次, the far one a 淡 ground, its rifts the paper — 天光)
  baoN: { seed: 741, L: [150, 46], k: 1.6, cover: 0.12, box: { x0: 50, y0: 25, w: 240, h: 170 }, cell: 0.15, z: 250 },
  baoM: { seed: 773, L: [210, 70], k: 0.3, cover: 0.32, box: { x0: 35, y0: 0, w: 265, h: 195 }, cell: 0.25, z: 120, over: { at: [211, 48], r: [46, 44], k: 0.3 } },
  baoF: { seed: 776, L: [160, 52], k: 0.22, cover: 0.36, box: { x0: 25, y0: 0, w: 280, h: 195 }, cell: 0.3, z: 40, sky: 0.16 },
};

/** across the wind (up and to the right) */
const N: V2 = [W[1], -W[0]];

/** where the rise sees a bank's point on the far bank's sheet: from the camera on 飞 (painted.ts: cliff.aim(176, 97,
 *  94)), each bank's sheet laid out as REF sees the cliff's (stage.ts Card) — so the nearer banks thin where the far
 *  one's rifts are, and its light comes through all three */
const KS = 2.45, TF = Math.tan((17.5 * Math.PI) / 180), DREF = (KS * 180) / (2 * TF);
const E_FEI = [KS * 16, KS * 82, (94 * KS) / (2 * TF)];
const laid = (z: number) => {
  const s = (DREF - z) / DREF;
  return { o: [-160 * KS * s, KS * 75 + s * (-15 * KS - KS * 75)], m: KS * s };
};
function toFar(z: number, x: number, y: number): V2 {
  const a = laid(z), f = laid(BAO.baoF.z), r = (E_FEI[2] - BAO.baoF.z) / (E_FEI[2] - z);
  const X = E_FEI[0] + (a.o[0] + a.m * x - E_FEI[0]) * r, Y = E_FEI[1] + (a.o[1] + a.m * y - E_FEI[1]) * r;
  return [(X - f.o[0]) / f.m, (Y - f.o[1]) / f.m];
}

/** the storm's light (天光): long rifts along the wind in the far bank (its sheet mm), where they lie across it (along
 *  N), how wide at most (mm) — placed so the rise always has one of them in the frame (its middle crosses N 152 …
 *  173 from 归 to 迎), but below the petal riding right of the middle (its white against the dark, not the light),
 *  broken along their length. Returns the rift itself (the paper) and the
 *  light round it (the ink thinning toward it) */
const RIFTS = [
  { o: 112, w: 3.2 },
  { o: 150, w: 4.2 },
  { o: 203, w: 2.8 },
];
export function riftAt(x: number, y: number): V2 {
  const a = x * W[0] + y * W[1], n = x * N[0] + y * N[1];
  let core = 0, halo = 0;
  RIFTS.forEach((r, i) => {
    const wander = 18 * (fbm(a / 55, 3.1 * i, 940 + i, 2) - 0.5) + 3 * (fbm(a / 9, 1.7 * i, 945 + i, 2) - 0.5);
    const on = smooth(0.36, 0.5, fbm(a / 60, 5.3 * i + 1, 950 + i, 2));
    // (opening and closing along it: here a crack, there a gap of light a cm wide)
    const hw = r.w * (0.25 + 2.2 * smooth(0.35, 0.75, fbm(a / 26, 2.7 * i, 960 + i, 2))) * on;
    const dd = Math.abs(n - r.o - wander);
    core = Math.max(core, on * (1 - smooth(0.3 * hw, hw + 0.4, dd)));
    halo = Math.max(halo, on * (1 - smooth(hw, hw + 14, dd)));
  });
  return [core, halo];
}

/** the near bank: one or two great masses pressed over aslant by the wind (its sheet mm) — each its head (the end the
 *  wind comes from, lower right: there the brush came down dry, its edge hard and broken, 飞白), how far it streams
 *  out behind (up and to the left: there it runs wet into the damp and pulls out into strands), its half width, how
 *  far its middle sags (mm). Laid where the rise sees them (painted.ts: the frame's middle on this sheet goes from
 *  ~(205, 68) on 归 to (185, 101) on 飞 and (172, 120) on 迎, the frame ~90 × 50 mm): the first across the frame
 *  from its right as we come up into the storm, sliding down out of it by 飞; the second over the top on 飞, across
 *  the middle by 迎 */
const NEAR_MASSES: { head: V2; len: number; w: number; bow: number }[] = [
  { head: [246, 49], len: 128, w: 18, bow: 5 },
  { head: [222, 99], len: 104, w: 10.5, bow: 4 },
];

/** how far inside a near mass a point is (mm, < 0 outside) and how hard its edge is there (0 wet … 1 dry) */
function nearAt(x: number, y: number): { d: number; hard: number; u: number; v: number } {
  let best = { d: -1e3, hard: 0, u: 0, v: 0 };
  NEAR_MASSES.forEach((M, i) => {
    const dx = x - M.head[0], dy = y - M.head[1], sd = 741 + 13 * i;
    const s = dx * W[0] + dy * W[1], v = dx * N[0] + dy * N[1];
    const f = Math.min(Math.max(s / M.len, 0), 1);
    // (its middle sagging under the wind, wandering)
    const v0 = -M.bow * Math.sin(Math.PI * f) + 5 * (fbm(s / 40, 0.5, sd, 2) - 0.5);
    const vv = v - v0;
    // (a blunt head; swelling and narrowing along; drawn out thin to its tail)
    const head = s < 1.3 * M.w ? Math.sqrt(Math.max(0, 1 - (1 - Math.max(s, 0) / (1.3 * M.w)) ** 2)) : 1;
    const hw = M.w * head * (0.6 + 0.8 * fbm(s / 26, 1.5, sd + 1, 3)) * (1 - smooth(0.5 * M.len, M.len, s)) ** 0.8;
    let d = s < 0 ? -Math.hypot(s, vv) : hw - Math.abs(vv) - Math.max(0, s - M.len);
    const hard = (1 - smooth(0.1 * M.len, 0.5 * M.len, s)) * (s > -8 ? 1 : 0);
    // (the edge: the dry side's teeth fine, the wet side's wander broad)
    d += hard * (0.8 * (fbm(x / 1.4, y / 1.4, sd + 2, 2) - 0.5) + 5 * (fbm(x / 7, y / 7, sd + 5, 2) - 0.5)) + (1 - hard) * 9 * (fbm(x / 10, y / 10, sd + 3, 3) - 0.5);
    // (the lee: pulled out into strands along the wind, past its tail and off its sides)
    const env = smooth(0.3 * M.len, 0.55 * M.len, s) * (1 - smooth(1.05 * M.len, 1.4 * M.len, s)) * (1 - smooth(1.1 * M.w, 2 * M.w, Math.abs(vv)));
    const str = env > 0 ? 1.7 * (smooth(0.52, 0.72, fbm(s / 22, (vv + 4 * fbm(s / 14, 0.5, sd + 6, 2)) / 0.9, sd + 4, 3)) - 0.45) * env - 20 * (1 - env) : -1e3;
    if (str > d) d = str;
    if (d > best.d) best = { d, hard: str >= d && env > 0 ? 0 : hard, u: s, v };
  });
  return best;
}
const nearDensity = (x: number, y: number) => {
  const { d, hard } = nearAt(x, y);
  return 0.5 + 0.5 * Math.tanh(d / (7 - 6.3 * hard));
};

/** the cliff behind the far bank (its sheet is the 百丈冰's, as REF sees it): its skyline (bingya.ts bodyOf, the
 *  highest y its body covers at x, every mm) — the far bank thins along it (its rifts there) and lays the cliff's
 *  shadow under it, so that through the climb the cliff is there behind the storm, a deeper ink, its edge coming and
 *  going. (Not the ice: its pale line down the middle, thinning the bank over it, read as a pale column the frame's
 *  height round the crack's line before 迎 — a seam in the cloud, not the cliff — and the crack's white is the
 *  reveal) */
const SKY_X0 = -60, SKY_N = 440;
let SKY: Float32Array | null = null;
export function skylineAt(x: number) {
  if (!SKY) {
    const b = bodyOf('night'), v = new Float32Array(SKY_N);
    for (let i = 0; i < SKY_N; i++) {
      let lo = -60, hi = 260;
      if (b(SKY_X0 + i, lo)[0] < 0.5) {
        v[i] = lo;
        continue;
      }
      for (let k = 0; k < 24; k++) {
        const m = (lo + hi) / 2;
        if (b(SKY_X0 + i, m)[0] > 0.5) lo = m;
        else hi = m;
      }
      v[i] = lo;
    }
    SKY = v;
  }
  const u = Math.min(Math.max(x - SKY_X0, 0), SKY_N - 1.001), i = Math.floor(u), f = u - i;
  return SKY[i] * (1 - f) + SKY[i + 1] * f;
}

/** a bank's density at the share s of its box below it (its quantiles, from the density every 2 mm over its box):
 *  the masses' edges, cores and water set by how much of the box they take, whatever the noise's spread */
const quantiles = new Map<BaoId, number[]>();
function quantile(id: BaoId) {
  let v = quantiles.get(id);
  if (!v) {
    const d = baoDensity(id), b = BAO[id].box;
    v = [];
    for (let y = b.y0; y < b.y0 + b.h; y += 2) for (let x = b.x0; x < b.x0 + b.w; x += 2) v.push(d(x, y));
    v.sort((a, c) => a - c);
    quantiles.set(id, v);
  }
  const w = v;
  return (s: number) => w[Math.min(w.length - 1, Math.max(0, Math.round(clamp01(s) * (w.length - 1))))];
}

/** a bank's levels of density (BAO: its cover c): its water's soft edge (from w0, all wet by w1), the line a water
 *  mark stands at (wm), its ink's edge (e), the ink deepening to i1, its cores (破墨: c0 … c1) */
function levelsOf(id: BaoId) {
  // (the near bank's masses are laid, not found in a noise: its levels are its density's own, the edge at 0.5)
  if (id === 'baoN') return { w0: 0.3, w1: 0.45, wm: 0.36, e: 0.5, i1: 0.8, c0: 0.72, c1: 0.97 };
  const Q = quantile(id), c = BAO[id].cover;
  return { w0: Q(1 - c - 0.06), w1: Q(1 - c + 0.02), wm: Q(1 - c - 0.045), e: Q(1 - c), i1: Q(1 - 0.35 * c), c0: Q(1 - 0.5 * c), c1: Q(1 - 0.15 * c) };
}

/** how thick a bank is at a point (about 0.2 … 0.8): its masses long along the wind and broad, wandering; the sweeps
 *  of the brush along the wind inside them; their edges broken */
export function baoDensity(id: BaoId) {
  const { seed, L: [la, lc], over, sky, z } = BAO[id];
  if (id === 'baoN') return nearDensity;
  return (x: number, y: number) => {
    const wu = 0.5 * la * (fbm(x / (0.55 * la), y / (0.9 * lc), seed + 9, 3) - 0.5);
    const wv = 0.6 * lc * (fbm(x / (0.5 * la) + 7.3, y / (0.8 * lc) + 2.1, seed + 10, 3) - 0.5);
    const u = x * W[0] + y * W[1] + wu, v = -x * W[1] + y * W[0] + wv;
    const big = fbm(u / la, v / lc, seed, 3);
    const sweep = fbm(u / (0.35 * la), v / (0.3 * lc), seed + 1, 3);
    const rag = fbm((x + 0.15 * wu) / 9, (y + 0.3 * wv) / 9, seed + 2, 3);
    // (a mass laid where it must be: flat-topped, its edge wandering with the rest)
    const g = over ? over.k * Math.exp(-(((x + 0.3 * wu - over.at[0]) / over.r[0]) ** 4) - ((y + 0.3 * wv - over.at[1]) / over.r[1]) ** 4) : 0;
    // (the far bank thin along the cliff's skyline: its rifts where the cliff's edge shows)
    const k = sky ? -sky * Math.exp(-(((y + 0.4 * wv - skylineAt(x)) / 11) ** 2)) : 0;
    // (the storm's light: each bank thinning where the far one's rifts are, as the rise sees them — so the light comes
    // through all three)
    const [rc, rh] = riftAt(...toFar(z, x, y));
    // (two or three great masses across the frame, not a frame of even blots: the broad shape most of it, the sweeps
    // along the wind in it, hardly any rag)
    return 0.8 * big + 0.16 * sweep + 0.04 * rag + g + k - 0.3 * rh - (z > 100 ? 0.12 : 0.2) * rc;
  };
}

/** how much of a body opens at once (painting.wgsl's bodyFrac: the band of its value about the threshold): a bank
 *  torn along a line, but its edge wet cloud pulled apart — thinning over several mm, not cut out of paper (at 0.025
 *  the rift's edge was a hard line round a hole) */
export const BAO_BAND = 0.1;
/** each bank's band: the far one's (its rift shows the cliff) soft; the near ones' (they only take their ink as they
 *  open) narrower — with the far one's, on 迎 their thinning ink left a pale column round the crack */
export const baoBand = (id: BaoId) => (id === 'baoF' ? BAO_BAND : 0.05);

/** a bank's mask (its card's body: the far one's hides the cliff, the near ones' only takes their ink as they open):
 *  BAO_BAND … 1 by when the storm opens it (`order`, 0 first … 1 last: painted.ts's rift). Along the crack itself
 *  the order alone (a clean line, opening all along at once); out from it the thin parts go before the cores. The
 *  density's rank is among the points the rise sees */
export function baoField(id: BaoId, order: (x: number, y: number) => number) {
  const d = baoDensity(id), v: number[] = [];
  for (let y = 0; y < 240; y += 2) for (let x = 40; x < 300; x += 2) v.push(d(x, y));
  v.sort((a, b) => a - b);
  const rank = (q: number) => {
    let lo = 0, hi = v.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (v[m] < q) lo = m + 1;
      else hi = m;
    }
    return lo / v.length;
  };
  const { seed } = BAO[id], B = baoBand(id);
  return (x: number, y: number): [number, number] => {
    const o = order(x, y), w = smooth(0.03, 0.15, o);
    // (off the crack the front fingered along the tear, out to either side: strands drawn across the rift; the
    // cores, last to go, and a few scraps besides left behind it as broken cloud. The crack's own line a little ahead
    // of what is round it: on 迎 a blade with the cloud thinning soft to either side, not a slot)
    const strand = 0.14 * (fbm(x / 70, y / 3.2, 881, 3) - 0.5) + 0.05 * (fbm(x / 14, y / 1.6, 882, 2) - 0.5);
    const scraps = 0.2 * smooth(0.6, 0.78, fbm(x / 16, y / 7, seed + 883, 3));
    const X = 0.7 * o + 0.06 * smooth(0.01, 0.03, o) + (0.25 * rank(d(x, y)) + strand + scraps) * w;
    // (and on the far bank the cliff behind it, under its skyline: what a flash behind the storm does not light
    // through — painting.wgsl, the bolt — so for a moment the cliff's outline stands dark in the white)
    return [B + (1 - B) * clamp01(X), id === 'baoF' ? smooth(skylineAt(x) + 2, skylineAt(x) - 6, y) : 0];
  };
}

/** the body's threshold for the storm's opening q (0 shut … 1 gone: painting.wgsl's bodyFrac shuts a value over
 *  th + BAO_BAND, opens one under th). Shut all over until the storm starts to open (q at its first, 0.02: the crack's
 *  line, at BAO_BAND, was a fifth open all through the climb, the ice behind showing through it in specks); from it
 *  what is wholly open is what was with a band of 0.025 (the order q − 0.025 by 0.045), the band's soft edge out past
 *  it */
export const baoAt = (q: number, B = BAO_BAND) => {
  const s = smooth(0.02, 0.045, q), X = (q - 0.025 * (1 - s) - 0.025) / 0.975;
  return -0.01 + (B + (1 - B) * X + 0.01) * s;
};

/** a mass's water (0 … 1, as far out as it reaches): soft, going out into the damp past its ink (over a band of the
 *  density) — but here and there, where its edge dried with a water mark, the water out a little farther, standing
 *  to a crisp edge (a hair's band, broken a little), its pale ink run out to it. The mark's line follows the mass's
 *  broad shape (the density smoothed over a few mm), not its ragged fringe: on the fringe's specks it stood in rings */
/** where a mass's edge dried to a water mark (0 … 1): about half of them (soft all round, a mass read as a blur, not
 *  ink and water) */
const hardOf = (id: BaoId, x: number, y: number) => smooth(0.48, 0.56, fbm(x / 70, y / 50, BAO[id].seed + 11, 2));

/** the water mark's line: the density smoothed over a few mm (its broad shape), a little broken, and the band's half
 *  width about lv.wm */
function markQ(id: BaoId, d: (x: number, y: number) => number, x: number, y: number, q: number, lv: ReturnType<typeof levelsOf>) {
  const r = 4, qs = (2 * q + d(x + r, y) + d(x - r, y) + d(x, y + r) + d(x, y - r)) / 6;
  const h = 0.12 * (lv.w1 - lv.w0);
  return { qn: qs + 0.6 * h * (fbm(x / 2.5, y / 2.5, BAO[id].seed + 8, 2) - 0.5), h };
}

function wetOf(id: BaoId, d: (x: number, y: number) => number, x: number, y: number, q: number, lv: ReturnType<typeof levelsOf>) {
  const hard = hardOf(id, x, y);
  const soft = smooth(lv.w0, lv.w1, q);
  if (hard <= 0) return soft;
  const { qn, h } = markQ(id, d, x, y, q, lv);
  return Math.max(soft, 0.75 * smooth(lv.wm - h, lv.wm + h, qn) * hard);
}

/** the line a water mark dries to (0 … 1): just inside its edge, a few times the edge's own width */
function rimOf(id: BaoId, d: (x: number, y: number) => number, x: number, y: number, lv: ReturnType<typeof levelsOf>) {
  const hard = hardOf(id, x, y);
  if (hard <= 0) return 0;
  const { qn, h } = markQ(id, d, x, y, d(x, y), lv);
  return hard * smooth(lv.wm - 1.5 * h, lv.wm + 0.2 * h, qn) * (1 - smooth(lv.wm + h, lv.wm + 3.5 * h, qn));
}

export function baoPlan(): FramePlan {
  const levels: LevelPlan[] = (Object.keys(BAO) as BaoId[]).map((id) => {
    const { seed, k, box, cell, L } = BAO[id], d = baoDensity(id), lv = levelsOf(id);
    // the brush comes from the right, as the wind does
    const from = (x: number, y: number, t0: number) => t0 + (box.x0 + box.w - x) / 260 + 0.1 * fbm(x / 30, y / 30, seed + 5, 2);
    // (the far bank's grey ground first, let dry: its masses laid over it)
    const t0 = id === 'baoF' ? 6 : 0.3;
    // (破墨: where the dark goes — the cores, in patches along the wind)
    const core = (x: number, y: number) => {
      const q = d(x, y), u = x * W[0] + y * W[1], v = -x * W[1] + y * W[0];
      return smooth(lv.c0, lv.c1, q) * smooth(0.4, 0.6, fbm(u / (0.18 * L[0]), v / (0.3 * L[1]), seed + 6, 3));
    };
    // the near bank's masses: their water laid past their ink on the lee (wet: the ink runs out into it, soft), hardly
    // at all at the head (dry: the brush's hairs broken along the wind, the paper between them — 飞白)
    const nearLay = (m: Float32Array, g: Parameters<WashPlan['lay']>[1]) =>
      field(m, g, {
        sat: (x, y) => {
          const a = nearAt(x, y), dry = streak(a.u, a.v, 0.62 * a.hard * (1 - smooth(0.4, 3.5, a.d)), seed + 30);
          return smooth(-0.5, 1, a.d + 4.5 - 4.1 * a.hard) * (0.85 - 0.45 * a.hard) * (0.1 + 0.9 * dry);
        },
        ink: (x, y) => {
          const a = nearAt(x, y), q = 0.5 + 0.5 * Math.tanh(a.d / (7 - 6.3 * a.hard));
          const dry = streak(a.u, a.v, 0.62 * a.hard * (1 - smooth(0.4, 3.5, a.d)), seed + 30);
          const n = 1 + 0.3 * (fbm(x / 16, y / 11, seed + 4, 3) - 0.5);
          return ink('浓', k * (0.08 * smooth(-0.3, 0.6, a.d) + 0.6 * smooth(0.5, 0.8, q)) * n * dry);
        },
        t: (x, y) => from(x, y, t0),
      });
    const washes: WashPlan[] = [
      {
        id: `${id}-di`, t0,
        lay: id === 'baoN' ? nearLay : (m, g) =>
          field(m, g, {
            // the mass's water to past its ink, wetter in its core
            sat: (x, y) => {
              const q = d(x, y);
              return wetOf(id, d, x, y, q, lv) * (0.6 + 0.3 * smooth(lv.e, lv.i1, q));
            },
            // its ink 淡 at the edge (the water past it carrying a breath of it), deepening inward (the farther banks
            // wandering more in their tone); where the edge dries to a water mark, more in the water out to it, and
            // more of it fine — the fine ink goes with the water to where it stops and dries there in a line
            ink: (x, y) => {
              const q = d(x, y), n = 1 + 0.5 * (fbm(x / 16, y / 11, seed + 4, 3) - 0.5);
              const hk = hardOf(id, x, y) * (1 - smooth(lv.e, lv.i1, q)), a = k * (0.07 + 0.6 * smooth(lv.e, lv.i1, q) + 0.08 * hk) * n;
              return [MO['浓'].inkC * a, MO['浓'].inkF * a * (1 + 2 * hk)];
            },
            t: (x, y) => from(x, y, t0),
          }),
      },
      {
        // 破墨: the dark dropped into the cores while they are wet (let go into the wash's water, not brought up to a
        // wetness it already has: so it runs and blooms in them)
        id: `${id}-po`, t0: t0 + 1.3, pour: true,
        lay: (m, g) =>
          field(m, g, {
            sat: (x, y) => 0.22 * core(x, y),
            ink: (x, y) => ink('浓', k * 1.4 * core(x, y)),
            t: (x, y) => from(x, y, t0 + 1.3),
          }),
      },
    ];
    if (id === 'baoF')
      washes.unshift(
        {
          // (the storm's light between the masses: a pale ground, paler and darker in broad drifts)
          id: 'baoF-ground', t0: 0.3,
          lay: (m, g) =>
            field(m, g, {
              // (the storm's dark ground, a 淡墨 deepening in broad drifts — no longer pale all over: its light is in
              // the rifts, the paper left there, the ink thinning toward them)
              sat: () => 0.5,
              ink: (x, y) => {
                const [rc, rh] = riftAt(x, y);
                return ink('浓', 0.05 * (0.5 + 1.0 * fbm(x / 50, y / 32, seed + 3, 3)) * (1 - 0.3 * rh) * (1 - rc));
              },
              t: (x, y) => from(x, y, 0.3),
            }),
        },
        {
          // 崖影: the cliff behind the storm — a deeper ink under its skyline, laid into the damp ground (its edge soft
          // and wandering, the ink uneven), going into the storm a few cm down (its outline, not the whole cliff); the
          // masses go over it, so it comes and goes in their rifts
          // (let go into the ground's water: brought up to a wetness the ground already had, it gave nothing)
          id: 'baoF-ya', t0: 1.2, pour: true,
          lay: (m, g) =>
            field(m, g, {
              sat: (x, y) => {
                const sy = skylineAt(x), yy = y + 4 * (fbm(x / 9, y / 6, seed + 22, 2) - 0.5);
                return 0.25 * smooth(sy + 3, sy - 5, yy) * smooth(sy - 60, sy - 18, yy + 10 * (fbm(x / 30, y / 20, seed + 23, 2) - 0.5));
              },
              ink: (x, y) => ink('浓', 0.3 * (0.6 + 0.8 * fbm(x / 40, y / 26, seed + 21, 3))),
              t: (x, y) => from(x, y, 1.2),
            }),
        },
      );
    // 水渍: where an edge dried to a water mark, the ink the water carried out gathered in a line along it — let go
    // into it as the sheet dries (so it stays a line), half as much again as the pale edge has (more, a dark wire
    // through the cloud: cracks in plaster, not water)
    // (not on the near bank: its hard edge is the dry brush's at its head)
    if (id !== 'baoN') washes.push({
      id: `${id}-zi`, t0: t0 + 3.6, pour: true,
      lay: (m, g) =>
        field(m, g, {
          sat: (x, y) => 0.025 * rimOf(id, d, x, y, lv),
          ink: () => ink('浓', k * 2.2),
          t: (x, y) => from(x, y, t0 + 3.6),
        }),
    });
    return { id, box, cell, start: 0, strokes: [], dry: { start: 3, ramp: 2 }, end: t0 + 7, washes };
  });
  return { id: 'bao', label: '暴', caption: '暴:三层泼墨的暴云,湿接湿——水铺得比墨远,边上淡墨洇开、往里渐浓,湿里破墨更深;约一半的边干成水渍(清楚、墨聚在线上);近浓远淡,近两层的墨叠在后面(积墨),远层先铺一层淡灰底(云间的光),底上一片崖影(崖顶的轮廓),远层的云在崖的轮廓处薄、留出云缝', sheet: { w: 320, h: 180 }, dur: 13, levels };
}
