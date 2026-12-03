// The things that fly (films/busuanzi-yongmei/docs/shots/v5.md §5, films/busuanzi-yongmei/docs/paint/flights.md): snow and petals as brush marks — tiles of
// the 弹粉 atlas (films/busuanzi-yongmei/src/paintings/tanfen.ts, painted with the film's ink and baked) — drawn into a layer at the screen's
// pixels that painting.wgsl lays over every card as 蛤粉 on the face (and 墨 / 胭脂 drawn over it, 淡墨 in the paper
// for a reflection), through the same KM and under the same paper and night as the paintings. No glow, no light
// added: the white shows where it crosses something dark (以墨衬雪), as 蛤粉 does.
//
// Use (painted.ts):
//   const flights = await Flights.create(kit);               // loads the atlas from the bake cache, or bakes it
//   …in render():
//   const layer = flights.draw(enc, f, view, eye, { focus, snow, marks });
//   painting.draw(enc, target, f, view, placed, look, bodies, layer);
//
//   eye     stage.ts Eye: the cards' camera; a mark is projected as Card.onScreen projects a sheet
//   view    the painting's View (the screen's sheet, mm), the same one painting.draw gets
//   focus   the distance (m) at which the camera frames its subject (e.g. eye.z − card.z): the snow's scale, where
//           near (洇) and far (into the mist) are reckoned from
//   snow    Snow, or null: made on the GPU from hashes — no work per flake here
//   marks   Mark[]: petals (or single drops) at world positions, e.g. from flight.ts tracks
//
// Deterministic and seekable: everything is a pure function of the frame's nominal time (f.frameTime) — the snow of
// its clock, the marks of what the caller gives — so the same frame renders the same, and the exporter's sub-frames
// add only anti-aliasing: the motion is the streak drawn here, not a smear of sub-frames.

import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { shaderModule } from '@runzhi/engine/core/shaders';
import { loadRelief } from '@runzhi/engine/brush/deposit';
import { BakedLevel, bakedLevel } from '@runzhi/engine/paint/frame/baked';
import type { PaintKit, View } from '@runzhi/engine/paint/frame/live';
import { ATLAS, FAMILY, TILE_CELLS, tanfenPlan, type Family } from './paintings/tanfen';
import type { FrameInfo } from '@runzhi/engine/render/scene';
import { SCREEN, type Eye } from './stage';

export type V3 = [number, number, number];

/** a mark: a petal, or one drop of 弹粉 */
export interface Mark {
  /** world position (m) */
  p: V3;
  /** its size (m): a petal's length, a drop's stain across */
  size: number;
  /** which tiles: 'petal' (蛤粉, 淡墨 rim), 'red' (蛤粉 with 胭脂), 'dot' | 'drop' | 'blot' (弹粉); or 'leaf', painted
   *  without a tile (flights.wgsl leafPaint) */
  family: Family | 'leaf';
  /** which of the family's eight tiles (any integer) */
  seed: number;
  /** world velocity (m/s): drawn as a dry streak back along it when it is fast on the screen */
  v?: V3;
  /** a petal's plate: its unit normal and the unit axis along its length in its plane (flight.ts Pose n, a);
   *  default facing the camera, tip up */
  n?: V3;
  a?: V3;
  /** how cupped the petal is (its depth over its half-length; default 0.18): edge-on it is a crescent */
  cup?: number;
  /** its powder (default 1) */
  amount?: number;
  /** its reflection: the water's height (m; the plane y = y), its strength (default 1) — a few broken strokes of
   *  淡墨 in its mirrored shape while it is above the water; `shake` (0 … 1) the wind breaking it up */
  reflect?: { y: number; k?: number; shake?: number };
  /** how much it softens near the camera (洇; default 1) */
  soft?: number;
  /** a white petal's form drawn out (0 … 1; default 0): seen big against the storm's black — its notch, its edge thin,
   *  no white feathered past it, its line and veins plain */
  form?: number;
  /** a leaf's year (0 … 1): 0 spring's 汁绿, then summer's deeper green, 藤黄 and 赭石, 赭石 and 胭脂, 1 autumn's crimson */
  leaf?: number;
}

/** the snow: its own clock and wind; how much, how big, where it keeps clear */
export interface Snow {
  /** 0 none … 1 */
  amount: number;
  /** its clock at film time t (s): snowClock() makes one that stops (over `ease`) and starts again */
  clock: (t: number) => number;
  /** the mean wind at clock τ (s), in focus distances a second (x right, y up, z toward the camera); default a
   *  slow fall drifting right. Integrated here into a table (once per function), so a gust's push is kept */
  wind?: (tau: number) => V3;
  /** how far the clock runs (s; default 90): the wind table's length */
  span?: number;
  /** the restart: each flake's clock holds at `from` (the clock where it stopped) until a wave from `at` (world m),
   *  going `speed` m/s, reaches it, then eases in over `ease` s of its clock (default 0.3) */
  wave?: { at: V3; from: number; speed: number; ease?: number } | null;
  /** soft ellipses kept clear on the screen's sheet (mm, y up): the subject's room */
  clear?: { x: number; y: number; rx: number; ry: number }[];
  /** knobs (defaults in SNOW) */
  density?: number;
  size?: number;
  cell?: number;
  far?: number;
  eddy?: number;
  clumpLo?: number;
  seed?: number;
  /** the storm's snow (0 … 1): its clumps drawn out along `curtain` (a direction in the world's x, y; `stretch` × as
   *  long as wide, `deep` × as deep) into curtains, a broader swell of thick and thin over them; more small flakes and
   *  a few large; a few (`near` of them) let come near the lens, large, spreading (洇); each keeping `streak` of its
   *  powder's share for its tail (default SNOW.streak), most of them drawn out along their way, up to `elong` × as
   *  long as wide (flicked aslant: 弹粉 in a wind) */
  storm?: number;
  curtain?: [number, number];
  stretch?: number;
  deep?: number;
  near?: number;
  streak?: number;
  elong?: number;
  /** the clumps' scale (× focus; default SNOW.clump) */
  clump?: number;
  /** the exposure its streaks show (s; default SNOW.exposure) */
  exposure?: number;
}

/** the rain (风雨): each drop a straight dry streak of 淡墨 along its own motion over the exposure (a breath of 蛤粉
 *  in it, so it shows silver where it crosses the dark, grey on the light), broken along as a dry brush is; in
 *  curtains, sheets of it thick and thin, that the wind carries across. Like the snow, a lattice of cells in the world
 *  per octave of the focus (each octave's drops at its own scale), moving with the rain: `p` how far it has gone at t,
 *  and `p0` an exposure ago (focus distances: x right, y up, z toward the camera) */
export interface Rain {
  /** 0 none … 1 */
  amount: number;
  p: V3;
  p0: V3;
  /** its rings on the water round the subject, if the camera is down at it (each a level circle spreading and
   *  fading — a few broken strokes of 淡墨, as the painted water's lines): round `at` (world m; its y the water's),
   *  out to `reach` (m), a source every `cell` m, how many of them show (0 … 1); their clock (s; default the
   *  film's: the rain held back, they open slowly) */
  rings?: { at: V3; reach: number; cell: number; amount: number; clock?: number };
  /** the curtains' drift (focus distances; default with the rain across: p's x and z) */
  drift?: V3;
  /** knobs (defaults in RAIN) */
  density?: number;
  width?: number;
  curtain?: number;
  far?: number;
  /** held back (0 … 1): its drops short dashes heavier with 蛤粉, beads of water hanging in the air */
  bead?: number;
  /** 傅抱石's rain (0 … 1; the storm's): long slanting strokes of a dry brush, each its own length, width and ink, the
   *  broad ones' tips split (散锋), heavier with 蛤粉 so they show white on the black cloud and 墨 on the light; in sheets
   *  sweeping across (the curtains broader: curtainL) */
  fu?: number;
  curtainL?: number;
  /** the storm's (0 … 1; from 风): no two strokes alike — width, length, ink, dryness each their own, a few broad
   *  dark ones near the lens — and the gusts sweeping across the frame turning the rain and bunching it; the
   *  gusts' clock (s; default the film's) */
  vary?: number;
  gustClock?: number;
  seed?: number;
  /** a soft ellipse on the screen's sheet (mm, y up) the rain is mostly kept off — few drops there, finer and fainter:
   *  the title's paper (duanqiao.ts TITLE_INK), which the painted rain keeps off too */
  clear?: { x: number; y: number; rx: number; ry: number } | null;
}

/** what is drawn this frame */
export interface FlightScene {
  focus: number;
  snow?: Snow | null;
  rain?: Rain | null;
  marks?: Mark[];
  /** a drop of 胭脂 run out into the paper (她): from `p` (world m), out to `r` frame heights, how much (0 … 1: the
   *  pigment at its middle); how far the picture under it has come through it, in patches (0 … 1) */
  bloom?: { p: V3; r: number; amount: number; seed?: number; clear?: number } | null;
}

/** the rain's knobs */
export const RAIN = {
  /** a cell of its lattice, over the octave's focus distance */
  cell: 0.05,
  /** the cells that hold a drop (× amount; thinned in the curtains' gaps) */
  density: 0.5,
  /** a streak's width at the focus (px at 540 lines): nearer, wider and paler; never under a hair */
  width: 1.0,
  /** drawn from near × focus out to far × focus, the farther half going into the mist */
  near: 0.07,
  far: 1.6,
  /** what a streak lays at its full width: 淡墨 in the paper, 蛤粉 on the face */
  ink: 0.07,
  fen: 0.1,
  /** the curtains: their scale (× focus; taller than wide), how much thinner the rain is between them (0 … 1) */
  curtainL: 0.5,
  curtain: 0.75,
  /** the brush the streaks are dragged with (px at 540 lines): how often a hair breaks along it */
  brush: 6,
  /** the share of its hairs a streak's ink takes (飞白 below 1) */
  hairs: 0.7,
  /** the exposure a streak shows (s; each drop's 0.6 … 1.4 × it), and how far its slant is its own (rad, ±) */
  exposure: 0.06,
  slant: 0.05,
  /** a ring on the water: how wide it spreads (× its source's cell), how often a source rings (s) and how long a ring
   *  lasts, its line's ink */
  ring: 0.8,
  ringEvery: 1.0,
  ringLife: 0.7,
  ringInk: 0.18,
};

/** the knobs (films/busuanzi-yongmei/docs/paint/flights.md §4) */
export const SNOW = {
  /** a cell of the lattice, over the octave's focus distance (≈ 12 cells across the frame at the focus) */
  cell: 0.085,
  /** the cells that hold a flake where the clumps are thick (× amount) */
  density: 0.55,
  /** a flake's size over its cell (×0.65 … 1.55 each): at the focus about 2.5 px at 540 lines */
  size: 0.034,
  /** drawn out to far × focus, the farther half fading into the mist; in from near × focus */
  far: 1.0,
  near: 0.035,
  /** 洇: full nearer than yinNear × focus, none beyond yinFar × focus */
  yinNear: 0.08,
  yinFar: 0.5,
  /** eddies: amplitude (× focus), scale (× focus), how fast they turn (1/s) */
  eddy: 0.05,
  eddyL: 0.35,
  eddyW: 0.12,
  /** clumps' scale (× focus), and the share of the cells that keep a flake in the voids between them */
  clump: 0.45,
  clumpLo: 0.3,
  /** share of flakes that are splashed drops (the rest small dots) */
  drops: 0.4,
  /** the exposure a streak shows (s), and the share of a mark's powder a long streak takes (snow, petals) */
  exposure: 0.09,
  streak: 0.85,
  petalStreak: 0.35,
  /** the wind table's step (s of the clock) */
  windDt: 1 / 30,
};

const defaultWind = (): V3 => [0.012, -0.05, 0];

/** a clock that runs, stops over `ease` s at `freeze`, and starts again over `ease` s at `restart`; `from` is where
 *  it holds (for Snow.wave) */
export function snowClock(o: { freeze?: number; restart?: number; ease?: number } = {}) {
  const e = o.ease ?? 0.3;
  const I = (x: number) => (x <= 0 ? 0 : x >= 1 ? x - 0.5 : x * x * x - (x * x * x * x) / 2);
  const clock = (t: number) => t - (o.freeze === undefined ? 0 : e * I((t - o.freeze) / e)) + (o.restart === undefined ? 0 : e * I((t - o.restart) / e));
  return { clock, from: o.freeze === undefined ? 0 : clock(o.restart ?? o.freeze + e) };
}

const MARK_FLOATS = 20;
const MAX_MARKS = 1024;
const MAX_FLAKES = 240000;
const MAX_DROPS = 160000;
const U_FLOATS = 196;
const FAMS: Family[] = ['dot', 'drop', 'blot', 'petal', 'red'];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Flights {
  /** the layer: two frames tall — the frame's size on top (淡墨, 蛤粉, 墨, 胭脂), the leaves' dyes below it (花青, 赭石,
   *  藤黄: painting.wgsl reads them a frame's height down) */
  texture!: GPUTexture;
  private u: Uniforms;
  private layout: GPUBindGroupLayout;
  private pipes: { snow: GPURenderPipeline; rain: GPURenderPipeline; ring: GPURenderPipeline; mark: GPURenderPipeline; leaf: GPURenderPipeline; refl: GPURenderPipeline; bloom: GPURenderPipeline };
  private markBuf: GPUBuffer;
  private markData = new Float32Array(MAX_MARKS * MARK_FLOATS);
  private windBuf: GPUBuffer | null = null;
  private windFor: { fn: unknown; span: number; table: Float32Array } | null = null;
  private relief: GPUTexture;
  private sampC: GPUSampler;
  private sampR: GPUSampler;
  private group: GPUBindGroup | null = null;

  private constructor(
    private gpu: Gpu,
    private dian: BakedLevel,
    private ban: BakedLevel,
    relief: { data: Uint8Array; rows: number; cols: number },
  ) {
    const d = gpu.device;
    this.u = new Uniforms(d, U_FLOATS, 'flights');
    const tex = { sampleType: 'float' } as const;
    const vf = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.layout = d.createBindGroupLayout({
      label: 'flights',
      entries: [
        { binding: 0, visibility: vf, buffer: { type: 'uniform' } },
        { binding: 1, visibility: vf, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: vf, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: vf, texture: tex },
        { binding: 4, visibility: vf, texture: tex },
        { binding: 5, visibility: vf, texture: tex },
        { binding: 6, visibility: vf, sampler: {} },
        { binding: 7, visibility: vf, sampler: {} },
      ],
    });
    const module = shaderModule(d, 'yongmei/flights.wgsl');
    const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
    const layout = d.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const mk = (vs: string, fs: string) => d.createRenderPipeline({
      label: `flights:${vs}`, layout,
      vertex: { module, entryPoint: vs },
      fragment: { module, entryPoint: fs, targets: [{ format: 'rgba16float', blend: { color: add, alpha: add } }] },
      primitive: { topology: 'triangle-list' },
    });
    this.pipes = { snow: mk('vs_snow', 'fs_mark'), rain: mk('vs_rain', 'fs_rain'), ring: mk('vs_ring', 'fs_rain'), mark: mk('vs_mark', 'fs_mark'), leaf: mk('vs_leaf', 'fs_mark'), refl: mk('vs_refl', 'fs_refl'), bloom: mk('vs_bloom', 'fs_bloom') };
    this.markBuf = d.createBuffer({ size: this.markData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'flights-marks' });
    // the relief with its mips (box means: a pixel that spans many rows reads their mean)
    const mips = Math.floor(Math.log2(Math.min(relief.cols, relief.rows))) + 1;
    this.relief = d.createTexture({ size: [relief.cols, relief.rows], mipLevelCount: mips, format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'flights-relief' });
    let lv = relief.data, w = relief.cols, h = relief.rows;
    for (let m = 0; m < mips; m++) {
      // (rows padded to 256 bytes, as writeTexture asks)
      const bpr = Math.ceil(w / 256) * 256, buf = new Uint8Array(bpr * h);
      for (let y = 0; y < h; y++) buf.set(lv.subarray(y * w, y * w + w), y * bpr);
      d.queue.writeTexture({ texture: this.relief, mipLevel: m }, buf, { bytesPerRow: bpr }, [w, h]);
      const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1), nx = new Uint8Array(w2 * h2);
      for (let y = 0; y < h2; y++)
        for (let x = 0; x < w2; x++)
          nx[y * w2 + x] = Math.round((lv[2 * y * w + 2 * x] + lv[2 * y * w + 2 * x + 1] + lv[(2 * y + 1) * w + 2 * x] + lv[(2 * y + 1) * w + 2 * x + 1]) / 4);
      lv = nx;
      w = w2;
      h = h2;
    }
    this.sampC = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.sampR = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.resize(16, 16);
  }

  /** the atlas from the bake cache (or baked now: a minute or so on the mini) and the brush relief */
  static async create(kit: PaintKit): Promise<Flights> {
    const plan = tanfenPlan();
    const lv = (id: string) => plan.levels.find((l) => l.id === id)!;
    const [dian, ban, relief] = await Promise.all([bakedLevel(kit, lv('dian')), bakedLevel(kit, lv('ban')), loadRelief()]);
    return new Flights(kit.gpu, dian!, ban!, relief);
  }

  private resize(w: number, h: number) {
    if (this.texture && this.texture.width === w && this.texture.height === 2 * h) return;
    this.texture?.destroy();
    this.texture = this.gpu.device.createTexture({
      size: [w, 2 * h], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'flights',
    });
  }

  /** the mean wind's displacement table (focus distances, every windDt s of the clock), integrated once a function */
  private windTable(snow: Snow | null | undefined) {
    const fn = snow?.wind ?? defaultWind, span = snow?.span ?? 90;
    if (this.windFor && this.windFor.fn === fn && this.windFor.span === span) return this.windFor.table;
    const dt = SNOW.windDt, n = Math.ceil(span / dt) + 2;
    const table = new Float32Array(4 * n);
    let p: V3 = [0, 0, 0];
    for (let i = 1; i < n; i++) {
      const w = fn((i - 0.5) * dt);
      p = [p[0] + w[0] * dt, p[1] + w[1] * dt, p[2] + w[2] * dt];
      table.set(p, 4 * i);
    }
    this.windFor = { fn, span, table };
    this.windBuf?.destroy();
    this.windBuf = this.gpu.device.createBuffer({ size: table.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'flights-wind' });
    this.gpu.device.queue.writeBuffer(this.windBuf, 0, table);
    this.group = null;
    return table;
  }

  /** the layer for this frame; pass it to PaintingPass.draw */
  draw(enc: GPUCommandEncoder, f: FrameInfo, view: View, eye: Eye, scene: FlightScene): GPUTexture {
    const d = this.gpu.device;
    this.resize(f.width, f.height);
    this.dian.update(enc, 1e9);
    this.ban.update(enc, 1e9);
    const snow = scene.snow && scene.snow.amount > 0 ? scene.snow : null;
    const table = this.windTable(scene.snow);
    const t = f.frameTime;
    const W = f.width, H = f.height;
    const pixMm = view.field / W;
    const Fmm = SCREEN.h / 2 / Math.tan(eye.fov / 2);
    const aPx = Fmm / pixMm;
    const ox = W / 2 + (SCREEN.w / 2 - view.cx) / pixMm - f.jitter[0];
    const oy = H / 2 - (SCREEN.h / 2 - view.cy) / pixMm - f.jitter[1];
    const F = scene.focus;
    const u = this.u;
    u.data.fill(0);
    u.set(0, W, H, pixMm, aPx).set(4, ox, oy, eye.ax, eye.ay).set(8, eye.x, eye.y, eye.z, F);
    // the families: which level and row, the tile over the mark's size, the mark's share of the tile's area
    FAMS.forEach((fam, i) => {
      const Fm = FAMILY[fam], tile = TILE_CELLS * ATLAS[Fm.level].cell, r = Fm.mm / tile;
      u.set(84 + 4 * i, Fm.level === 'dian' ? 0 : 1, Fm.row, tile / Fm.mm, (Math.PI / 4) * r * r * (Fm.level === 'ban' ? 0.9 : 1));
    });
    u.set(104, ATLAS.dian.cols, ATLAS.dian.rows, ATLAS.ban.cols, ATLAS.ban.rows);
    const roll = view.roll ?? 0, rc = Math.cos(roll), rs = Math.sin(roll);
    u.set(36, roll, t, 0, SNOW.drops);
    u.set(40, SNOW.exposure, SNOW.petalStreak, 0, snow?.clumpLo ?? SNOW.clumpLo);
    u.set(32, SNOW.windDt, table.length / 4, snow?.seed ?? 1, SNOW.streak);
    u.set(24, snow?.far ?? SNOW.far, SNOW.near, SNOW.yinNear, SNOW.yinFar);

    // the screen's sheet in slopes from the lens axis (the box round the frame as the roll turns it)
    const hh = (view.field / 2) * (H / W);
    const hw = (view.field / 2) * rc + hh * Math.abs(rs), hv = (view.field / 2) * Math.abs(rs) + hh * rc;
    const qx = [(view.cx - hw - SCREEN.w / 2) / Fmm, (view.cx + hw - SCREEN.w / 2) / Fmm];
    const qy = [(view.cy - hv - SCREEN.h / 2) / Fmm, (view.cy + hv - SCREEN.h / 2) / Fmm];
    // the lattice's cells (size c, the lattice moved by P) round what the camera sees from Dn to Df, with m spare
    // all round: the first cell and how many each way (fewer, evenly, if there are more than max)
    const cells = (P: number[], c: number, Dn: number, Df: number, m: number, max: number, what: string) => {
      const lo = [Infinity, Infinity, eye.z - Df], hi = [-Infinity, -Infinity, eye.z - Dn];
      for (const D of [Dn, Df])
        for (const sx of qx)
          for (const sy of qy) {
            const x = eye.x + D * (eye.ax + sx), y = eye.y + D * (eye.ay + sy);
            lo[0] = Math.min(lo[0], x);
            hi[0] = Math.max(hi[0], x);
            lo[1] = Math.min(lo[1], y);
            hi[1] = Math.max(hi[1], y);
          }
      const i0 = [0, 1, 2].map((a) => Math.floor((lo[a] - P[a]) / c) - m);
      const i1 = [0, 1, 2].map((a) => Math.ceil((hi[a] - P[a]) / c) + m);
      let n = [0, 1, 2].map((a) => Math.max(1, i1[a] - i0[a]));
      if (n[0] * n[1] * n[2] > max) {
        console.warn(`flights: ${what} wants ${n[0] * n[1] * n[2]} cells; thinned to ${max}`);
        const s = Math.cbrt(max / (n[0] * n[1] * n[2]));
        n = n.map((x) => Math.max(1, Math.floor(x * s)));
      }
      return { i0, n };
    };
    const L = Math.log2(F), k0 = Math.floor(L), fr = L - k0;
    const octs = [{ k: k0, w: 1 - fr }, { k: k0 + 1, w: fr }];

    // ---- the snow's octaves and the cells each may need
    let flakes = 0;
    if (snow) {
      const sigma = snow.cell ?? SNOW.cell, far = snow.far ?? SNOW.far, eddyA = snow.eddy ?? SNOW.eddy;
      const tauNow = snow.clock(t), tauThen = snow.clock(t - (snow.exposure ?? SNOW.exposure));
      const cd = snow.curtain ?? [1, 0], cl = Math.hypot(cd[0], cd[1]) || 1;
      u.set(180, cd[0] / cl, cd[1] / cl, snow.stretch ?? 1, Math.min(Math.max(snow.storm ?? 0, 0), 1));
      u.set(184, snow.near ?? 0, snow.streak ?? SNOW.streak, snow.elong ?? 1, snow.deep ?? 1);
      const wv = snow.wave ?? null;
      u.set(12, tauNow, tauThen, Math.min(1, snow.amount), snow.density ?? SNOW.density);
      u.set(16, ...(wv ? wv.at : [0, 0, 0]), wv ? wv.speed : 0);
      u.set(20, wv ? wv.from : 0, wv?.ease ?? 0.3, snow.size ?? SNOW.size, sigma);
      u.set(28, eddyA, SNOW.eddyL, SNOW.eddyW, snow.clump ?? SNOW.clump);
      const wAt = (tau: number): V3 => {
        const x = Math.max(0, tau) / SNOW.windDt, n = table.length / 4, i = Math.min(Math.floor(x), n - 2), fr = x - i;
        return [0, 1, 2].map((c) => table[4 * i + c] * (1 - fr) + table[4 * (i + 1) + c] * fr) as V3;
      };
      octs.forEach((o, i) => {
        // (each octave drawn over its own depths, near … far × its own focus: so each holds as many flakes on the
        // screen as the next, and the two crossfading always hold the same)
        const Fk = 2 ** o.k, c = sigma * Fk, Dn = SNOW.near * Fk * 0.7, Df = far * Fk;
        u.set(44 + 4 * i, o.k, o.w, c, Fk);
        if (o.w <= 1e-3) {
          u.setU32(60 + 4 * i + 3, flakes);
          return;
        }
        const P = wAt(tauNow).map((x) => x * Fk);
        // how far a flake may be from its cell: eddies, the exposure, the wave's lag
        let lag = 0;
        // (only once the clock has stopped: before it every flake keeps the film's clock — flights.wgsl flakeClock)
        if (wv && wv.speed > 0 && tauNow > wv.from) {
          const back = wAt(Math.max(wv.from, tauNow - (Df + Math.hypot(...sub(wv.at, [eye.x, eye.y, eye.z]))) / wv.speed));
          lag = (Math.hypot(...sub(wAt(tauNow), back)) * Fk) / c;
        }
        const m = 2 + Math.ceil((3 * eddyA * Fk) / c + lag);
        const { i0, n } = cells(P, c, Dn, Df, m, MAX_FLAKES / 2, `snow's octave ${o.k}`);
        for (let a = 0; a < 3; a++) u.setU32(52 + 4 * i + a, i0[a]);
        u.setU32(60 + 4 * i, n[0]).setU32(60 + 4 * i + 1, n[1]).setU32(60 + 4 * i + 2, n[2]).setU32(60 + 4 * i + 3, flakes);
        flakes += n[0] * n[1] * n[2];
      });
      // the clear ellipses, from the screen's sheet (mm, y up) to px, their centres turned with the frame (as
      // flights.wgsl's project)
      const clear = (snow.clear ?? []).slice(0, 4);
      clear.forEach((e, i) => {
        const sx = ox + (e.x - SCREEN.w / 2) / pixMm - W / 2, sy = oy - (e.y - SCREEN.h / 2) / pixMm - H / 2;
        u.set(68 + 4 * i, W / 2 + rc * sx + rs * sy, H / 2 + rc * sy - rs * sx, e.rx / pixMm, e.ry / pixMm);
      });
      u.set(38, clear.length);
    }

    // ---- the rain's octaves, the same way (its lattice moved by its own displacement; a streak may reach back an
    // exposure and a little more)
    const rain = scene.rain && scene.rain.amount > 0 ? scene.rain : null;
    let drops = 0, rings = 0;
    if (rain) {
      const sigma = RAIN.cell, far = rain.far ?? RAIN.far, dr = rain.drift ?? [rain.p[0], 0, rain.p[2]];
      const back = Math.hypot(...sub(rain.p, rain.p0));
      u.set(108, ...rain.p, Math.min(1, rain.amount)).set(112, ...rain.p0, rain.density ?? RAIN.density);
      u.set(116, sigma, ((rain.width ?? RAIN.width) * H) / 540, far, RAIN.near);
      u.set(120, RAIN.ink, RAIN.fen, rain.curtainL ?? RAIN.curtainL, rain.curtain ?? RAIN.curtain);
      u.set(124, ...dr, rain.seed ?? 7).set(128, (RAIN.brush * H) / 540, RAIN.hairs, rain.fu ?? 0, 0);
      u.set(132, RAIN.slant, rain.bead ?? 0, rain.vary ?? 0, rain.gustClock ?? t).set(136, rain.rings?.clock ?? t, RAIN.ringLife, RAIN.ringInk, rain.rings?.amount ?? 0);
      // (the title's paper: from the screen's sheet to px, its centre turned with the frame, as the snow's clear ones)
      if (rain.clear) {
        const e = rain.clear, sx = ox + (e.x - SCREEN.w / 2) / pixMm - W / 2, sy = oy - (e.y - SCREEN.h / 2) / pixMm - H / 2;
        u.set(176, W / 2 + rc * sx + rs * sy, H / 2 + rc * sy - rs * sx, e.rx / pixMm, e.ry / pixMm);
      }
      octs.forEach((o, i) => {
        const Fk = 2 ** o.k, c = sigma * Fk;
        u.set(140 + 4 * i, o.k, o.w, c, Fk);
        if (o.w <= 1e-3) {
          u.setU32(156 + 4 * i + 3, drops);
          return;
        }
        const P = rain.p.map((x) => x * Fk) as V3;
        const { i0, n } = cells(P, c, RAIN.near * Fk * 0.8, far * Fk, 2 + Math.ceil((1.6 * back * Fk) / c), MAX_DROPS / 2, `rain's octave ${o.k}`);
        for (let a = 0; a < 3; a++) u.setU32(148 + 4 * i + a, i0[a]);
        u.setU32(156 + 4 * i, n[0]).setU32(156 + 4 * i + 1, n[1]).setU32(156 + 4 * i + 2, n[2]).setU32(156 + 4 * i + 3, drops);
        drops += n[0] * n[1] * n[2];
      });
      // (its rings: the lattice of sources round the subject, fixed in the world)
      const R = rain.rings;
      if (R && R.amount > 0) {
        const n = Math.min(64, Math.ceil((2 * R.reach) / R.cell) + 1);
        u.set(164, ...R.at, R.reach).set(168, R.cell, RAIN.ringEvery, 0, RAIN.ring);
        u.setU32(172, n).setU32(173, n).setU32(174, Math.floor((R.at[0] - R.reach) / R.cell)).setU32(175, Math.floor((R.at[2] - R.reach) / R.cell));
        rings = n * n;
      }
    }

    // ---- the marks
    const marks = (scene.marks ?? []).slice(0, MAX_MARKS);
    const md = this.markData;
    let nRefl = 0, nLeaf = 0;
    marks.forEach((m, i) => {
      const o = i * MARK_FLOATS;
      const a = norm(m.a ?? [0, 1, 0]);
      const n = norm(m.n ?? [0, 0, 1]);
      const leaf = m.family === 'leaf';
      md.set([...m.p, m.size, ...(m.v ?? [0, 0, 0]), (m.family === 'leaf' ? FAMS.length : FAMS.indexOf(m.family)) + 0.5 * Math.min(Math.max(m.form ?? 0, 0), 0.98), ...n, m.seed >>> 0, ...a, m.amount ?? 1], o);
      // (the strength in the fraction, the shake in fiftieths above it: flights.wgsl markVO; a leaf has none, and its
      // year in the water's place)
      const rk = m.reflect && !leaf ? Math.min(Math.max(m.reflect.k ?? 1, 1e-3), 0.999) + Math.round(50 * Math.min(Math.max(m.reflect.shake ?? 0, 0), 1)) : 0;
      md.set([leaf ? m.leaf ?? 0 : m.reflect?.y ?? 0, rk, m.cup ?? 0.18, m.soft ?? 1], o + 16);
      if (m.reflect && !leaf) nRefl = i + 1;
      if (leaf) nLeaf = i + 1;
    });
    if (marks.length) d.queue.writeBuffer(this.markBuf, 0, md, 0, marks.length * MARK_FLOATS);
    u.set(42, marks.length);
    // (她's red run out over the frame)
    const bloom = scene.bloom && scene.bloom.amount > 0 ? scene.bloom : null;
    if (bloom) u.set(188, ...bloom.p, bloom.amount).set(192, bloom.r, bloom.seed ?? 3, bloom.clear ?? 0, 0);
    u.upload();

    if (!this.group)
      this.group = d.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: u.buffer } },
          { binding: 1, resource: { buffer: this.windBuf! } },
          { binding: 2, resource: { buffer: this.markBuf } },
          { binding: 3, resource: this.dian.out.createView() },
          { binding: 4, resource: this.ban.out.createView() },
          { binding: 5, resource: this.relief.createView() },
          { binding: 6, resource: this.sampC },
          { binding: 7, resource: this.sampR },
        ],
      });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.texture.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    pass.setBindGroup(0, this.group);
    pass.setViewport(0, 0, W, H, 0, 1);
    if (drops) {
      pass.setPipeline(this.pipes.rain);
      pass.draw(6, drops);
    }
    if (rings) {
      pass.setPipeline(this.pipes.ring);
      pass.draw(6, rings);
    }
    if (flakes) {
      pass.setPipeline(this.pipes.snow);
      pass.draw(6, flakes);
    }
    if (nRefl) {
      pass.setPipeline(this.pipes.refl);
      pass.draw(6, nRefl);
    }
    if (marks.length) {
      pass.setPipeline(this.pipes.mark);
      pass.draw(6, marks.length);
    }
    if (bloom) {
      pass.setPipeline(this.pipes.bloom);
      pass.draw(3, 1);
    }
    // (the leaves' dyes, a frame's height down)
    if (nLeaf) {
      pass.setViewport(0, H, W, H, 0, 1);
      pass.setPipeline(this.pipes.leaf);
      pass.draw(6, nLeaf);
    }
    pass.end();
    return this.texture;
  }
}

/** a petal mark from a pose (flight.ts Pose: p, v, n, a) */
export function petalMark(pose: { p: V3; v?: V3; n?: V3; a?: V3 }, o: { size?: number; seed?: number; red?: boolean; reflect?: Mark['reflect']; amount?: number } = {}): Mark {
  return { p: pose.p, v: pose.v, n: pose.n, a: pose.a, size: o.size ?? 0.012, family: o.red ? 'red' : 'petal', seed: o.seed ?? 0, reflect: o.reflect, amount: o.amount };
}

