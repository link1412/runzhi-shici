// What flies, and when (films/busuanzi-yongmei/docs/shots/v5.md §5 谁在飞、什么时候): the marks and the snow the flights layer draws
// (flights.ts) at film time t, as pure functions of t — the petals' tracks are flown once (flight.ts, the
// Andersen–Pesavento–Wang plate) from the cues and the camera's path, and played back.
//
//   the petal     2.9 → ~17: one petal of the flower at the long limb's tip leaves it on 梅 and falls, fluttering,
//                 toward the water and toward us — nearly four seconds of it, the rest after the title; hangs a
//                 finger over its reflection (the gust's front already holding it up) until 风 lifts it
//   陆游's petals  风 → ~17: eighty-one, five from each open flower and two from each half-open one, torn off as the
//                 wind's front takes their flower off the paper (painted.ts); carried up with the camera in one
//                 swirling stream, drifting away from it, smaller, into the snow
//   the rain      0 → 飞: the flights layer's own — the dusk's steady rain aslant, in curtains; 风's gust drives it
//                 across, harder; rings on the water where it goes in while the camera is down at it; gone into
//                 the snow on 飞
//   the snow      from 飞: the flights layer's own (its clock stops on 冰 and goes again on 俏, in a wave out from the
//                 plum); the frame's subject kept clear
//   the nine      俏: a flake hanging over each of the nine flowers drops onto it as the front along the branch opens
//                 it (painted.ts)
//   the red       待 → 时: two dozen red petals off the nine flowers (the flowers stay), down the cliff behind the
//                 light's edge, each gone into the paper where its bloom of red comes (泼彩, films/busuanzi-yongmei/src/paintings/pocai.ts)
//   她            in the dive's white one red petal comes down across the frame toward where the old plum will be
//   笑            her last buds open on the old plum; a breath of air lets a few petals go, drifting slowly off to
//                 the right over the water
//
// The world is the stage's (m; stage.ts). A plate is flown at its own size (12 mm) in a wind given at that size and
// laid into the world scaled by its card's: a petal is as big as the painted ones on its sheet.

import { ease } from '@runzhi/engine/core/curves';
import type { Film } from '@runzhi/engine/film/film';
import { fly, preset, type Track, type V3 } from './flight';
import type { Mark, Rain, Snow } from './flights';
import { RAIN, SNOW, snowClock } from './flights';
import { K, type Card, type Eye } from './stage';

type V2 = [number, number];

/** the flight model's plate (m) */
const PLATE = 0.012;
/** a flake of the plum's snow, on its sheet (mm) */
const TOP_FLAKE = 1.6;
/** a red petal (m): small sparks on the whole cliff */
const RED = 2.2;
/** the petal's own clock as it falls (× real time): the four seconds of the rest after the title seen as in slow
 *  motion, each turn of its flutter read (at 1 its plate swung at some 2 Hz) */
const FALL_RATE = 0.6;
/** 她: her petal's 胭脂 run into the paper from where the petal is — when (s from 她): it starts, it has run as far
 *  as it will, the morning begins to come through it, it is gone; how far it runs (frame heights: a part of the frame,
 *  not all of it — run out past the corners it was the whole frame gone an even pink, a lens fogged); its pigment
 *  where it came down (thinner out from there: flights.wgsl fs_bloom; at 0.18 it read as pink, a sweet) */
const HER_BLOOM = { at: [-0.84, -0.5, -0.5, -0.05], reach: 0.5, amount: 0.42 };
/** 笑's breath of air through the old plum: when its first petal goes (s after 笑) and how far apart the rest, how long
 *  each is seen (s), its drift across the sheet and down it (mm/s), a petal's length on the tree's sheet (mm) */
const SMILE = { from: 0.35, every: 0.5, life: 4, v: 11, fall: 4, size: 4.8 };
/** ... and the buds opening on it: when (s after 笑: the first on the word, the second a breath after), over how long
 *  (s), a petal's length (× its flower's size), how far its petals lean in toward us closed and how far open (deg from
 *  the sheet's plane), its size closed (× open, along its petals' lean) */
const OPEN = { at: [-0.15, 0.45], dur: 0.9, petal: 0.46, closed: 72, open: 10, bud: 0.6 };

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** a direction turned about the x axis by r (rad), its top toward the camera (+z): seen from above by r */
const up = (d: V3, r: number): V3 => [d[0], d[1] * Math.cos(r) - d[2] * Math.sin(r), d[1] * Math.sin(r) + d[2] * Math.cos(r)];

/** a seeded hash in 0 … 1 */
/** the gust's ribbon over the tree (stream): a point on its line (the bridge's sheet, mm), its direction there (up
 *  and to the left), how it bends up as it goes (1/m), how fast along it (m/s), its half-width (m: its core about a
 *  sixth of the frame), how hard a petal is drawn to its place in it (1/s) */
const RIBBON = { at: [105, 100] as [number, number], dir: [-0.87, 0.49] as [number, number], bend: 0.006, v: 85, half: 13, pull: 5 };
/** 飞雪 (snow(), flights.ts Snow.storm): the gust's wind on the snow (focus distances a second, x right, y up: left
 *  and a little down while the camera climbs up and to the left, so on the screen the flakes go left and down at
 *  ~25°, none coming at us); its curtains' direction in the world (along the flakes' way past the camera), how drawn
 *  out and how deep, their scale (× focus: a few across the frame); how far it is drawn (× focus: the far flakes
 *  fine and many, the curtains showing in them); the share of the flakes let come near; the share of a flake's powder
 *  its tail takes, how drawn out its head is at most; the exposure the tail shows (s: a dot with a short tail, 弹粉) */
const STORM_SNOW = {
  // (up and to the left with the wind, past the climbing camera — aslant on the screen, not level lines; less of
  // each flake in its tail, more of them let come near: big soft ones before small firm ones)
  wind: [-0.36, 0.2] as V2, sweep: [-0.85, 0.32] as V2, curtain: [-0.93, 0.36] as V2, stretch: 4, deep: 6, clump: 0.2, far: 2.2, near: 0.55,
  streak: 0.3, elong: 1.25, exposure: 0.022,
};
/** the snow's exposure out of the storm (s; flights.ts SNOW.exposure is the petals') */
const SNOW_EXPOSURE = 0.05;
/** the river the gust brings (风): petals off the trees upwind, out of the frame to the lower right, carried in along
 *  the ribbon through the tree as it is torn — how many, when they set out (s after 风 … before 送), how far upstream
 *  along the ribbon (m), how far nearer the camera than the tree (m), their size (× the petal's, the smallest bits) */
const RIVER = { n: 40, t: [0.45, -0.1] as [number, number], up: [30, 80] as [number, number], near: 34, size: [1.4, 4.2] as [number, number] };
/** what a flower torn off gives (whole petals, bits): open, half open (none from a bud) */
const TORN = { open: [4, 3] as V2, half: [2, 1] as V2 };
/** the torn and the river go off ahead of us as we rise (s after 送: from, gone) — the swarm takes over */
const TORN_GO: V2 = [0.1, 0.7];
/** the swarm the gust carries up with us through the storm (送 → 雪): a few dozen petals on the screen at once, not
 *  hundreds — in streams along the wind, up and to the left, each stream in gusts with the dark between them; at
 *  three depths: a few near the lens (large, soft: 洇), most in the middle (each its shape, tumbling at its own pace:
 *  edge on, a crescent), the rest far (fine dots); their powder and size their own. Laid on the screen (frame heights
 *  from the centre, y up) and at a distance before the camera (m), as the petal's ride is; their flight gives only
 *  their turning. `dir` the wind on the screen; each stream its offset across it (frame heights, + up and to the
 *  right), half width, its gusts' pitch and length along it (frame heights); each depth how many, how far (m), how
 *  big (× the petal), how soft, its powder, its share of each stream (the far ones spread wider); `v` how fast the
 *  wind carries them across the camera's plane (m/s); when they come (s after 送) and go into the snow (飞 … 雪) */
const SWARM = {
  dir: [-0.86, 0.51] as V2,
  streams: [
    { off: 0.3, half: 0.06, pitch: 0.95, len: 0.38 },
    { off: 0.0, half: 0.085, pitch: 1.2, len: 0.5 },
    { off: -0.33, half: 0.065, pitch: 1.05, len: 0.34 },
  ],
  tiers: [
    // (the near ones fainter, the middle ones a little: the petal two metres off the brightest white in the storm)
    { n: 6, d: [2.4, 4.6] as V2, size: [0.9, 1.3] as V2, soft: [0.6, 1] as V2, amount: [0.28, 0.42] as V2, spread: 1.6 },
    { n: 30, d: [7, 15] as V2, size: [0.8, 1.5] as V2, soft: [0, 0] as V2, amount: [0.5, 0.8] as V2, spread: 1 },
    { n: 36, d: [26, 70] as V2, size: [0.8, 1.4] as V2, soft: [0, 0] as V2, amount: [0.4, 0.7] as V2, spread: 2.2 },
  ],
  v: 4.2,
  from: -0.15,
  // (from 归 the year goes on in the wind: the spring's petals off ahead of us as the leaves come — YEAR)
  gone: [0.5, 1.5] as V2,
};
/** the year in the wind (风雨送春归，飞雪迎春到): after the spring's petals the gusts bring leaves, each gust a batch of
 *  its own season — spring's 汁绿, summer's deeper green, 藤黄 and 赭石, autumn's crimson — so the year turns a gust at a
 *  time, never the whole frame at once; on 飞 they sweep off with the snow and are gone on 雪. The gusts: the first
 *  (s from 归) and the last (s from 飞), how many. Each depth: leaves a gust (on average), a leaf's length on the screen
 *  (px at 540 lines), how fast it goes across (frame heights a second), how far before the camera (m), how soft (洇),
 *  how much its pace and its turning are its own. A few near and large (one or two at a time: the ones read), more in
 *  the middle, the far ones small and many — never a rain of them. Each gust's way on the screen the wind's (SWARM.dir)
 *  turned by up to ±spread (rad); on 飞 the sweep carries them off faster (× 1 + sweep); gone over `gone` (s from 雪) */
const YEAR = {
  from: -0.15,
  to: 0.35,
  n: 7,
  tiers: [
    { n: 0.65, px: [95, 150] as V2, v: [1.5, 2.0] as V2, d: [1.7, 2.6] as V2, soft: 0.3, rate: [0.4, 0.65] as V2 },
    { n: 1.4, px: [34, 60] as V2, v: [0.95, 1.35] as V2, d: [4.5, 8] as V2, soft: 0, rate: [0.55, 0.9] as V2 },
    { n: 4, px: [9, 18] as V2, v: [0.5, 0.8] as V2, d: [16, 40] as V2, soft: 0, rate: [0.7, 1.1] as V2 },
  ],
  spread: 0.4,
  sweep: 1.6,
  gone: [-0.1, 0.4] as V2,
};
const fract = (x: number) => x - Math.floor(x);
const hash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

/** the petal's fall (the camera follows it, so it is flown before the camera is laid: painted.ts): off the tip's flower
 *  F on 梅, fluttering down and toward us to H, a finger over the water, on 月; there it hangs, sinking toward its own
 *  reflection — the gap between them closing to a hair — until 风. `size` its length (m), laid in at k (m a model m) */
export interface HeroSpec {
  F: V3;
  H: V3;
  size: number;
  t梅: number;
  tHang: number;
  t风: number;
  /** how far it sinks while it hangs (m) */
  sink: number;
  /** its track runs to here (its turning is used as it rides the wind after 风) */
  tEnd: number;
}

export interface Hero {
  spec: HeroSpec;
  track: Track;
  k: number;
  /** the water's height under it (m) */
  water: number;
  /** where it is (world m), from 梅 to 风 */
  pos: (t: number) => V3;
  /** where it is, smoothed (±0.35 s): what the operator follows */
  calm: (t: number) => V3;
  /** how it lies (its plate's normal and axis), from 梅 on */
  pose: (t: number) => { n: V3; a: V3 };
}

const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

export function heroFall(h: HeroSpec): Hero {
  const k = h.size / PLATE;
  // its own clock on the track: the flutter slowed as it falls (FALL_RATE); slowed to a rocking as it hangs (its
  // plate flutters at some 2 Hz, which at this size is a jumping); a little faster again on the wind
  const rate = (t: number) => FALL_RATE - (FALL_RATE - 0.25) * smooth(h.tHang - 0.5, h.tHang + 0.3, t) + 0.35 * smooth(h.t风, h.t风 + 0.3, t);
  const DT = 1 / 240, n = Math.ceil((h.tEnd - h.t梅) / DT) + 2, clock = new Float64Array(n);
  for (let i = 1; i < n; i++) clock[i] = clock[i - 1] + DT * rate(h.t梅 + (i - 0.5) * DT);
  const clockAt = (t: number) => {
    const x = Math.min(Math.max((t - h.t梅) / DT, 0), n - 1.001), i = Math.floor(x);
    return clock[i] + (clock[i + 1] - clock[i]) * (x - i);
  };
  // (the fall on its own clock)
  const fall = clockAt(h.tHang);
  // the mean drift that brings it there (model m/s), so the wind carries it rather than a correction
  const mean = scale([h.H[0] - h.F[0], h.H[1] - h.F[1], h.H[2] - h.F[2]], 1 / (k * fall));
  const wind = (_p: V3, tau: number): V3 => {
    const hang = smooth(fall - 0.35, fall + 0.25, tau);
    // falling: the drift down and toward us with a slow sway across; hanging (and after 风, riding the gust): held
    // up, turning where it is
    const sway = 0.035 * Math.sin(2 * Math.PI * 0.32 * tau) + 0.01 * Math.sin(2 * Math.PI * 0.9 * tau + 1);
    const falling: V3 = [mean[0] + sway, mean[1] + 0.03, mean[2]];
    const holding: V3 = [0.004 * Math.sin(2 * Math.PI * 0.4 * tau), 0.03 * (1 + 0.15 * Math.sin(2 * Math.PI * 0.7 * tau)), 0];
    return mix(falling, holding, hang);
  };
  const track = fly(preset('flutter', 7), { t: 0, p: [0, 0, 0] }, h.tEnd - h.t梅, wind, 91);
  const tau = (t: number) => Math.min(clockAt(t), track.t1);
  // (what the flight leaves of the way to H, drifted in over the fall; then, as it comes to hang, a slow hover in
  // place of the flutter, sinking — slow and then less slow — toward its reflection)
  const at = track.at(tau(h.tHang)).p;
  const miss: V3 = [h.H[0] - (h.F[0] + k * at[0]), h.H[1] - (h.F[1] + k * at[1]), h.H[2] - (h.F[2] + k * at[2])];
  const water = h.H[1] - 1.8 * h.size;
  const pos = (t: number): V3 => {
    const q = track.at(tau(t)).p;
    const flown = add(add(h.F, scale(q, k)), scale(miss, ease.inOutSine(clamp01((t - h.t梅) / (h.tHang - h.t梅)))));
    const s = t - h.tHang, u = clamp01(s / (h.t风 - h.tHang)), z = h.size;
    const sink = h.sink * (0.45 * u + 0.55 * u * u);
    const hover: V3 = add(h.H, [0.07 * z * Math.sin(2 * Math.PI * 0.27 * s + 0.4), 0.05 * z * Math.sin(2 * Math.PI * 0.43 * s) - sink, 0.04 * z * Math.sin(2 * Math.PI * 0.19 * s + 2)]);
    return mix(flown, hover, smooth(h.tHang - 0.6, h.tHang + 0.2, t));
  };
  const W = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i): [number, number] => [i * 0.0875, 1 + Math.cos((Math.PI * i) / 5)]);
  const wSum = W.reduce((a, [, w]) => a + w, 0);
  const calm = (t: number): V3 => W.reduce((acc, [dt, w]) => add(acc, scale(pos(t + dt), w / wSum)), [0, 0, 0] as V3);
  // hanging, it lies on the air over the water as a petal lies on it: its face up and a little to us, so it is seen
  // flattened (about two thirds), its length across the screen — claw to one side, the notched edge to the other —
  // turning slowly a little either way and rocking. (Left to the flutter's own way round, it hung with its length
  // toward us, foreshortened to its width: a round white disc)
  const flat: V3 = unit([0.05, 0.75, 0.66]);
  const pose = (t: number) => {
    const q = track.at(tau(t)), w = 0.9 * smooth(h.tHang - 0.7, h.tHang + 0.2, t) * (1 - smooth(h.t风, h.t风 + 0.3, t));
    const rock: V3 = [0.06 * Math.sin(2 * Math.PI * 0.31 * t), 0.04 * Math.sin(2 * Math.PI * 0.23 * t + 1), 0];
    const nn = unit(mix(q.n ?? [0, 0, 1], add(flat, rock), w));
    const ph = 0.3 * Math.sin(2 * Math.PI * 0.11 * (t - h.tHang)) - 0.15, along: V3 = [-Math.cos(ph), 0.12, Math.sin(ph)];
    const a0 = unit(mix(q.a ?? [0, 1, 0], along, w)), d = a0[0] * nn[0] + a0[1] * nn[1] + a0[2] * nn[2];
    return { n: nn, a: unit([a0[0] - d * nn[0], a0[1] - d * nn[1], a0[2] - d * nn[2]]) };
  };
  return { spec: h, track, k, water, pos, calm, pose };
}

/** what the choreography is told of the stage */
export interface Stage {
  film: Film;
  cam: (t: number) => Eye;
  /** the bridge's card and its flowers (sheet mm, each with how open it is), the wind's front over them: when it
   *  takes a flower off the paper */
  dq: Card;
  luFlowers: { at: V2; open: number }[];
  tornAt: (at: V2) => number;
  /** the petal, flown (heroFall) */
  hero: Hero;
  /** the plum's card, its nine flowers (sheet mm) and when the front along the branch opens each */
  top: Card;
  nine: V2[];
  opensAt: (at: V2) => number;
  /** the moon's line: the plum (world m) */
  plum: V3;
  /** where the red petals go into the paper (the 百丈冰 sheet's mm) and when: each the heart of a bloom of the colour
   *  (films/busuanzi-yongmei/src/paintings/pocai.ts) */
  red: { x: number; y: number; t: number }[];
  /** where the morning's gust (笑) takes a petal from (the bridge's sheet mm), and whether it is a thicket's (red);
   *  the near sheet's card (the old plum's), if not the bridge's */
  smile: { at: V2; red: boolean }[];
  /** the buds that open on 笑 (the near sheet's mm) and the size of the flower each opens to (mm) */
  opening?: { at: V2; size: number }[];
  near?: Card;
  /** the title's paper on the screen (the screen's sheet mm, y up) at t as eye e sees it, or null: the rain is kept
   *  mostly off it, as the painted rain is */
  title?: (t: number, e: Eye) => { x: number; y: number; rx: number; ry: number } | null;
}

/** a petal (or a flake) in flight: when it shows, its track (flown from its start, model m and s; none: it hangs
 *  still), where that is laid in the world and how much bigger, its mark's look */
interface Flight {
  t0: number;
  t1: number;
  track: Track | null;
  origin: V3;
  k: number;
  size: number;
  family: Mark['family'];
  seed: number;
  /** extra: a drift added in the world (m, linear over [t0, t0 + d.over]) to land where it must */
  drift?: { by: V3; over: number };
  reflect?: (t: number) => Mark['reflect'];
  fade?: [number, number];
  /** extra: its plate seen from above by this much (rad) at t — the water and the bank are painted as seen from above
   *  (a plate falling flat, seen level, is only its edge) */
  tilt?: (t: number) => number;
  /** or where it is (world m) and how it moves (m/s, for its streak), given outright; its track gives only its turning */
  pos?: (t: number) => V3;
  vel?: (t: number) => V3;
  /** riding with the camera (from when it is not null): where it is on the screen at t — frame heights from the
   *  centre, right and up — and how far before the camera (m). marks() lays it before the eye it is given, each
   *  sub-frame's own, so that it rides with the camera through the shutter (laid at the frame's time before a moving
   *  camera, it was drawn once a sub-frame, a few copies in a row: a ladder); `pos` is then where that is at the
   *  frame's own eye (its streak, how it moves past the camera, from `vel`) */
  rel?: (t: number) => V3 | null;
  /** how much it softens near the camera (Mark.soft) */
  soft?: number;
  /** its streak (its velocity as drawn) shortened to this share: a petal in the gust's torrent still a petal */
  streak?: number;
  /** or how it lies, given outright (its track then unused) */
  pose?: (t: number) => { n: V3; a: V3 };
  /** how cupped it is (Mark.cup) */
  cup?: number;
  /** its powder (× the fade) */
  amount?: number;
  /** extra: it comes in over this (s) */
  fadeIn?: [number, number];
  /** a white petal's form drawn out at t (Mark.form) */
  form?: (t: number) => number;
  /** a leaf's year (Mark.leaf) */
  leaf?: number;
}

export class Choreo {
  private flights: Flight[] = [];
  /** 她's petal on the screen (frame heights from the centre, m before the camera) */
  private herRel: ((t: number) => [number, number, number]) | null = null;
  private snowSpec: { clock: (t: number) => number; from: number };
  /** the camera's velocity (m/s), tabulated (the wind follows it; the flight calls the wind some 10⁵ times a petal) */
  private vcam: { t0: number; dt: number; v: Float64Array };

  constructor(private s: Stage) {
    const film = s.film, c = (r: string, o = 0) => film.cues.t(r, o), hit = (r: string) => c(`${r}!`, -1 / film.fps);
    this.snowSpec = snowClock({ freeze: hit('冰'), restart: hit('枝[俏]'), ease: 0.3 });
    this.vcam = Choreo.velocities(s.cam, 0, film.duration);

    // ---- the petal: off the tip's flower on 梅; down toward the water and toward us; hanging, sinking toward its
    // reflection; on 风 snatched up — and then, as the camera is blown back and climbs with the gust, it comes to us
    // and rides up with us in the foreground (the world falling away behind it) until 迎春到, when it goes on ahead
    // toward the cliff's top and is lost in the snow
    const H0 = s.hero, { t梅, tHang, t风 } = H0.spec, petal = H0.spec.size, kDq = H0.k;
    const gusts = this.stream(t风, kDq);
    const P风 = H0.pos(t风);
    // snatched: on 风 the gust takes it up and to the left out of the frame in a fifth of a second (a streak); it is
    // carried round over the top of the frame while the camera is blown back, and comes back in from the upper right
    // (TIN) as we rise into the storm, small, settling into its place beside the frame's centre two metres in front of
    // us (at nine it was a speck); it rides there up through the storm, wandering — the white the storm's dark is there
    // for, its one subject (it came back only on 飞, for a second: four seconds of storm with nothing in it) — until
    // 迎春到, when it goes on ahead. All on the screen: where it is (frame heights from the centre) and how far in front of the camera (m)
    const E风 = s.cam(t风), k风 = 2 * Math.tan(E风.fov / 2), D风 = E风.z - P风[2];
    const s风: V2 = [((P风[0] - E风.x) / D风 - E风.ax) / k风, ((P风[1] - E风.y) / D风 - E风.ay) / k风];
    const OUT = 0.24, TIN = c('送[春]', 0.6) - t风, SETTLE = 0.8, X: V2 = [-1.0, 0.7], Y: V2 = [1.02, 0.6], DY = 12;
    const tR0 = c('迎'), tR1 = c('迎春[到]', 0.3);
    // (once in, the gusts carry it — not pinned beside the frame's middle for three seconds: in near on the right a
    // beat, to read it; pushed away up and to the left with the leaves' gust; 飞's sweep takes it round the left side
    // and pulls it near, large, low on the left; back across toward the middle by 迎. Frame heights from the centre,
    // m before the camera, through which it goes on a Catmull–Rom curve (its distance in log))
    const tA = t风 + TIN;
    const RIDE: [number, number, number, number][] = [
      [tA - 0.5, 1.6, 0.85, 20], [tA, Y[0], Y[1], DY], [tA + 0.55, 0.45, 0.2, 3.4], [tA + 1.0, 0.2, 0.04, 2.1],
      [c('飞', -0.25), -0.1, 0.24, 5.5], [c('飞', 0.2), -0.52, 0.1, 3.0], [c('雪'), -0.38, -0.24, 1.75], [c('雪', 0.45), 0.0, -0.12, 2.0],
      [tR0, 0.12, 0.02, 2.2], [tR0 + 0.6, 0.18, 0.06, 2.3],
    ];
    const ridden = (t: number): [number, number, number] => {
      const K = RIDE, m = K.length;
      let i = 0;
      while (i < m - 2 && t > K[i + 1][0]) i++;
      const P = (j: number) => K[Math.min(Math.max(j, 0), m - 1)];
      const a = P(i - 1), b = P(i), c2 = P(i + 1), d = P(i + 2);
      const x = clamp01((t - b[0]) / (c2[0] - b[0]));
      const cr = (p0: number, p1: number, p2: number, p3: number) =>
        0.5 * (2 * p1 + (-p0 + p2) * x + (2 * p0 - 5 * p1 + 4 * p2 - p3) * x * x + (-p0 + 3 * p1 - 3 * p2 + p3) * x * x * x);
      return [cr(a[1], b[1], c2[1], d[1]), cr(a[2], b[2], c2[2], d[2]), Math.exp(cr(Math.log(a[3]), Math.log(b[3]), Math.log(c2[3]), Math.log(d[3])))];
    };
    const rel = (t: number): [number, number, number] => {
      const u = t - t风;
      const slot: [number, number, number] = [
        0.25 + 0.05 * Math.sin(0.9 * t + 0.3) + 0.02 * Math.sin(2.3 * t),
        0.07 + 0.05 * Math.sin(0.62 * t + 1.1) + 0.015 * Math.sin(1.9 * t + 2),
        2.1 + 0.3 * Math.sin(0.5 * t + 0.4),
      ];
      let sx: number, sy: number, d: number;
      if (u < OUT) {
        const a = Math.sin((Math.PI / 2) * (u / OUT));
        [sx, sy, d] = [s风[0] + (X[0] - s风[0]) * a, s风[1] + (X[1] - s风[1]) * a, D风 * (1 + 0.4 * a)];
      } else if (u < TIN) {
        const a = ease.inOutSine((u - OUT) / (TIN - OUT));
        [sx, sy, d] = [X[0] + (Y[0] - X[0]) * a, X[1] + (Y[1] - X[1]) * a + 0.15 * Math.sin(Math.PI * a), Math.exp(Math.log(1.4 * D风) + (Math.log(DY) - Math.log(1.4 * D风)) * a)];
      } else {
        // (and a little wandering of its own on the way)
        const [rx, ry, rd] = ridden(t), w = smooth(tA, tA + SETTLE, t);
        [sx, sy, d] = [rx + w * (slot[0] - 0.25), ry + w * (slot[1] - 0.07), rd * Math.exp(w * 0.5 * Math.log(slot[2] / 2.1))];
      }
      const r = ease.inQuad(clamp01((t - tR0) / (tR1 - tR0)));
      return [sx + (0.06 - sx) * r, sy + (0.32 - sy) * r, d * Math.exp(Math.log(150 / 2.1) * r)];
    };
    const ride = (t: number): V3 => {
      const e = s.cam(t), [sx, sy, d] = rel(t), kk = 2 * Math.tan(e.fov / 2);
      return [e.x + d * (e.ax + sx * kk), e.y + d * (e.ay + sy * kk), e.z - d];
    };
    const heroPos = (t: number): V3 => (t <= t风 ? H0.pos(t) : ride(t));
    // (falling and hanging it rides with the camera through the shutter too, where it is on the screen at the frame's
    // own time: the camera rides down with it, and laid where it is in the world it was a smear of copies — a pale
    // blot, never a petal)
    const seen = (t: number): V3 => {
      const e = s.cam(t), p = H0.pos(t), kk = 2 * Math.tan(e.fov / 2), d = e.z - p[2];
      return [((p[0] - e.x) / d - e.ax) / kk, ((p[1] - e.y) / d - e.ay) / kk, d];
    };
    // (its streak: how it moves past the camera, not with it)
    const heroVel = (t: number): V3 => {
      const dt = 1 / 120, a = s.cam(t - dt), b = s.cam(t + dt), p = heroPos(t - dt), q = heroPos(t + dt);
      return [(q[0] - b.x - p[0] + a.x) / (2 * dt), (q[1] - b.y - p[1] + a.y) / (2 * dt), (q[2] - b.z - p[2] + a.z) / (2 * dt)];
    };
    this.flights.push({
      t0: t梅, t1: tR1 + 0.4, track: H0.track, origin: [0, 0, 0], k: kDq, size: petal, family: 'petal', seed: 1, soft: 0,
      // (riding with us through the storm its flutter given up for a slow rocking, its face to us: at 24 sub-frames a
      // frame its tumbling smeared it into a white oval, and slowed it hung edge on for a second at a time, gone; so
      // each frame shows the petal, its claw and its broad edge — and now and then the gust turns it over on its long
      // axis, half a second showing its side, and back: a thing of no thickness, not a white egg)
      pose: (t) => {
        const q = H0.pose(t), k = smooth(t风 + TIN - 0.5, t风 + TIN + 0.3, t);
        if (k <= 0) return q;
        const face = unit([0.35 * Math.sin(0.7 * t + 0.4), 0.25 + 0.2 * Math.sin(0.5 * t), 1]);
        const th = 0.9 + 0.35 * Math.sin(0.4 * t), n0 = unit(mix(q.n, face, k)), a0 = unit(mix(q.a, [Math.cos(th), Math.sin(th), 0], k));
        const d = a0[0] * n0[0] + a0[1] * n0[1] + a0[2] * n0[2], a = unit([a0[0] - d * n0[0], a0[1] - d * n0[1], a0[2] - d * n0[2]]);
        const turn = k * 1.25 * Math.max(0, Math.sin((2 * Math.PI * (t - t风 - TIN)) / 2.3 - 0.9)) ** 3;
        // (turned about its long axis: n toward n × a)
        const b: V3 = [n0[1] * a[2] - n0[2] * a[1], n0[2] * a[0] - n0[0] * a[2], n0[0] * a[1] - n0[1] * a[0]];
        return { n: unit(add(scale(n0, Math.cos(turn)), scale(b, Math.sin(turn)))), a };
      },
      // (its shape drawn out from early in its fall — seen big over the water it read as a pale disc, not a petal —
      // its powder thinned only in the storm, against the black)
      form: (t) => Math.max(0.5 * smooth(t梅 + 0.4, t梅 + 1.4, t), smooth(t风 + TIN - 0.5, t风 + TIN + 0.3, t)),
      pos: heroPos, vel: heroVel, rel: (t) => (t > t风 ? rel(t) : seen(t)),
      reflect: (t) => (t < t风 + 0.4 ? { y: H0.water, k: smooth(tHang - 1.4, tHang - 0.2, t) * (1 - smooth(t风 + 0.05, t风 + 0.35, t)), shake: smooth(t风 - 0.03, t风 + 0.02, t) } : undefined),
      fade: [tR1 - 0.9, tR1 + 0.4],
      tilt: (t) => 0.7 * (1 - smooth(t风, t风 + 1.5, t)),
    });

    // ---- 陆游's petals: torn off with their flowers as the gust's front passes, each flower a few of its petals and
    // a spray of bits; into one ribbon up and to the left out of the frame (stream), then up with the camera — and
    // off ahead of it, smaller and gone, as it climbs (the swarm takes over)
    let n = 0;
    const t送 = c('送'), tGo: V2 = [t送 + TORN_GO[0], t送 + TORN_GO[1]];
    const per = s.luFlowers.map((f) => (f.open >= 0.99 ? TORN.open : f.open > 0.3 ? TORN.half : [0, 0]));
    s.luFlowers.forEach((f, i) => {
      const [whole, bits] = per[i];
      for (let j = 0; j < whole + bits; j++, n++) {
        // (a flower's petals not all at once: one, then another, as the gust worries at it)
        const bit = j >= whole, t0 = s.tornAt(f.at) + 0.2 * hash(n * 7 + 1) ** 1.5;
        const a = 2 * Math.PI * (j / Math.max(1, whole) + 0.13 * hash(n * 7 + 2)), r = bit ? 0.6 + 1.6 * hash(n * 7 + 5) : 1.1;
        const q = s.dq.world([f.at[0] + r * Math.cos(a), f.at[1] + r * Math.sin(a)]);
        const o: V3 = [q[0], q[1], s.dq.z + 0.5 * hash(n * 7 + 3)];
        const track = fly(preset(n % 3 === 0 ? 'tumble' : 'mixed', 100 + n), { t: 0, p: [0, 0, 0] }, tGo[1] - t0, (p, tau) => gusts(p, t0 + tau, o), 200 + n);
        const size = petal * (bit ? 0.9 + 0.6 * hash(n * 7 + 4) : 2.6 + 1.6 * hash(n * 7 + 4) ** 1.5);
        this.flights.push({
          t0, t1: tGo[1], track, origin: o, k: kDq, size, family: 'petal', seed: n + 2, fade: [tGo[0] + 0.25 * hash(n * 7 + 6), tGo[1]], streak: 0.12,
          amount: 0.7 + 0.3 * hash(n * 7 + 8), cup: 0.12 + 0.2 * hash(n * 7 + 9),
        });
      }
    });

    // ---- the river: the gust's petals from upwind, coming in from the lower right along the ribbon, through the tree
    // as its own are torn, some at the tree's depth, more of them nearer — and off ahead of us as we rise
    {
      const u: V2 = RIBBON.dir, nR: V2 = [-u[1], u[0]], c0 = s.dq.world(RIBBON.at);
      for (let i = 0; i < RIVER.n; i++, n++) {
        const h = (k: number) => hash(n * 11 + k);
        const t0 = t风 + RIVER.t[0] + (t送 + RIVER.t[1] - t风 - RIVER.t[0]) * h(1);
        const a = -(RIVER.up[0] + (RIVER.up[1] - RIVER.up[0]) * h(2)), off = 1.6 * RIBBON.half * (h(3) + h(4) - 1);
        const o: V3 = [c0[0] + a * u[0] + off * nR[0], c0[1] + a * u[1] + off * nR[1], s.dq.z + RIVER.near * h(5) ** 1.5];
        const t1 = tGo[1];
        const track = fly(preset(i % 3 === 0 ? 'tumble' : 'mixed', 1100 + i), { t: 0, p: [0, 0, 0] }, t1 - t0, (p, tau) => gusts(p, t0 + tau, o), 1400 + i);
        const size = petal * (RIVER.size[0] + (RIVER.size[1] - RIVER.size[0]) * h(6) ** 1.6);
        this.flights.push({ t0, t1, track, origin: o, k: kDq, size, family: 'petal', seed: n + 2, fade: [tGo[0], t1], streak: 0.12, amount: 0.65 + 0.35 * h(7), cup: 0.12 + 0.2 * h(8) });
      }
    }

    // ---- the swarm (SWARM): up through the storm with us, in streams and gusts, at three depths
    n = this.swarm(n, petal);
    // ---- and after it the year (YEAR): leaves in gusts, spring's to autumn's
    n = this.year(n);

    // ---- the nine: a flake hanging over each flower drops onto it as it opens
    const flake = TOP_FLAKE * s.top.s * K * s.top.sigma, kTop = flake / PLATE;
    s.nine.forEach((at, i) => {
      const land = s.opensAt(at), w = s.top.world(at), dest: V3 = [w[0], w[1], s.top.z + 0.05];
      // still in the air until its wave comes (a beat before it lands), then down a short way, a little leftward
      const start = add(dest, [0.35 * kTop * PLATE * (0.5 + hash(i + 40)), 9 * kTop * PLATE * (0.8 + 0.4 * hash(i + 41)), 0]);
      const drop = 0.55 + 0.25 * hash(i + 42);
      const track = fly(preset('mixed', 300 + i), { t: 0, p: [0, 0, 0] }, drop, () => [-0.02, -0.12, 0], 400 + i);
      const end = track.at(drop).p, by: V3 = [dest[0] - (start[0] + kTop * end[0]), dest[1] - (start[1] + kTop * end[1]), dest[2] - (start[2] + kTop * end[2])];
      this.flights.push({ t0: land - drop, t1: land + 0.12, track, origin: start, k: kTop, size: flake, family: 'drop', seed: 600 + i, drift: { by, over: drop } });
      // (hanging there from the push until it falls)
      this.flights.push({ t0: c('冰', 0.9), t1: land - drop, track: null, origin: start, k: kTop, size: flake, family: 'drop', seed: 600 + i });
    });

    // ---- the red: off the nine flowers as the camera pulls back, down the cliff, each into the paper where its
    // bloom of colour comes
    const tRed = c('待', 0.45);
    s.red.forEach((r, i) => {
      const at = s.nine[i % 9], w = s.top.world(at), o: V3 = [w[0], w[1], s.top.z + 2];
      const dest: V3 = [K * (r.x - 160), K * (r.y - 15), 0.5];
      const t0 = Math.min(tRed + 0.4 * hash(i + 72), r.t - 0.6), span = r.t - t0;
      const kR = RED / PLATE;
      const track = fly(preset('tumble', 700 + i), { t: 0, p: [0, 0, 0] }, span, (_, tau) => [0.25 * Math.sin(1.7 * tau + i), -0.4, 0.05], 800 + i);
      const end = track.at(span).p, by: V3 = [dest[0] - (o[0] + kR * end[0]), dest[1] - (o[1] + kR * end[1]), dest[2] - (o[2] + kR * end[2])];
      this.flights.push({ t0, t1: r.t + 0.25, track, origin: o, k: kR, size: RED, family: 'red', seed: 900 + i, drift: { by, over: span }, fade: [r.t, r.t + 0.25] });
    });

    // ---- 笑: she does not shed — a breath of air through the old plum lets a few petals go, one after another, and
    // they drift slowly off to the right over the water, face on, turning a little (no streak: they are not hurried);
    // and her last buds open (below). (A gust taking fifty-odd off the tree, streaked, read as the blossom falling, a
    // curtain call: the opposite of 笑.) Laid on the near sheet (the tree's), a little nearer us than it
    {
      const t笑 = hit('笑'), card = s.near ?? s.dq;
      const E = s.cam(t笑), D0 = E.z - card.z, mm = card.m;
      s.smile.forEach((p, i) => {
        const h = (k: number) => hash(i * 13 + 960 + k);
        const t0 = t笑 + SMILE.from + SMILE.every * i + 0.2 * h(0), t1 = t0 + SMILE.life * (0.85 + 0.3 * h(1));
        const V = SMILE.v * (0.8 + 0.4 * h(2)), fall = SMILE.fall * (0.7 + 0.6 * h(3)), R = 1.5 + 1.5 * h(4), w = (1.1 + 0.8 * h(5)) * (h(6) < 0.5 ? 1 : -1), ph = 2 * Math.PI * h(7);
        const zIn = D0 * 0.12 * h(10), kz = (D0 - zIn) / D0;
        // (its way on the sheet from its flower, u s after it leaves: a moment slow off the flower, then with the air,
        // swaying)
        const sheetAt = (u: number): V2 => {
          const sw = smooth(0, 0.8, u), g = u - 0.4 * (1 - Math.exp(-u / 0.4));
          return [p.at[0] + V * g + sw * R * (Math.sin(w * u + ph) - Math.sin(ph)), p.at[1] - fall * g + 0.5 * sw * R * (Math.cos(w * u + ph) - Math.cos(ph))];
        };
        const pos = (t: number): V3 => {
          const [x, y] = sheetAt(Math.max(0, t - t0)), [wx, wy] = card.world([x, y]);
          return [E.x + (wx - E.x) * kz, E.y + (wy - E.y) * kz, card.z + zIn];
        };
        // (face on, rocking a little and turning slowly: never edge on — edge on, a red petal was a dark needle)
        const pose = (t: number) => {
          const u = t - t0;
          const n = unit([0.35 * Math.sin(1.3 * u + ph), 0.3 * Math.sin(0.9 * u + 2 * ph), 1]);
          const th = ph + 0.5 * Math.sin(0.6 * u + h(8));
          const a0: V3 = [Math.cos(th), Math.sin(th), 0], d = a0[0] * n[0] + a0[1] * n[1];
          return { n, a: unit([a0[0] - d * n[0], a0[1] - d * n[1], -d * n[2]]) };
        };
        this.flights.push({
          t0, t1, track: null, origin: [0, 0, 0], k: kDq, size: SMILE.size * mm * kz * (0.85 + 0.3 * h(14)), family: 'red', seed: 990 + i, pos, vel: () => [0, 0, 0], pose,
          fade: [t1 - 0.8, t1], fadeIn: [t0, t0 + 0.15], streak: 0, cup: 0.15,
        });
      });

      // her last buds open on the word, the second a breath after: a bud's five petals closed over its heart, toward us,
      // turning out from it until the flower is open full face — fast at first, settling. Over the painted bud
      (s.opening ?? []).forEach((b, j) => {
        const tA = t笑 + OPEN.at[j % OPEN.at.length], tB = tA + OPEN.dur;
        const [cx, cy] = card.world(b.at), C: V3 = [cx, cy, card.z + 0.004 * D0];
        const L = OPEN.petal * b.size * mm, spin = 2 * Math.PI * hash(1500 + j);
        for (let k = 0; k < 5; k++) {
          const h = (q: number) => hash(1510 + 7 * j + 31 * k + q);
          const phi = spin + (2 * Math.PI * k) / 5 + 0.25 * (h(0) - 0.5), r: V3 = [Math.cos(phi), Math.sin(phi), 0];
          const shape = (t: number) => {
            const o = 1 - (1 - smooth(tA, tB, t)) ** 2;
            const th = ((OPEN.closed + (OPEN.open + 8 * (h(1) - 0.5) - OPEN.closed) * o) * Math.PI) / 180;
            const a: V3 = [Math.cos(th) * r[0], Math.cos(th) * r[1], Math.sin(th)], n: V3 = [-Math.sin(th) * r[0], -Math.sin(th) * r[1], Math.cos(th)];
            return { a, n, sz: OPEN.bud + (1 - OPEN.bud) * o };
          };
          this.flights.push({
            t0: tA - 0.35, t1: s.film.duration + 1, track: null, origin: [0, 0, 0], k: kDq, size: L, family: 'red', seed: 1520 + 5 * j + k,
            pos: (t) => {
              const q = shape(t), d = 0.5 * L * q.sz;
              return [C[0] + q.a[0] * d, C[1] + q.a[1] * d, C[2] + q.a[2] * d];
            },
            vel: () => [0, 0, 0], pose: (t) => shape(t), streak: 0, cup: 0.18, amount: 0.95, fadeIn: [tA - 0.35, tA - 0.15],
          });
        }
      });
    }
    // ---- 她: a petal of her red comes down across the frame from its top, over the red range as the sea of cloud
    // rises over it, on down through the dive's white, aslant toward where the old plum will be (lower left) — the
    // range's red carried down to her, the one thing in the frame from the range to the bridge (the dive's white with
    // nothing in it read as two cuts). Riding with the camera (rel): the dive is too fast for it to be anywhere in the
    // world
    {
      const ta = c('她', -1.5), tb = c('她', -0.38), E = s.cam(0.5 * (ta + tb));
      const d0 = 7, size = (54 / 540) * 2 * Math.tan(E.fov / 2) * d0;
      // (and toward the lens, faster as it comes, into the white: some six times larger by the end, its 胭脂
      // spread soft over a third of the frame as the white opens on her, fading there — going away from us and down
      // across the white it read as a red disc, then a red ring left on the white for half a second)
      const rel = (t: number): [number, number, number] => {
        const u = clamp01((t - ta) / (tb - ta)), sw = Math.sin(Math.PI * u);
        return [0.36 - 0.55 * u + 0.05 * sw * Math.sin(9 * u), 0.62 - 0.7 * u + 0.04 * Math.cos(7 * u), d0 * (1 - 0.84 * u ** 1.5)];
      };
      const at = (t: number): V3 => {
        const e = s.cam(t), [sx, sy, d] = rel(t), kk = 2 * Math.tan(e.fov / 2);
        return [e.x + d * (e.ax + sx * kk), e.y + d * (e.ay + sy * kk), e.z - d];
      };
      const vel = (t: number): V3 => {
        const dt = 1 / 120, a = s.cam(t - dt), b = s.cam(t + dt), p = at(t - dt), q = at(t + dt);
        return [(q[0] - b.x - p[0] + a.x) / (2 * dt), (q[1] - b.y - p[1] + a.y) / (2 * dt), (q[2] - b.z - p[2] + a.z) / (2 * dt)];
      };
      const track = fly(preset('tumble', 1961), { t: 0, p: [0, 0, 0] }, tb - ta + 0.1, () => [0, 0, 0], 1962);
      // (a petal all the way, its claw and notch plain, not softened near the lens: softened, the tile's round blot
      // came to a red ball; it goes into her red as that runs out over the frame — bloom)
      const [b0] = HER_BLOOM.at.map((o) => c('她', o));
      this.flights.push({ t0: ta, t1: tb, track, origin: [0, 0, 0], k: size / PLATE, size, family: 'red', seed: 1963, pos: at, vel, rel, streak: 0.12, soft: 0, fade: [b0 - 0.02, b0 + 0.14], form: () => 1 });
      this.herRel = rel;
    }
  }

  /** the swarm (SWARM), its petals numbered from n (their seeds n + 2 …); returns the next n. Each petal's place on
   *  the screen runs along its stream at its depth's pace (the nearer the faster: the wind carries them all alike
   *  across the camera's plane), wandering across it in the eddies. The middle depth comes in gusts — each a handful
   *  of petals at about one depth, coming in together from the lower right, one gust after another along each stream
   *  over the climb, the dark between them; the far ones strewn along the streams, fading in; the near ones one at a
   *  time. From 飞 they go into the snow: farther off, smaller, fading */
  private swarm(n: number, petal: number): number {
    const s = this.s, film = s.film, c = (r: string, o = 0) => film.cues.t(r, o);
    const t0 = c('送', SWARM.from), tGo: V2 = [c('归', SWARM.gone[0]), c('归', SWARM.gone[1])], t1 = tGo[1], span = t1 - t0;
    const u = SWARM.dir, nU: V2 = [u[1], -u[0]], kk0 = 2 * Math.tan(s.cam(t0).fov / 2);
    // (the frame's reach along the wind, frame heights from the centre: 16 : 9)
    const reach = 0.889 * Math.abs(u[0]) + 0.5 * Math.abs(u[1]) + 0.08;
    const kinds = ['tumble', 'mixed', 'flutter'] as const;
    // the middle depth's gusts: along each stream, one after another, each its depth and when it comes in
    const gusts: { S: (typeof SWARM.streams)[number]; d: number; at: number }[] = [];
    SWARM.streams.forEach((S, k) => {
      const m = 3;
      for (let g = 0; g < m; g++) {
        const hg = (j: number) => hash(7000 + 31 * k + 7 * g + j);
        const T = SWARM.tiers[1];
        gusts.push({ S, d: T.d[0] * (T.d[1] / T.d[0]) ** hg(1), at: t0 + ((g + 0.1 + 0.6 * hg(2)) / m) * (span - 0.6) });
      }
    });
    SWARM.tiers.forEach((T, tier) => {
      for (let i = 0; i < T.n; i++, n++) {
        const h = (k: number) => hash(n * 13 + 5000 + k);
        const G = tier === 1 ? gusts[i % gusts.length] : null;
        const S = G ? G.S : SWARM.streams[Math.floor(h(1) * SWARM.streams.length)];
        const d0 = G ? G.d * (0.9 + 0.2 * h(2)) : T.d[0] * (T.d[1] / T.d[0]) ** h(2);
        const size = petal * (T.size[0] + (T.size[1] - T.size[0]) * h(3));
        // its pace along the wind (frame heights a second at its depth); where along its stream it is at t0
        const p0 = (SWARM.v * (G ? 1 : 0.85 + 0.3 * h(4))) / (d0 * kk0);
        const along0 =
          G ? -reach - p0 * (G.at - t0) - S.len * h(5)
          : tier === 2 ? -reach - 0.3 + (2 * reach + 0.3 + p0 * span) * h(5) - p0 * span
          : -reach - 0.1 - p0 * (0.5 + (span - 1.4) * ((i + h(5)) / T.n));
        const across = S.off + S.half * T.spread * (2 * h(8) - 1);
        const ph = 2 * Math.PI * h(9), w1 = 1.6 + 2.2 * h(10), w2 = 0.7 + 0.9 * h(11), sPh = 2 * Math.PI * h(12);
        // its distance: as it was, then off into the snow
        const dist = (t: number) => d0 * Math.exp(Math.log(2.6) * smooth(tGo[0], tGo[1], t));
        const rel = (t: number): V3 => {
          const a = along0 + p0 * (t - t0);
          // (the stream's line bending, slowly drifting; the petal wandering across it and a little along)
          const bendS = 0.05 * Math.sin(2.3 * a + sPh + 0.5 * (t - t0));
          const wa = 0.02 * Math.sin(w2 * (t - t0) + ph), wc = 0.03 * Math.sin(w1 * (t - t0) + 2 * ph);
          return [(a + wa) * u[0] + (across + bendS + wc) * nU[0], (a + wa) * u[1] + (across + bendS + wc) * nU[1], dist(t)];
        };
        const pos = (t: number): V3 => {
          const e = s.cam(t), [sx, sy, d] = rel(t), kk = 2 * Math.tan(e.fov / 2);
          return [e.x + d * (e.ax + sx * kk), e.y + d * (e.ay + sy * kk), e.z - d];
        };
        // (its streak: how it moves past the camera)
        const vel = (t: number): V3 => {
          const dt = 1 / 120, a = s.cam(t - dt), b = s.cam(t + dt), p = pos(t - dt), q = pos(t + dt);
          return [(q[0] - b.x - p[0] + a.x) / (2 * dt), (q[1] - b.y - p[1] + a.y) / (2 * dt), (q[2] - b.z - p[2] + a.z) / (2 * dt)];
        };
        // its turning: its own flight in still air, at its own pace
        const rate = 0.6 + 0.9 * h(13), nn = unit([2 * h(14) - 1, 2 * h(15) - 1, 2 * h(16) - 1]);
        const track = fly(preset(kinds[Math.floor(3 * h(17)) % 3], 2000 + n), { t: 0, p: [0, 0, 0], n: nn }, rate * span + 0.1, () => [0, 0, 0], 2400 + n);
        const pose = (t: number) => {
          const q = track.at(Math.min(Math.max(rate * (t - t0), 0), track.t1));
          return { n: q.n, a: q.a };
        };
        this.flights.push({
          t0, t1, track, origin: [0, 0, 0], k: 1, size, family: 'petal', seed: n + 2, pos, vel, pose, rel, streak: 0.3,
          soft: T.soft[0] + (T.soft[1] - T.soft[0]) * h(18), fade: tGo, fadeIn: tier === 2 ? [t0, t0 + 0.8 + 0.6 * h(6)] : undefined,
          amount: T.amount[0] + (T.amount[1] - T.amount[0]) * h(19), cup: 0.12 + 0.2 * h(20),
        });
      }
    });
    return n;
  }

  /** the year (YEAR), its leaves numbered from n; returns the next n. Each gust comes in from upwind (its own way on
   *  the screen, about the wind's) with its batch: each leaf from outside the frame across it at its depth's pace,
   *  swooping across its line and a little along it, nearer and farther, turning over (its own flight in still air) */
  private year(n: number): number {
    const s = this.s, film = s.film, c = (r: string, o = 0) => film.cues.t(r, o);
    const g0 = c('归', YEAR.from), g1 = c('飞', YEAR.to), go: V2 = [c('雪', YEAR.gone[0]), c('雪', YEAR.gone[1])];
    // (飞's sweep, integrated: how much further it has carried a leaf by t, in seconds of its own pace)
    const f0 = c('飞', -0.35), f1 = c('飞', 0.95);
    const swept = (t: number) => {
      const b = Math.min(t, f1);
      if (b <= f0) return 0;
      const m = 24, dt = (b - f0) / m;
      let a = 0;
      for (let i = 0; i < m; i++) a += this.sweep(f0 + (i + 0.5) * dt) * dt;
      return a;
    };
    const kinds = ['tumble', 'flutter', 'mixed'] as const;
    for (let k = 0; k < YEAR.n; k++) {
      const hg = (j: number) => hash(8100 + 17 * k + j);
      const tg = g0 + ((k + 0.15 + 0.5 * hg(1)) / YEAR.n) * (g1 - g0);
      // (its season: the year at its time, give or take; and its way)
      const year = clamp01(0.03 + (k / (YEAR.n - 1)) * 0.97 + 0.12 * (hg(2) - 0.5));
      const ang = Math.atan2(SWARM.dir[1], SWARM.dir[0]) + YEAR.spread * (2 * hg(3) - 1);
      const u: V2 = [Math.cos(ang), Math.sin(ang)], nU: V2 = [u[1], -u[0]];
      const reach = 0.889 * Math.abs(u[0]) + 0.5 * Math.abs(u[1]) + 0.12;
      const kk0 = 2 * Math.tan(s.cam(tg).fov / 2);
      YEAR.tiers.forEach((T, tier) => {
        const count = Math.floor(T.n + hg(10 + tier));
        for (let i = 0; i < count; i++, n++) {
          const h = (j: number) => hash(n * 19 + 9000 + j);
          const te = tg + 0.35 * h(1) * (tier + 1) - 0.1 * tier;
          const V = T.v[0] + (T.v[1] - T.v[0]) * h(2);
          const d0 = T.d[0] * (T.d[1] / T.d[0]) ** h(3);
          const size = ((T.px[0] + (T.px[1] - T.px[0]) * h(4)) / 540) * d0 * kk0;
          const across = (tier === 2 ? 0.48 : 0.36) * (2 * h(5) - 1);
          const ph = 2 * Math.PI * h(6), w1 = 1.8 + 1.6 * h(7), w2 = 0.9 + 0.8 * h(8), A = 0.05 + 0.07 * h(9);
          const t1 = te + (2 * reach + 0.3) / V + 0.4;
          const rel = (t: number): V3 => {
            const x = t - te, a = -reach - 0.12 + V * (x + YEAR.sweep * (swept(t) - swept(te))) + 0.05 * Math.sin(w2 * x + ph);
            // (swooping across its line, and nearer and farther as it goes)
            const cr = across + A * Math.sin(w1 * x + 2 * ph) + 0.02 * Math.sin(3.1 * w1 * x + ph);
            return [a * u[0] + cr * nU[0], a * u[1] + cr * nU[1], d0 * Math.exp(0.22 * Math.sin(0.8 * w2 * x + 3 * ph))];
          };
          const pos = (t: number): V3 => {
            const e = s.cam(t), [sx, sy, d] = rel(t), kk = 2 * Math.tan(e.fov / 2);
            return [e.x + d * (e.ax + sx * kk), e.y + d * (e.ay + sy * kk), e.z - d];
          };
          const vel = (t: number): V3 => {
            const dt = 1 / 120, a = s.cam(t - dt), b = s.cam(t + dt), p = pos(t - dt), q = pos(t + dt);
            return [(q[0] - b.x - p[0] + a.x) / (2 * dt), (q[1] - b.y - p[1] + a.y) / (2 * dt), (q[2] - b.z - p[2] + a.z) / (2 * dt)];
          };
          const rate = T.rate[0] + (T.rate[1] - T.rate[0]) * h(11), nn = unit([2 * h(12) - 1, 2 * h(13) - 1, 2 * h(14) - 1]);
          const track = fly(preset(kinds[Math.floor(3 * h(15)) % 3], 3000 + n), { t: 0, p: [0, 0, 0], n: nn }, rate * (t1 - te) + 0.1, () => [0, 0, 0], 3400 + n);
          const pose = (t: number) => {
            const q = track.at(Math.min(Math.max(rate * (t - te), 0), track.t1));
            return { n: q.n, a: q.a };
          };
          // (a straggler or two of the season before it)
          const lf = clamp01(year + 0.14 * (h(16) - 0.5) - (h(17) < 0.2 ? 0.25 : 0));
          this.flights.push({
            t0: te, t1: Math.min(t1, go[1]), track, origin: [0, 0, 0], k: 1, size, family: 'leaf', leaf: lf, seed: n + 2, pos, vel, pose, rel,
            soft: T.soft, fade: go, cup: 0.06 + 0.08 * h(18), amount: 0.85 + 0.15 * h(19),
          });
        }
      });
    }
    return n;
  }

  /** the camera's velocity, tabulated at 60 Hz */
  private static velocities(cam: (t: number) => Eye, t0: number, t1: number) {
    const dt = 1 / 60, n = Math.ceil((t1 - t0) / dt) + 2, v = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = t0 + i * dt, a = cam(t - dt / 2), b = cam(t + dt / 2);
      v.set([(b.x - a.x) / dt, (b.y - a.y) / dt, (b.z - a.z) / dt], i * 3);
    }
    return { t0, dt, v };
  }

  private vAt(t: number): V3 {
    const { t0, dt, v } = this.vcam, u = Math.min(Math.max((t - t0) / dt, 0), v.length / 3 - 1.001), i = Math.floor(u), f = u - i;
    return [v[i * 3] * (1 - f) + v[i * 3 + 3] * f, v[i * 3 + 1] * (1 - f) + v[i * 3 + 4] * f, v[i * 3 + 2] * (1 - f) + v[i * 3 + 5] * f];
  }

  /** the wind after 风 (model m/s for a petal laid in at k): the camera's own motion, so the stream goes up with it;
   *  while the camera holds on the tree, the gust: one ribbon (RIBBON) up and to the left across the tree and out of
   *  the frame — along it fast, across it drawn in to the petal's own place in it (most near its core), a little
   *  toward us — and after 送 a drift up, left and away from it; slow eddies across the stream, few in the ribbon */
  private stream(t风: number, k: number) {
    const t送 = this.s.film.cues.t('送');
    // (the ribbon's line on the bridge's plane: through c0, along u, bending up — toward n — as it goes)
    const c0 = this.s.dq.world(RIBBON.at), u: V2 = RIBBON.dir, nR: V2 = [-u[1], u[0]];
    const nUp: V2 = nR[1] > 0 ? nR : [-nR[0], -nR[1]];
    return (p: V3, t: number, origin: V3): V3 => {
      const g = smooth(t风, t风 + 0.35, t), w = this.vAt(t);
      const x = origin[0] + k * p[0], y = origin[1] + k * p[1], z = origin[2] + k * p[2];
      // eddies: a stream function's curl over the stream's plane, turning slowly
      const s = 0.09, ph = 0.6 * (t - t风);
      const ex = 9 * (Math.cos(s * y + ph) + 0.6 * Math.cos(0.43 * s * y - 1.3 * ph + 2));
      const ey = 9 * (Math.cos(s * x - 0.7 * ph + 1) + 0.6 * Math.cos(0.51 * s * x + ph + 4));
      const ez = 3 * Math.sin(0.07 * (x + y) + 0.05 * z + ph);
      // (each petal its own: its place across the ribbon, its pace toward us)
      const h1 = fract(Math.sin(origin[0] * 12.9898 + origin[1] * 78.233 + origin[2] * 3.7) * 43758.5453);
      const h2 = fract(Math.sin(origin[0] * 39.346 + origin[1] * 11.135 + origin[2] * 7.1) * 24634.6345);
      // the ribbon, while the camera holds on the tree
      // (bending up only beyond c0; drawn in harder the further along: a funnel off the tree into the ribbon)
      const along = (x - c0[0]) * u[0] + (y - c0[1]) * u[1], a = Math.max(0, along);
      const off = (x - c0[0]) * nUp[0] + (y - c0[1]) * nUp[1] - RIBBON.bend * a * a;
      const tx = u[0] + 2 * RIBBON.bend * a * nUp[0], ty = u[1] + 2 * RIBBON.bend * a * nUp[1], tl = Math.hypot(tx, ty);
      const want = RIBBON.half * (h1 + h2 - 1), pull = RIBBON.pull * smooth(-70, -30, along) * (want - off);
      // (the gust easing as it goes past, so the last torn are still streaming out on 送)
      // (held till 送: the slower front tears the last flowers just before it, and they go off along the band too)
      const va = RIBBON.v * (1 - 0.55 * smooth(t送 - 0.1, t送 + 0.3, t));
      // (hardly toward us: along the ribbon, a band across the frame — coming at the lens at up to 53 m/s, the torn
      // petals spread out from a point on the screen, a burst, a ball of sparks)
      const rib: V3 = [(va * tx) / tl + pull * nUp[0], (va * ty) / tl + pull * nUp[1], 2 + 9 * h1 * h1];
      // after 送: the drift up, left and away, as before
      const gale = 36 * (1 - 0.7 * smooth(t送, t送 + 0.9, t));
      const drift: V3 = [-3 - 0.62 * gale, 4 + 0.78 * gale, -4 + (2 + 9 * h1 * h1) * (1 - smooth(t送, t送 + 0.6, t))];
      const r = 1 - smooth(t送 - 0.1, t送 + 0.5, t), e = 0.25 + 1.0 * (1 - r);
      const v: V3 = [r * rib[0] + (1 - r) * drift[0], r * rib[1] + (1 - r) * drift[1], r * rib[2] + (1 - r) * drift[2]];
      return scale(add(add(w, v), [e * ex, e * ey, e * ez]), g / k);
    };
  }

  /** the marks at t (the frame's time), those riding with the camera laid before e (the eye this sub-frame is drawn
   *  with; default the camera's at t) */
  marks(t: number, e?: Eye): Mark[] {
    const out: Mark[] = [];
    for (const f of this.flights) {
      if (t < f.t0 || t >= f.t1) continue;
      const q = f.track?.at(Math.min(t - f.t0, f.track.t1)) ?? { p: [0, 0, 0] as V3, v: [0, 0, 0] as V3, n: undefined, a: undefined };
      const r = e && f.rel?.(t);
      let p: V3;
      if (r) {
        const k = 2 * Math.tan(e.fov / 2);
        p = [e.x + r[2] * (e.ax + r[0] * k), e.y + r[2] * (e.ay + r[1] * k), e.z - r[2]];
      } else p = f.pos ? f.pos(t) : add(f.origin, scale(q.p, f.k));
      if (f.drift && !f.pos) p = add(p, scale(f.drift.by, ease.inOutSine(clamp01((t - f.t0) / f.drift.over))));
      const amount = (f.fade ? 1 - smooth(f.fade[0], f.fade[1], t) : 1) * (f.fadeIn ? smooth(f.fadeIn[0], f.fadeIn[1], t) : 1) * (f.amount ?? 1);
      if (amount <= 0.002) continue;
      const tilt = f.tilt?.(t) ?? 0;
      const o = f.pose?.(t) ?? q;
      const n = o.n && tilt ? up(o.n, tilt) : o.n, a = o.a && tilt ? up(o.a, tilt) : o.a;
      out.push({ p, v: scale(f.vel ? f.vel(t) : scale(q.v, f.k), f.streak ?? 1), n, a, size: f.size, family: f.family, seed: f.seed, amount, reflect: f.reflect?.(t), soft: f.soft, cup: f.cup, form: f.form?.(t), leaf: f.leaf });
    }
    return out;
  }

  /** 她's red at t as eye e sees it (flights.ts FlightScene.bloom): from where her petal is as it starts, held there
   *  on the screen; running out fast, then slower and slower, as a drop does into damp paper (its edge lobed, fingered
   *  along the fibres) to a part of the frame; then the morning coming up through it in patches, the stain going into
   *  the paper as it does */
  bloom(t: number, e: Eye): { p: V3; r: number; amount: number; clear: number } | null {
    const [b0, b1, b2, b3] = HER_BLOOM.at.map((o) => this.s.film.cues.t('她', o));
    if (!this.herRel || t <= b0 || t >= b3) return null;
    const [sx, sy, d] = this.herRel(b0), kk = 2 * Math.tan(e.fov / 2);
    const p: V3 = [e.x + d * (e.ax + sx * kk), e.y + d * (e.ay + sy * kk), e.z - d];
    const u = clamp01((t - b0) / (b1 - b0));
    const r = 0.06 + (HER_BLOOM.reach - 0.06) * (1 - (1 - u) ** 2.6);
    const clear = smooth(b2, b3, t);
    return { p, r, amount: HER_BLOOM.amount * smooth(b0, b0 + 0.04, t) * (1 - smooth(b3 - 0.12, b3, t)), clear };
  }

  /** 风's gust on the rain (0 … 1): at once on 风, easing off as we climb */
  private rainGust(t: number) {
    const c = (r: string, o = 0) => this.s.film.cues.t(r, o);
    return smooth(this.s.hero.spec.t风 - 0.02, this.s.hero.spec.t风 + 0.12, t) * (1 - 0.65 * smooth(c('送'), c('归'), t));
  }

  /** the rain's velocity at t (focus distances a second): the dusk's steady rain aslant (17° from upright, falling to
   *  the left, a little toward us), the gust driving it across (to 47°) and harder */
  private rainV(t: number): V3 {
    const g = this.rainGust(t), a = ((17 + 30 * g) * Math.PI) / 180, v = 0.95 * (1 + 0.6 * g);
    return [-v * Math.sin(a), -v * Math.cos(a), 0.15 * v];
  }

  /** the rain's pace (1 its own … 0.15): held back as the petal comes to hang — the drops all but stopped round it,
   *  beads of 淡墨 in the air, the rings opening slowly — and let go on 风 */
  private rainRate(t: number) {
    const { tHang, t风 } = this.s.hero.spec;
    return 1 - 0.85 * smooth(tHang - 0.3, tHang + 0.2, t) * (1 - smooth(t风 - 0.06, t风, t));
  }

  /** the rain's way so far (focus distances) and its clock (s), from the start to past 飞, every dt s */
  private rainWay: { dt: number; p: Float64Array } | null = null;
  private rainWayAt(t: number): number[] {
    const dt = 1 / 240;
    if (!this.rainWay) {
      const n = Math.ceil((this.s.film.cues.t('飞', 1) + 0.2) / dt) + 2, p = new Float64Array(4 * n);
      for (let i = 1; i < n; i++) {
        const u = (i - 0.5) * dt - 0.1, v = this.rainV(u), r = this.rainRate(u);
        for (let a = 0; a < 3; a++) p[4 * i + a] = p[4 * (i - 1) + a] + v[a] * r * dt;
        p[4 * i + 3] = p[4 * (i - 1) + 3] + r * dt;
      }
      this.rainWay = { dt, p };
    }
    const { p } = this.rainWay, n = p.length / 4, x = Math.min(Math.max((t + 0.1) / dt, 0), n - 1.001), i = Math.floor(x), f = x - i;
    return [0, 1, 2, 3].map((a) => p[4 * i + a] + (p[4 * (i + 1) + a] - p[4 * i + a]) * f);
  }
  private rainAt(t: number): V3 {
    const [x, y, z] = this.rainWayAt(t);
    return [x, y, z];
  }

  /** the rain at t (flights.ts Rain): the dusk's, from the start, heavier in 风's gust, gone into the snow on 飞; its
   *  rings on the water round the hanging petal while the camera is down at it */
  rain(t: number): Rain | null {
    // (the rain gone into the snow as 飞's gust takes it: not falling on through the sweep)
    const amount = this.s.film.p('rain', t) * (1 - smooth(this.s.film.cues.t('飞', -0.25), this.s.film.cues.t('飞', 0.1), t));
    if (amount <= 0.002) return null;
    const g = this.rainGust(t), H0 = this.s.hero, { H, size, tHang, t风 } = H0.spec;
    const k = smooth(tHang - 0.9, tHang - 0.4, t) * (1 - smooth(t风 + 0.2, t风 + 0.5, t));
    // (傅抱石's rain in the storm: as we rise into it (送 → 归) — before it, the bridge's rain and the old plum in it as
    // they were; sparser than the bridge's, in sheets with the dark between them)
    const c = (r: string, o = 0) => this.s.film.cues.t(r, o), fu = smooth(c('送'), c('归'), t);
    return {
      amount: amount * (0.85 + 0.15 * g), p: this.rainAt(t), p0: this.rainAt(t - RAIN.exposure),
      density: RAIN.density * (1 + 0.25 * g) * (1 - 0.91 * fu), curtain: 0.75 + 0.15 * g + (0.2 - 0.15 * g) * fu, bead: (1 - this.rainRate(t)) / 0.85,
      fu, curtainL: RAIN.curtainL * (1 + 1.6 * fu), vary: smooth(t风 - 0.05, t风 + 0.25, t),
      rings: k > 0 ? { at: [H[0], H0.water, H[2]], reach: 7 * size, cell: 1.4 * size, amount: k, clock: this.rainWayAt(t)[3] - 0.1 } : undefined,
      clear: t < t风 ? this.s.title?.(t, this.s.cam(t)) ?? null : null,
    };
  }

  /** the snow at t: its amount, clock, the wind it drifts on (focus distances a second), the wave that starts it
   *  again from the plum, the subject's room */
  snow(t: number, e: Eye): Snow | null {
    // (on 飞 the gust brings it all at once: the snow there in full as it sweeps across, not still coming in)
    const film = this.s.film, f0 = film.cues.t('飞'), amount = Math.max(film.p('snow', t), smooth(f0 - 0.3, f0, t) * (1 - smooth(film.cues.t('雪'), film.cues.t('雪', 0.4), t)));
    if (amount <= 0.002) return null;
    const gust = film.p('gust', t), c = (r: string, o = 0) => film.cues.t(r, o);
    // 飞雪: the rain turned to snow and flying — on 飞 a gust sweeps it across the frame, then the storm's wind drives
    // it left and a little down as we climb (no flake coming at us: all of it one way, not out from the frame's
    // middle), in pulses, easing from 雪 to 迎; 弹粉 flicked into the wind, each flake a line along its way (a splash
    // on some), in curtains drawn out along the wind with the dark between them: the far ones small, firm, slow and
    // many, a few near ones large, pale and fast; thinning as the cloud opens (the clock is the film's until 冰)
    const t飞 = c('飞');
    const sg = this.surge(t), storm = 1 - smooth(c('迎春[到]'), c('已'), t), st = smooth(t飞 - 0.35, t飞 - 0.05, t) * storm;
    return {
      amount, clock: this.snowSpec.clock, wind: this.snowWind,
      wave: { at: this.s.plum, from: this.snowSpec.from, speed: 9, ease: 0.3 },
      clear: this.room(t, e),
      eddy: 0.05 + 0.05 * gust,
      density: 0.55 * (1 + 0.5 * sg) * (1 - 0.2 * st),
      size: 0.034 * (1 + 0.15 * sg),
      far: 1 + 0.3 * sg + (STORM_SNOW.far - 1 - 0.3 * sg) * st,
      clumpLo: 0.3 - 0.24 * storm * smooth(t飞 - 0.5, t飞, t),
      clump: SNOW.clump + (STORM_SNOW.clump - SNOW.clump) * st,
      storm: st, curtain: STORM_SNOW.curtain, stretch: STORM_SNOW.stretch, deep: STORM_SNOW.deep, near: STORM_SNOW.near,
      streak: STORM_SNOW.streak, elong: STORM_SNOW.elong,
      // (a short exposure for the snow all the way: the storm's, the cliff's in the wind after it and the plum's are one
      // snow, dots and little clumps, a dry flick behind those the wind drives hard)
      exposure: SNOW_EXPOSURE + (STORM_SNOW.exposure - SNOW_EXPOSURE) * st,
    };
  }

  /** 飞雪's surge (0 … 1): the snow thicker and larger from 飞, back to the storm's own by 迎 */
  private surge(x: number) {
    const c = (r: string, o = 0) => this.s.film.cues.t(r, o);
    return smooth(c('飞', -0.3), c('飞'), x) * (1 - smooth(c('雪', 0.25), c('迎', 0.2), x));
  }

  /** the gust on 飞 itself (0 … 1): hard at once, easing off over most of a second */
  private sweep(x: number) {
    const c = (r: string, o = 0) => this.s.film.cues.t(r, o);
    return smooth(c('飞', -0.3), c('飞'), x) * (1 - smooth(c('飞', 0.15), c('飞', 0.9), x));
  }

  /** the snow's mean wind at its clock τ (focus distances a second): a slow fall drifting left; on 飞 a gust sweeping
   *  it across the frame (STORM_SNOW.sweep), then the storm's wind, left and down across the climb (STORM_SNOW.wind),
   *  harder and softer in pulses. One function, so the wind table is integrated once (flights.ts) */
  private snowWind = (tau: number): V3 => {
    const c = (r: string, o = 0) => this.s.film.cues.t(r, o);
    const g = this.s.film.p('gust', tau), sw = this.sweep(tau), W = STORM_SNOW.wind, S = STORM_SNOW.sweep;
    // (the storm's wind: in on 飞, easing to half from 雪 to 迎 — the snow still flying aslant as the cloud tears — and
    // gone by 已)
    const sg = smooth(c('飞', -0.3), c('飞'), tau) * (1 - 0.5 * smooth(c('雪', 0.25), c('迎', 0.2), tau)) * (1 - smooth(c('迎春[到]'), c('已'), tau));
    const pulse = 1 + 0.3 * Math.sin(2 * Math.PI * 0.55 * tau) + 0.15 * Math.sin(2 * Math.PI * 1.3 * tau + 1);
    const k = sg * pulse * (1 - sw);
    return [-0.03 - 0.05 * g + W[0] * k + S[0] * sw, -0.05 - 0.02 * g + W[1] * k + S[1] * sw, 0];
  };

  /** the subject's room on the screen (the screen's sheet mm, y up): the plum's flowers at C */
  private room(t: number, e: Eye) {
    const film = this.s.film, c = (r: string, o = 0) => film.cues.t(r, o);
    if (t < c('枝') || t > c('待')) return [];
    const D = e.z - this.s.plum[2], F = 90 / Math.tan(e.fov / 2);
    const x = 160 + F * ((this.s.plum[0] - e.x) / D - e.ax), y = 90 + F * ((this.s.plum[1] - e.y) / D - e.ay);
    return [{ x, y, rx: 34, ry: 24 }];
  }

  /** the distance (m) at which the camera frames its subject: the bridge's sheet, then the cliff, the plum, the cliff,
   *  the bridge's sheet again */
  focus(t: number, e: Eye): number {
    const film = this.s.film, c = (r: string, o = 0) => film.cues.t(r, o);
    const zs: [number, number][] = [
      [c('风', 0.85), this.s.dq.z], [c('已'), 0], [c('犹'), 0], [c('枝'), this.s.plum[2]], [c('待', -0.7), this.s.plum[2]], [c('山[花]'), 0], [c('时', 1.2), 0], [c('她', 0.2), this.s.dq.z],
    ];
    let z = zs[0][1];
    for (let i = 1; i < zs.length; i++) if (t > zs[i - 1][0]) z = zs[i - 1][1] + (zs[i][1] - zs[i - 1][1]) * ease.inOutSine(clamp01((t - zs[i - 1][0]) / (zs[i][0] - zs[i - 1][0])));
    return Math.max(4, e.z - z);
  }
}
