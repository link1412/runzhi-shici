// A painting made live (films/busuanzi-yongmei/docs/paint/frames.md): each level of a plan (plan.ts) its own ink sim, its brush strokes
// through the brush source (brush/deposit.ts) and its washes through the wash source (media/wash.ts); and the
// painting drawn from the levels as they are (yongmei/painting.wgsl) — for the style frames (?lab=frame,
// films/busuanzi-yongmei/src/labs/frame-lab.ts) and the film's painted shots (films/busuanzi-yongmei/src/painted.ts), which lay each level where its
// sheet is on the screen.
//
// Deterministic: a level's sim steps at a fixed dt on its own clock and starts over on a backward seek. Brought a
// long way at once (a still, a seek), the sims go to the GPU in chunks (settleLevels), so no one submission holds
// minutes of work.

import { Uniforms, type Gpu } from '../../core/gpu';
import { Hash } from '../../core/hash';
import { fullscreenPipeline } from '../../core/shaders';
import { BRUSHES } from '../../brush/brush';
import { Bleed, type BleedTable } from '../../brush/bleed';
import { BrushCalib } from '../../brush/calib';
import { BrushDeposit, loadRelief, type Relief, type Stroke } from '../../brush/deposit';
import { InkSim, XUAN_INK, coarseInk, type InkParams, type InkSource } from '../../media/ink';
import { Paper } from '../../media/paper';
import { PaperLight } from '../../media/paper-light';
import { WashSource, type WashPass } from '../../media/wash';
import { HDR_FORMAT } from '../../render/renderer';
import { lightDir, type V3 } from '../../render/lens';
import type { FrameInfo } from '../../render/scene';
import type { TextLayer } from '../../render/text-layer';
import { loadOf } from '../ink';
import { compilePlan, type Kept, type Tables } from '../plum/compile';
import { wetOf } from '../plum/plan';
import { gridOf, PIGMENT_K, PIGMENT_S, type Box, type LevelPlan } from './plan';
import { passMap, type Grid } from './swath';

/** the paper lab's finest cell, which the ink constants are for */
const CELL0 = 24 / 1024;
/** cell-steps per submission while settling (about half a second of the mini's GPU): a longer command buffer
 *  starves the window server, and its watchdog panics the machine (2026-10-20) */
export const CHUNK_CELLS = 1e8;
const BRUSH_IDS = ['baiyun', 'yejin', 'yanghao', 'yejin-xi'];
/** the most levels the painting draws at once (painting.wgsl); the depth fields it binds (a level beyond them has its
 *  ink at a usual depth: the nearest 墨 levels get them first) */
export const MAX_LEVELS = 24;
const DEPTH_SLOTS = 14;

/** what the levels and the painting share: the paper and its light, the brush's relief, its tables, the strokes
 *  compiled ahead (tools/frame/compile.ts); `key`, the paper, tables and relief hashed (for the bakes, baked.ts) */
export class PaintKit {
  private constructor(
    readonly gpu: Gpu,
    readonly paper: Paper,
    readonly light: PaperLight,
    readonly relief: Relief,
    readonly tables: Tables,
    readonly kept: Record<string, Kept>,
    readonly key: string,
  ) {}

  static async load(gpu: Gpu) {
    const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [relief, kept, ...tabs] = await Promise.all([
      loadRelief(),
      json('/assets/brush/strokes-frame.json'),
      ...BRUSH_IDS.flatMap((b) => [json(`/assets/brush/calib-${b}.json`), json(`/assets/brush/bleed-${b}.json`)]),
    ]);
    const tables: Tables = { calib: {}, bleed: {} };
    BRUSH_IDS.forEach((b, i) => {
      if (tabs[2 * i]) tables.calib[b] = new BrushCalib(tabs[2 * i]);
      if (tabs[2 * i + 1]) tables.bleed[b] = new Bleed(tabs[2 * i + 1] as BleedTable);
    });
    // a 96 × 54 mm tile of 单宣 at 23 µm texels, repeating over the sheet
    const paper = new Paper(gpu, { widthMm: 96, heightMm: 54, texW: 4096, texH: 2304, seed: 23 });
    await paper.generate();
    const key = new Hash().text(JSON.stringify(paper.spec)).text(JSON.stringify(tabs)).words((relief as Relief).data).hex();
    return new PaintKit(gpu, paper, new PaperLight(gpu, paper), relief as Relief, tables, kept ?? {}, key);
  }

  /** a level's brush strokes, compiled (from what was kept where it matches), each hand's one after another */
  strokesOf(l: LevelPlan): Stroke[] {
    const clock = new Map<string, number>();
    let stale = 0;
    const out = l.strokes.map((p) => {
      const { c, fresh } = compilePlan(p, this.tables, this.kept[p.id], 2);
      if (fresh) stale++;
      const hand = p.hand ?? p.brush, t0 = Math.max(p.after ?? 0, (clock.get(hand) ?? 0.3 - (p.gap ?? 0.15)) + (p.gap ?? 0.15));
      clock.set(hand, t0 + c.T);
      return {
        spec: BRUSHES[p.brush], T: c.T, t0, pose: c.pose, brush: p.hand ?? p.brush, wet: wetOf(p),
        ...(p.dip === false ? {} : { load: p.ink ? { ...p.ink, sat: wetOf(p) } : loadOf(p.tone, wetOf(p)) }),
      } satisfies Stroke;
    });
    if (stale) console.warn(`painting: ${l.id}: ${stale} strokes not in assets/brush/strokes-frame.json as they are now; compiled here (tools/frame/compile.ts)`);
    return out;
  }
}

/** what a level's run follows from: its grid and its ink, its strokes compiled and timed, its washes laid, when it
 *  dries and when its clock stops (its last stroke's or wash's end, `last`, if the plan says no more) */
export interface LevelInputs {
  plan: LevelPlan;
  grid: Grid;
  params: InkParams;
  strokes: Stroke[];
  washes: WashPass[];
  last: number;
  dry?: { start: number; ramp: number };
  end?: number;
}

export function levelInputs(kit: PaintKit, l: LevelPlan): LevelInputs {
  const g = gridOf(l);
  const strokes = l.strokes.length ? kit.strokesOf(l) : [];
  let last = 0;
  for (const s of strokes) last = Math.max(last, s.t0 + s.T);
  for (const d of l.drops ?? []) last = Math.max(last, d.t + 0.3);
  const washes = l.washes.map((w) => {
    const map = passMap(g);
    const t1 = w.lay(map, g);
    last = Math.max(last, t1 + (w.dur ?? 0.35));
    return { map, t0: w.t0, t1, dur: w.dur, rate: w.rate, pour: w.pour };
  });
  // when it dries and when it is done: as planned, or after its last stroke
  const dry = l.settle ? { start: last + l.settle.wait, ramp: l.settle.ramp } : l.dry;
  const end = l.settle ? last + l.settle.wait + l.settle.ramp + l.settle.hold : l.endAfter !== undefined ? last + l.endAfter : l.end;
  const params = coarseInk({ ...XUAN_INK }, l.cell / CELL0, 1.5);
  return { plan: l, grid: g, params: l.solute === undefined ? params : { ...params, solute: l.solute }, strokes, washes, last, dry, end };
}

/** a level as the painting draws it: its plan, and its fields as they are (ink_sim.wgsl's out and depth, with their
 *  mips), over `size` (mm) of its sheet from its box's corner */
export interface PaintLevel {
  readonly plan: LevelPlan;
  readonly out: GPUTexture;
  readonly depth: GPUTexture | null;
  readonly size: [number, number];
}

/** a level of a painting, live: its sim and its sources; its clock runs from its start until it is done */
export class LiveLevel implements PaintLevel {
  readonly ink: InkSim;
  readonly dep: BrushDeposit | null = null;
  /** its clock stops here (s) */
  readonly end: number | undefined;
  private packed = -1;

  constructor(
    kit: PaintKit,
    readonly plan: LevelPlan,
    x = levelInputs(kit, plan),
  ) {
    const l = plan, g = x.grid;
    this.ink = new InkSim(kit.gpu, kit.paper, {
      W: g.W, H: g.H, simMin: [l.box.x0, l.box.y0], simSize: [g.W * l.cell, g.H * l.cell],
      params: x.params, satellites: !!l.drops?.length, depth: true,
    });
    this.ink.beadIters = 40;
    const sources: InkSource[] = [];
    if (x.strokes.length) {
      this.dep = new BrushDeposit(kit.gpu, x.strokes, kit.relief);
      sources.push(this.dep);
    }
    if (x.washes.length) sources.push(new WashSource(kit.gpu, x.washes));
    this.ink.setSources(sources);
    if (l.drops?.length) this.ink.setDrops(l.drops);
    this.end = x.end;
    if (x.dry) this.ink.setDrying(x.dry.start, x.dry.ramp);
    if (l.bind) this.ink.setFixBase(XUAN_INK.fixBase, l.bind);
  }

  get out() {
    return this.ink.out;
  }

  get depth() {
    return this.ink.depth;
  }

  /** its own clock when the painting's is at t */
  time(t: number) {
    return Math.min(Math.max(0, t - this.plan.start), this.end ?? 1e9);
  }

  /** the sim brought to the painting's time t, and its textures repacked if it moved */
  update(enc: GPUCommandEncoder, t: number) {
    const lt = this.time(t);
    this.ink.advanceTo(enc, lt);
    if (this.ink.steps !== this.packed) {
      this.ink.pack(enc, lt);
      this.packed = this.ink.steps;
    }
  }

  /** its sim's size on its sheet (mm) */
  get size(): [number, number] {
    return [this.ink.W * this.plan.cell, this.ink.H * this.plan.cell];
  }

  /** destroy its GPU buffers and textures */
  free() {
    for (const o of [this.ink, this.dep]) {
      if (!o) continue;
      for (const v of Object.values(o)) {
        const list = Array.isArray(v) ? v : [v];
        for (const x of list) if (x instanceof GPUBuffer || x instanceof GPUTexture) x.destroy();
      }
    }
  }
}

/** bring each level to the painting's time given with it, a chunk of steps per submission; then the brushes' water
 *  as it is (deposit.ts read) */
export async function settleLevels(gpu: Gpu, list: [LiveLevel, number][]) {
  const d = gpu.device;
  for (const [l, t] of list) {
    const lt = l.time(t);
    for (;;) {
      const enc = d.createCommandEncoder();
      const left = l.ink.advanceTo(enc, lt, Math.max(8, Math.floor(CHUNK_CELLS / (l.ink.W * l.ink.H))));
      d.queue.submit([enc.finish()]);
      await d.queue.onSubmittedWorkDone();
      if (left <= 0) break;
    }
  }
  for (const [l] of list) if (l.dep) await l.dep.read();
}

/** a level as the painting lays it on the screen's sheet: where its sim's box lies (mm, y up), how much of it shows,
 *  how much of what lies behind it its painted part hides (the levels go nearest first); an inset over it — a sheet
 *  at another scale laid into it — which hides it by k where it shows; and its own sheet's rectangle, if it is a
 *  sheet laid into another, outside which it gives way to that one. Each sheet's shape is its rectangle feathered
 *  inward by `feather` mm, within a ragged rounded square of radius `shape` (painting.wgsl sheetShape; default:
 *  the rectangle alone). `lod`: coarser mips than the pixel asks for (a card out of focus). `body`: the body of the
 *  card this level ends — a mask in the body atlas (body.ts) over `rect` on the screen — which hides what lies behind
 *  it by k (and its rim by rim). A level of null is the body alone (a bank of mist) */
export interface Placed {
  level: PaintLevel | null;
  rect: Box;
  opacity?: number;
  hides?: number;
  inset?: { rect: Box; k: number; shape?: number };
  sheet?: Box;
  shape?: number;
  feather?: number;
  lod?: number;
  /** `th`: the mask read as a density, hiding only where it is over th (holes opening from its thinnest as th rises);
   *  `grain`: how much of a part just opening goes by a grain on the body's texels (thinned, not paled: 0.55) rather
   *  than fading; `inkGoes`: the level it rides with shows its ink only where the body still hides (a bank of cloud
   *  opening, its ink going with it); `band`: how much of the density opens at once about th (default 0.3; less, a
   *  torn edge) */
  body?: { rect: Box; uv: [number, number, number, number]; k: number; rim?: number; th?: number; grain?: number; inkGoes?: boolean; band?: number };
  /** lit by the sun where the front has passed (Look.sun), else in its shade: 1 by Look.front, 2 by front2; or where
   *  the edge lies for it (along the front's direction, mm), its card's own */
  sun?: number;
  sunEdge?: number;
  /** how far over its sun's edge the first light's warmth reaches for it (mm on the screen; default none) */
  sunGlow?: number;
  /** its card's depth (m along the view), where the painting has a world in three dimensions (films/busuanzi-yongmei/src/shan.ts):
   *  nearer than the world at a pixel, it comes before it there; default behind it (the sky) */
  depth?: number;
  /** how much its ink a flash behind it (Look.bolt) lights through (0 … 1: a far bank of cloud gone to light, a near
   *  one a silhouette against it) — but where its body's rim channel says the cliff is (painting.wgsl) */
  lit?: number;
  /** how much its ink hides the flights layer behind it (0 … 1): a near tree in front of the rain */
  overRain?: number;
}

/** the frame: its centre and width on the screen's sheet (mm), and the camera's roll (rad: the picture turned about
 *  the frame's centre, + counter-clockwise) */
export interface View {
  cx: number;
  cy: number;
  field: number;
  roll?: number;
}

/** how it is seen: night (0 day … 1 the rods' world), exposure; 蛤粉's scattering if not its own */
export interface Look {
  night?: number;
  exposure?: number;
  fenS?: number;
  /** the grade: exposure × (default 1), contrast (c^(1 + k): the shadows crushed), 烘托 (the frame's edge darkened),
   *  a flash (bright adaptation: brighter, the shadows lifted a little) */
  tone?: [number, number, number, number];
  /** the sunlight's edge on the screen: the direction toward the lit side, the edge's place along it (screen mm), its
   *  width (mm; ≤ 0: no edge, all of it shade) — for the levels flagged sun 1; and its place for those flagged 2 (a
   *  card at another depth: the edge is level in the world, so it lies elsewhere on the screen) */
  front?: [number, number, number, number];
  front2?: number;
  /** a warm grade over the whole frame (0 none, 1 the morning's: the blue held back) */
  warm?: number;
  /** the first light's warmth over the sun's edge (0 none … 1), on the levels that say how far it reaches (sunGlow) */
  glow?: number;
  /** what the levels flagged `sun` (Placed) look like in the sun: gain, warmth; and in its shade: night (< 0: the
   *  frame's), gain */
  sun?: [number, number, number, number];
  /** the paper's grain (1, absent: the lab's; less, its fibres' own shading and their hold on the ink evened out) */
  grain?: number;
  /** the light let go at the end (0 none … 1 black): as a lamp turned down — the edges a little first, the paper's
   *  warmth going with it, even to the eye (painting.wgsl) */
  dim?: number;
  /** a flash of lightning behind the picture (0 none … 1): the paper's light let through the thin ink (painting.wgsl) */
  bolt?: number;
  /** snow blown across the whole frame (painting.wgsl spindrift): its course (0 none; its front up the frame by 1, its
   *  tail by 2) and the time that drives it (s) */
  drift?: [number, number];
  /** a last of the blown snow held over one place (painting.wgsl): its middle (screen mm, y up), its reach (mm), how
   *  much (0 none … 1) */
  veil?: [number, number, number, number];
}

const WARM: V3 = [1.0, 0.94, 0.84];

/** writing on one of the levels' sheets (films/busuanzi-yongmei/src/inscription.ts): it shows as the sheet of `level` (that entry's
 *  card: its weight `k`, its inset and sheet's shape, what is nearer) — the ink (calligraphy.wgsl's channels, with
 *  mips) soaked into the paper as the levels' 墨 is, `inkK` at full density, over `rect` on the screen; a seal's
 *  impression (a: its red) of 朱砂 on the face, `sealK` of it, read `spread` mips coarser as it spreads */
export interface Written {
  level: number;
  k: number;
  ink: GPUTexture;
  rect: Box;
  inkK: number;
  seal: GPUTexture;
  sealRect: Box;
  sealK: number;
  /** its colour: absorption per unit (rgb) and scattering (印泥: 朱砂 ground in oil, deeper than the dry pigment) */
  sealKS: [number, number, number, number];
  spread: number;
}

/** the painting drawn from its levels (painting.wgsl, the optics of paper_lab.wgsl) */
export class PaintingPass {
  private pipe: GPURenderPipeline;
  private overlay: GPURenderPipeline;
  private u: Uniforms;
  private sampler: GPUSampler;
  private samplerC: GPUSampler;
  private blank: GPUTexture;
  private noBodies: GPUTexture;
  private noWorld: GPUTexture;

  constructor(private kit: PaintKit) {
    const d = kit.gpu.device;
    this.pipe = fullscreenPipeline(d, 'yongmei/painting.wgsl', HDR_FORMAT);
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.overlay = fullscreenPipeline(d, 'yongmei/overlay2d.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.u = new Uniforms(d, 44 + 12 * 4 * MAX_LEVELS + 8 + 20 + 16 + 12, 'painting');
    this.blank = d.createTexture({ size: [4, 4], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'no-ink' });
    this.noBodies = d.createTexture({ size: [4, 4], format: 'rg8unorm', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'no-bodies' });
    this.noWorld = d.createTexture({ size: [4, 4], format: 'rgba32uint', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'no-world' });
    this.sampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.samplerC = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  }

  /** the levels drawn, nearest first; `bodies` the body atlas their bodies are in (body.ts); `flights` the layer of
   *  things that fly over them all, at the target's size (films/busuanzi-yongmei/src/flights.ts); `written` what is written on one
   *  of their sheets (the 题画 and its seal); `world` the world in three dimensions, painted (films/busuanzi-yongmei/src/shan.ts),
   *  at the target's size, laid in among the levels by their cards' depths */
  draw(
    enc: GPUCommandEncoder, target: GPUTextureView, f: FrameInfo, view: View, placed: Placed[], look: Look = {}, bodies?: GPUTexture, flights?: GPUTexture,
    written?: Written | null, world?: GPUTexture | null,
  ) {
    if (placed.length > MAX_LEVELS) throw new Error(`painting: ${placed.length} levels at once (painting.wgsl draws ${MAX_LEVELS})`);
    const { paper, light } = this.kit;
    const L = lightDir(35, 165);
    const hScale = 1.0, hCap = 0.03;
    light.update(enc, { L, soft: 0.35, hScale, hCap });
    const roi = paper.spec.roi;
    // (paper_lab's look, as ?lab=brushink sets it)
    this.u
      .set(0, f.width, f.height, f.jitter[0], f.jitter[1])
      .set(4, view.cx, view.cy, view.field, look.exposure ?? 1.3)
      .set(8, ...L, 2.0)
      .set(12, ...WARM, 0.22)
      .set(16, 0.82, 1.0, 0.22, placed.length)
      .set(20, roi.x, roi.y, roi.w, roi.h)
      .set(24, 1 / paper.spec.texW, 1 / paper.spec.texH, hScale, hCap)
      .set(28, 0.012, 0.018, 0.034, 0.23)
      .set(32, 0.4, 0.35, 0.25, 0.35)
      .set(36, 7.5, 7.2, 6.6, 2.2)
      .set(40, look.night ?? 0, flights ? 1 : 0, view.roll ?? 0, look.grain ?? 1);
    const N = MAX_LEVELS, at = (i: number, k: number) => 44 + 4 * (N * i + k);
    // (the depth fields bound: the 墨 levels', nearest first, then the others' — each level's slot, each slot's level)
    const slot = new Map<number, number>(), inSlot: number[] = [];
    for (const ink of [true, false])
      placed.forEach((p, k) => {
        if (p.level?.depth && ((p.level.plan.pigment ?? '墨') === '墨') === ink && inSlot.length < DEPTH_SLOTS) slot.set(k, inSlot.push(k) - 1);
      });
    placed.forEach((p, k) => {
      const l = p.level?.plan, pg = l?.pigment ?? '墨';
      this.u.set(at(0, k), p.rect.x0, p.rect.y0, p.rect.w, p.rect.h);
      // its pigment's absorption, and its scattering if it lies on the face (蛤粉); its fine part's, if that is
      // another pigment (over 蛤粉: what is drawn on the white, 墨 unless it says)
      this.u.set(at(1, k), ...PIGMENT_K[pg], pg === '蛤粉' ? look.fenS || PIGMENT_S[pg]! : (PIGMENT_S[pg] ?? 0));
      this.u.set(at(2, k), ...PIGMENT_K[l?.fine ?? (pg === '蛤粉' ? '墨' : pg)], 0);
      this.u.set(at(3, k), p.level ? (p.opacity ?? 1) : 0, p.hides ?? 0, p.inset?.k ?? 0, p.feather ?? 1);
      const m = p.inset?.rect, sh = p.sheet, b = p.body;
      this.u.set(at(4, k), m?.x0 ?? 0, m?.y0 ?? 0, m?.w ?? 0, m?.h ?? 0);
      this.u.set(at(5, k), sh?.x0 ?? 0, sh?.y0 ?? 0, sh?.w ?? 0, sh?.h ?? 0);
      this.u.set(at(6, k), p.shape ?? 9, p.inset?.shape ?? 9, p.lod ?? 0, slot.get(k) ?? -1);
      this.u.set(at(7, k), ...(b?.uv ?? [0, 0, 0, 0]));
      this.u.set(at(8, k), b?.rect.x0 ?? 0, b?.rect.y0 ?? 0, b?.rect.w ?? 1, b?.rect.h ?? 1);
      this.u.set(at(9, k), b ? b.k : 0, b?.rim ?? 0, p.sun ?? 0, b?.th !== undefined ? b.th + 2 : 0);
      this.u.set(at(10, k), p.sunEdge ?? (p.sun === 2 ? (look.front2 ?? look.front?.[2] ?? 0) : (look.front?.[2] ?? 0)), p.sunGlow ?? 0, b?.grain ?? 0.55, b?.inkGoes && p.level ? 1 : 0);
      this.u.set(at(11, k), b?.band ?? 0.3, p.depth ?? 1e9, p.overRain ?? 0, p.lit ?? 0);
    });
    this.u.set(at(12, 0), ...PIGMENT_K['蛤粉'], look.fenS || PIGMENT_S['蛤粉']!).set(at(12, 0) + 4, ...PIGMENT_K['胭朱'], 0);
    const w = written && written.level < placed.length ? written : null, wr = w?.rect, sr = w?.sealRect;
    this.u
      .set(at(12, 0) + 8, w ? w.level : -1, w?.k ?? 0, w?.inkK ?? 0, w?.sealK ?? 0)
      .set(at(12, 0) + 12, wr?.x0 ?? 0, wr?.y0 ?? 0, wr?.w ?? 1, wr?.h ?? 1)
      .set(at(12, 0) + 16, sr?.x0 ?? 0, sr?.y0 ?? 0, sr?.w ?? 1, sr?.h ?? 1)
      .set(at(12, 0) + 20, ...(w?.sealKS ?? [...PIGMENT_K['朱砂'], PIGMENT_S['朱砂']!]))
      .set(at(12, 0) + 24, w?.spread ?? 0, look.veil?.[0] ?? 0, look.veil?.[1] ?? 0, look.veil?.[2] ?? 0)
      .set(at(12, 0) + 28, ...(look.tone ?? [1, 0, 0, 0]))
      .set(at(12, 0) + 32, ...(look.front ?? [0, 1, 0, 0]))
      .set(at(12, 0) + 36, ...(look.sun ?? [1, 0, -1, 1]))
      .set(at(12, 0) + 40, look.front2 ?? look.front?.[2] ?? 0, look.warm ?? 0, look.glow ?? 0, look.dim ?? 0)
      .set(at(12, 0) + 44, world ? 1 : 0, look.bolt ?? 0, look.drift?.[0] ?? 0, look.drift?.[1] ?? 0)
      .set(at(12, 0) + 48, ...PIGMENT_K['花青'], look.veil?.[3] ?? 0)
      .set(at(12, 0) + 52, ...PIGMENT_K['赭石'], 0);
    this.u.upload();
    const blank = this.blank.createView();
    const lv = (k: number) => placed[k]?.level;
    const bg = this.kit.gpu.device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: paper.a.createView() },
        { binding: 2, resource: paper.b.createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: light.E.createView() },
        { binding: 5, resource: light.E1.createView() },
        { binding: 6, resource: light.E2.createView() },
        { binding: 7, resource: this.samplerC },
        ...Array.from({ length: MAX_LEVELS }, (_, k) => ({ binding: 8 + k, resource: lv(k)?.out.createView() ?? blank })),
        ...Array.from({ length: DEPTH_SLOTS }, (_, j) => ({ binding: 8 + MAX_LEVELS + j, resource: lv(inSlot[j])?.depth?.createView() ?? blank })),
        { binding: 8 + MAX_LEVELS + DEPTH_SLOTS, resource: (bodies ?? this.noBodies).createView() },
        { binding: 9 + MAX_LEVELS + DEPTH_SLOTS, resource: flights?.createView() ?? blank },
        { binding: 10 + MAX_LEVELS + DEPTH_SLOTS, resource: w?.ink.createView() ?? blank },
        { binding: 11 + MAX_LEVELS + DEPTH_SLOTS, resource: w?.seal.createView() ?? blank },
        { binding: 12 + MAX_LEVELS + DEPTH_SLOTS, resource: (world ?? this.noWorld).createView() },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
  }

  /** a text layer over what is drawn (premultiplied) */
  drawLayer(enc: GPUCommandEncoder, target: GPUTextureView, layer: TextLayer) {
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.overlay);
    pass.setBindGroup(0, this.kit.gpu.device.createBindGroup({
      layout: this.overlay.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: layer.texture.createView() }, { binding: 1, resource: this.samplerC }],
    }));
    pass.draw(3);
    pass.end();
  }
}
