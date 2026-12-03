// Ink spreading in xuan paper: host side of media/ink_sim.wgsl.
//
// Deterministic fixed-step simulation. `advanceTo(enc, t)` brings the state to
// sim time t (seconds since the clip's sim start): forward by stepping, backward
// by resetting and re-simulating (snapshots later, if scrubbing needs it).

import { Uniforms, type Gpu } from '../core/gpu';
import { shaderModule, shaderSource } from '../core/shaders';
import type { Paper } from './paper';
import { satellites, type Impact } from './splash';

export interface InkParams {
  /** lattice relaxation (MoXi collision blend) */
  omega: number;
  /** drying: water lost per second from a cell under dry air (lattice density units), and the
   *  fraction of it that acts before a shot's drying ramp starts */
  evapRate: number;
  evapIdle: number;
  /** vapour layer over the sheet (coarse grid, per step): sideways diffusion, uptake from wet
   *  cells, and lifetime before it leaks into the room — sets how much faster a stain's rim dries */
  vapD: number;
  vapK: number;
  vapTau: number;
  /** surface → paper absorption speed (1/s) */
  absorb: number;
  /** water capacity: base + fiber-dependent part (lattice density units) */
  capBase: number;
  capFiber: number;
  /** link blocking: base, reduction along fibers, pore-grain variation */
  blockBase: number;
  blockAniso: number;
  blockGrain: number;
  /** dry cells stay dry until a neighbour's saturation exceeds the local threshold × pinScale */
  pinScale: number;
  /** capillary suction: momentum per step per unit saturation gradient; speed limit (× ρ) */
  suction: number;
  vmax: number;
  /** below this density the flow's velocity terms fade out (thin films stop) */
  thinFilm: number;
  /** relative permeability of a link's wetter side: krMin below saturation krLo, rising to 1 at krHi */
  krMin: number;
  krLo: number;
  krHi: number;
  /** a standing puddle fills the paper under it to head × capacity */
  head: number;
  /** deep-bed filtration: fraction of suspended coarse / fine ink caught per cell of water travel */
  lambdaC: number;
  lambdaF: number;
  /** … and of coarse ink in water soaking down through the sheet from a puddle */
  lambdaZ: number;
  /** soot aggregation: the coarse catch rate grows as 1 + aggC × concentration */
  aggC: number;
  /** weight of the sheet's per-cell randomness in its pore grain (breaks lattice-aligned facets) */
  pinNoise: number;
  /** depth of one water unit, mm (calibration: the sheet holds ≈ 2 µL/cm² at capacity) */
  waterMm: number;
  /** a dry cell opens through a corner neighbour only at pinDiag × the edge threshold */
  pinDiag: number;
  /** how much denser fiber lowers the saturation a link needs to conduct (wicking along bundles) */
  wickGrain: number;
  /** … and how much a link along the local fibers needs less than one across them */
  wickAniso: number;
  /** soluble matter the first water dissolves from a cell's fibers (the tide line's material) */
  solute: number;
  /** ink the fibers of one cell can hold (coarse / fine, at average fiber density) */
  capInkC: number;
  capInkF: number;
  /** ink binding: base rate (1/s), extra when the cell loses water, fiber filtering of coarse / fine */
  fixBase: number;
  fixDry: number;
  filterC: number;
  filterF: number;
  /** seconds per step */
  dt: number;
  /** per-cell pore-grain noise on top of the paper's own (coarse grids average the paper's away) */
  cellNoise?: number;
}

/** The same paper on a grid k× coarser. Diffusive scaling — dt × k² — keeps the lattice problem the
 *  same (a stain k× fewer cells across spreads in k²× fewer steps), so the physical spreading is
 *  unchanged; catch rates per cell of travel grow k×; the vapour layer's per-step rates are kept per
 *  second; the paper's pore grain, averaged away at the coarse mip, is put back per cell. */
export function coarseInk(p: InkParams, k: number, dtPow = 2): InkParams {
  const r = k ** dtPow;
  return {
    ...p, dt: p.dt * r, lambdaC: p.lambdaC * k, lambdaF: p.lambdaF * k,
    vapK: Math.min(0.9, 1 - (1 - p.vapK) ** r), vapTau: Math.max(1.5, p.vapTau / r),
    cellNoise: k > 1 ? 0.27 : 0,
  };
}

export const XUAN_INK: InkParams = {
  omega: 1.2, absorb: 300, head: 2.2, dt: 1 / 2880,
  // pores: capacity, saturated friction, relative permeability, suction
  capBase: 0.35, capFiber: 0.55,
  blockBase: 0.01, blockAniso: 0.0, blockGrain: 0.03,
  krMin: 0.02, krLo: 0.45, krHi: 0.9,
  suction: 1.0, vmax: 0.3, thinFilm: 0.2,
  // the front: pinning, wicking along fibers, per-cell randomness
  pinScale: 0.75, pinDiag: 1.41, pinNoise: 0.9, wickGrain: 0.8, wickAniso: 0.5,
  // ink: filtration (lateral, through the sheet, aggregation), fiber capacity, binding as pores empty
  lambdaC: 0.012, lambdaF: 0.0005, lambdaZ: 0.25, aggC: 40,
  capInkC: 0.5, capInkF: 2.0, filterC: 1.5, filterF: 0.3,
  fixBase: 0.02, fixDry: 2.5,
  // standing water; tide line material; drying through the vapour layer
  waterMm: 0.0296,
  solute: 0.016,
  evapRate: 0.5, evapIdle: 0.04, vapD: 0.2, vapK: 0.06, vapTau: 34,
};

export interface Drop {
  /** landing position, paper mm */
  pos: [number, number];
  /** footprint radius, mm (laid on); for an impact, the furthest spread (default: Roisman's β·R) */
  radius?: number;
  /** water at the footprint centre (lattice density units, delivered over `dur`; laid-on drops) */
  water?: number;
  /** an impact: speed (m/s) and radius (mm) of the falling drop — it splashes into a sheet */
  vel?: number;
  R?: number;
  /** ink per unit water: coarse carbon, fine (halo) */
  inkC: number;
  inkF: number;
  /** landing time (s, sim time) and delivery duration (s; impacts: set by the splash) */
  t: number;
  dur?: number;
  /** the splash's random pattern (default: 1 + index in the list); give each drop one when the same
   *  rain is fed to several sims, so it splashes alike in all of them */
  seed?: number;
  /** which of nested sims simulates it (default: the finest whose domain holds its whole stain) —
   *  drops meant to run together on the wet sheet (one cluster) should share one */
  level?: number;
  /** an impact slanted by the wind: its stain's elongation (> 1) along +x, negative toward −x */
  oblique?: number;
}

/** how far a drop's stain will spread, mm: the wet patch holds ≈ 2 µL per cm² of 生宣, plus a margin
 *  for the splash and for the patch's irregular edge */
export function stainRadius(dr: Drop, waterMm: number) {
  const vol = dr.vel ? (4 / 3) * Math.PI * (dr.R ?? 1) ** 3 : (dr.water ?? 0) * waterMm * Math.PI * (dr.radius ?? 1) ** 2;
  return Math.sqrt(vol / (Math.PI * 0.02)) + 2;
}

/** the splash of impact drop `i` of a drop list, as media/splash.ts describes it */
export function impactOf(dr: Drop, i: number): Impact {
  const R = dr.R ?? 0, vel = dr.vel ?? 0;
  return { pos: dr.pos, radius: dr.radius ?? spreadFactor(R, vel) * R, R, vel, seed: dr.seed ?? i + 1 };
}

/** furthest spread of a drop striking a dry wall, in drop radii (Roisman 2009) */
export function spreadFactor(R: number, vel: number) {
  const D = 2 * R * 1e-3;
  const Re = (vel * D) / 1e-6;
  const We = (1000 * vel * vel * D) / 0.072;
  return 0.87 * Re ** 0.2 - 0.4 * Re ** 0.4 * We ** -0.5;
}

/** Drizzle too fine to resolve as drops, as a map over the sheet: per texel (rgba) the dampness it keeps
 *  the paper at (saturation), the ink its first water brings (coarse, fine per unit water) and when it
 *  starts (sim s); it falls for `dur` seconds as droplets of `vol` mm³, wetting at `rate` (saturation
 *  per second) wherever the paper is drier than that. */
export interface RainMap {
  data: Float32Array;
  w: number;
  h: number;
  /** paper mm */
  min: [number, number];
  size: [number, number];
  dur: number;
  vol: number;
  rate: number;
}

/** What a source of water on the sheet binds, for a step of one parity: the sim's uniforms (SimU) and the
 *  state as this step's flow left it (see ink_sim.wgsl for the layouts). */
export interface InkBuffers {
  u: GPUBuffer;
  surf: GPUBuffer;
  /** ρ, mx, my, pinned */
  macro: GPUBuffer;
  /** ρprev, suspended coarse / fine ink, solute */
  flow: GPUBuffer;
  fixd: GPUBuffer;
  /** per cell: wicking (N vec4), then capacity, pin threshold, fiber density, blocking (N vec4) */
  stat: GPUBuffer;
  /** the step counter (u32) */
  clock: GPUBuffer;
  /** the populations the step's flow reads (9 per cell), and ρ, mx, my, pinned as they were before it */
  fIn?: GPUBuffer;
  macroIn?: GPUBuffer;
  /** the beads (the step's): per cell its root, per root its sums (ink_sim.wgsl ACC: cells at root·8 + 6) */
  label?: GPUBuffer;
  beadAcc?: GPUBuffer;
}

/** Points in a step where a source may run passes of its own (InkSource.encodeAt): before the flow, after it
 *  (before the fixation), and after the beads (before any source's encode). */
export type InkStage = 'preFlow' | 'postFlow' | 'preSources';

/** Something that puts water and ink on the sheet as it goes — a brush (packages/engine/src/brush/deposit.ts). Each step
 *  it encodes its own passes after the sim's (the flow, the fixation where the drops land, the beads), so
 *  what it leaves on the surface soaks in at the next flow before the bead pass could stir it together
 *  with its neighbours: a brush's film is microns thick, and a film that thin does not flow as one body
 *  (its relaxation time goes as L⁴/h³) — only water it leaves standing, where the paper is full, does. */
export interface InkSource {
  /** bind to a sim: its buffers for even and odd steps */
  attach(sim: InkSim, bufs: [InkBuffers, InkBuffers]): void;
  /** encode step `step` (the sim's clock reads the same during it) into the sim's pass */
  encode(pass: GPUComputePassEncoder, step: number, parity: number): void;
  /** the sim starts over from step 0 */
  reset(enc: GPUCommandEncoder): void;
  /** (optional) passes of its own at a stage of step `step`, beside the sim's (a medium riding the sim's water) */
  encodeAt?(stage: InkStage, pass: GPUComputePassEncoder, step: number, parity: number): void;
}

const DROP_FLOATS = 12;

const MAX_DROPS = 32768;
const MAX_LIVE = 64;
/** mip levels of the ink fields (enough for a pixel ~100 cells across) */
const OUT_MIPS = 8;
const BEAD_PASSES = ['beadInit', 'beadMerge', 'beadSum', 'beadShare', 'beadPhiClear', 'beadPhiRed', 'beadPhiBlack', 'beadPhiMax'] as const;
type BeadPass = (typeof BEAD_PASSES)[number];

export class InkSim {
  readonly W: number;
  readonly H: number;
  readonly N: number;
  /** r = wetness, g = coarse ink, b = fine ink + glue, a = water mark coverage (see ink_sim.wgsl pack) */
  readonly out: GPUTexture;
  /** beads: surface height (water units), its coarse / fine ink per column, solute */
  readonly water: GPUTexture;
  /** (opts.depth) the ink's depth in the sheet, beside `out`: coarse and fine ink × their mean depth (share of
   *  the thickness from the painted face), the wettest the cell has been, `out`'s a (ink_sim.wgsl packDepth) */
  readonly depth: GPUTexture | null;
  /** red–black SOR sweeps for the bead shape function per pack() */
  beadIters = 200;
  steps = 0;
  /** bumped by every reset and step: the render textures are the current state while `packed` equals it (a reset
   *  and a run back to the same step leaves `steps` as it was, not what pack() last wrote) */
  version = 0;
  packed = -1;
  private f: GPUBuffer[];
  private macro: GPUBuffer[];
  private flow: GPUBuffer[];
  private surf: GPUBuffer;
  private label: GPUBuffer;
  private acc: GPUBuffer;
  private phi: GPUBuffer;
  private fixd: GPUBuffer;
  private stat: GPUBuffer;
  private clock: GPUBuffer;
  private drops: GPUBuffer;
  private vapor: GPUTexture[];
  private rainTex: GPUTexture;
  private rain: Omit<RainMap, 'data' | 'w' | 'h'> = { min: [0, 0], size: [0, 0], dur: 0, vol: 1, rate: 0 };
  private u: Uniforms;
  private pipes: Record<'prep' | 'pin' | 'vapor' | 'flowStep' | 'fixStep' | 'tick' | 'pack' | BeadPass, GPUComputePipeline>;
  private beadGroups = {} as Record<BeadPass, GPUBindGroup>;
  private groups: { pin: GPUBindGroup; vapor: GPUBindGroup; flow: GPUBindGroup; fix: GPUBindGroup }[] = [];
  private drying = { start: 1e9, ramp: 1 };
  /** ink binding once the drying has ramped in (1/s; < 0: the sheet's own) */
  private fixLapse = -1;
  private prepGroup!: GPUBindGroup;
  private tickGroup!: GPUBindGroup;
  private packGroups: GPUBindGroup[] = [];
  private packOut!: GPUBindGroup;
  private nDrops = 0;
  private maxDur = 1;
  private dropList: Drop[] = [];
  private packU: Uniforms;
  private mipPipe: GPUComputePipeline;
  private mipGroups: GPUBindGroup[] = [];
  private depthPipe: GPUComputePipeline | null = null;
  private depthGroups: GPUBindGroup[] = [];
  /** (opts.depth) the passes that keep it, around flowStep and fixStep, and their groups per parity */
  private depthSteps: { pre: GPUComputePipeline; mid: GPUComputePipeline; post: GPUComputePipeline } | null = null;
  private depthStepGroups: { pre: GPUBindGroup; mid: GPUBindGroup; post: GPUBindGroup }[] = [];
  private depthOut: GPUBindGroup | null = null;
  private depthMips: GPUBindGroup[] = [];
  private dirty = true;
  private sources: InkSource[] = [];
  /** the drops and the drizzle as last laid (hashed into inputKey) */
  private dropData = new Float32Array(0);
  private rainData = new Float32Array(4);
  /** the step the packed fields were loaded for (importPacked; −1: they are the run's own) */
  private frozenAt = -1;

  constructor(
    private gpu: Gpu,
    readonly paper: Paper,
    readonly opts: {
      W: number; H: number; simMin: [number, number]; simSize: [number, number]; params: InkParams; satellites?: boolean;
      /** keep where in the sheet's thickness the ink sits, for a renderer that layers it (`depth`); off: the
       *  sim and its outputs are as without */
      depth?: boolean;
    },
  ) {
    const d = gpu.device;
    this.W = opts.W;
    this.H = opts.H;
    this.N = this.W * this.H;
    const N = this.N;
    const sb = (bytes: number, label: string) =>
      d.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, label });
    this.f = [sb(9 * N * 4, 'ink-fA'), sb(9 * N * 4, 'ink-fB')];
    this.macro = [sb(N * 16, 'ink-macroA'), sb(N * 16, 'ink-macroB')];
    this.flow = [sb(N * 16, 'ink-flowA'), sb(N * 16, 'ink-flowB')];
    this.surf = sb(N * 16, 'ink-surf');
    this.label = sb(N * 4, 'ink-beadLabel');
    this.acc = sb(N * 32, 'ink-beadAcc');
    this.phi = sb(N * 4, 'ink-beadPhi');
    // (with depth: two further sections — the bound ink × its depth, and the step's bookkeeping: ink_sim.wgsl)
    this.fixd = sb((opts.depth ? 3 : 1) * N * 16, 'ink-fix');
    this.stat = sb(2 * N * 16, 'ink-stat');
    this.clock = sb(16, 'ink-clock');
    this.drops = sb(MAX_DROPS * DROP_FLOATS * 4, 'ink-drops');
    this.packU = new Uniforms(d, 4 + MAX_LIVE, 'ink-pack');
    const outTex = (label: string, mipLevelCount = 1) => d.createTexture({
      size: [this.W, this.H], mipLevelCount,
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
      label,
    });
    // (the ink fields with mips: a view pulled far back reads each pixel's cells averaged)
    this.out = outTex('ink-out', Math.min(OUT_MIPS, Math.floor(Math.log2(Math.min(this.W, this.H))) + 1));
    this.water = outTex('ink-water');
    this.depth = opts.depth ? outTex('ink-depth', this.out.mipLevelCount) : null;
    // vapour grid: VAPOR_DOWN (8) sim cells per texel
    const vt = (label: string) => d.createTexture({
      size: [Math.ceil(this.W / 8), Math.ceil(this.H / 8)],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      label,
    });
    this.vapor = [vt('ink-vaporA'), vt('ink-vaporB')];
    this.rainTex = this.rainTexture(1, 1, new Float32Array(4));
    this.u = new Uniforms(d, 64, 'ink');
    const mod = shaderModule(d, 'media/ink_sim.wgsl');
    const mk = (entryPoint: string) => d.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint }, label: `ink:${entryPoint}` });
    this.pipes = {
      prep: mk('prep'), pin: mk('pin'), vapor: mk('vapor'), flowStep: mk('flowStep'), fixStep: mk('fixStep'),
      tick: mk('tick'), pack: mk('pack'),
      ...Object.fromEntries(BEAD_PASSES.map((e) => [e, mk(e)])) as Record<BeadPass, GPUComputePipeline>,
    };
    const mip = shaderModule(d, 'media/mip_down.wgsl');
    this.mipPipe = d.createComputePipeline({ layout: 'auto', compute: { module: mip, entryPoint: 'down' }, label: 'ink:mip' });
    const mips = (t: GPUTexture) => Array.from({ length: t.mipLevelCount - 1 }, (_, j) => d.createBindGroup({
      layout: this.mipPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: t.createView({ baseMipLevel: j, mipLevelCount: 1 }) },
        { binding: 1, resource: t.createView({ baseMipLevel: j + 1, mipLevelCount: 1 }) },
      ],
    }));
    this.mipGroups = mips(this.out);
    if (this.depth) {
      this.depthPipe = mk('packDepth');
      this.depthSteps = { pre: mk('depthPre'), mid: mk('depthMid'), post: mk('depthPost') };
      this.depthMips = mips(this.depth);
    }
    this.buildGroups();
    this.writeUniforms();
  }

  private rainTexture(w: number, h: number, data: Float32Array) {
    const t = this.gpu.device.createTexture({
      size: [w, h], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'ink-rainMap',
    });
    this.gpu.device.queue.writeTexture({ texture: t }, data, { bytesPerRow: w * 16 }, [w, h]);
    return t;
  }

  /** Drizzle over the sheet (see RainMap); none by default. */
  setRainMap(m: RainMap | undefined) {
    this.rainData = m ? Float32Array.from([m.w, m.h, ...m.data]) : new Float32Array(4);
    this.rainTex.destroy();
    this.rainTex = m ? this.rainTexture(m.w, m.h, m.data) : this.rainTexture(1, 1, new Float32Array(4));
    this.rain = m ? { min: m.min, size: m.size, dur: m.dur, vol: m.vol, rate: m.rate } : { min: [0, 0], size: [0, 0], dur: 0, vol: 1, rate: 0 };
    this.groups = [];
    this.packGroups = [];
    this.depthGroups = [];
    this.depthStepGroups = [];
    this.buildGroups();
    this.writeUniforms();
    this.dirty = true;
  }

  private buildGroups() {
    const d = this.gpu.device;
    const sampler = d.createSampler({
      addressModeU: this.paper.seamless ? 'repeat' : 'clamp-to-edge',
      addressModeV: this.paper.seamless ? 'repeat' : 'clamp-to-edge',
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
    });
    const buf = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } });
    const U = buf(0, this.u.buffer);
    const pa = { binding: 8, resource: this.paper.a.createView() };
    const pb = { binding: 9, resource: this.paper.b.createView() };
    const sm = { binding: 10, resource: sampler };
    const smC = { binding: 19, resource: d.createSampler({ magFilter: 'linear', minFilter: 'linear' }) };
    const tex = (binding: number, t: GPUTexture) => ({ binding, resource: t.createView() });
    const g = (p: GPUComputePipeline, entries: GPUBindGroupEntry[]) => d.createBindGroup({ layout: p.getBindGroupLayout(0), entries });
    this.prepGroup = g(this.pipes.prep, [U, pa, pb, sm, buf(13, this.stat)]);
    this.tickGroup = g(this.pipes.tick, [buf(15, this.clock)]);
    const sf = buf(4, this.surf), lb = buf(20, this.label), ac = buf(21, this.acc), ph = buf(22, this.phi);
    const bg: Record<BeadPass, GPUBindGroupEntry[]> = {
      beadInit: [U, lb, ac], beadMerge: [U, sf, lb], beadSum: [U, sf, lb, ac, buf(16, this.clock)], beadShare: [U, sf, lb, ac],
      beadPhiClear: [U, ph], beadPhiRed: [U, sf, ph], beadPhiBlack: [U, sf, ph], beadPhiMax: [U, sf, lb, ac, ph],
    };
    for (const e of BEAD_PASSES) this.beadGroups[e] = g(this.pipes[e], bg[e]);
    for (let par = 0; par < 2; par++) {
      const cur = par, nxt = 1 - par;
      this.groups.push({
        pin: g(this.pipes.pin, [U, buf(3, this.macro[cur]), buf(4, this.surf), buf(14, this.stat)]),
        vapor: g(this.pipes.vapor, [U, buf(4, this.surf), buf(11, this.macro[cur]), tex(17, this.vapor[cur]), tex(18, this.vapor[nxt])]),
        flow: g(this.pipes.flowStep, [
          U, buf(1, this.f[cur]), buf(2, this.f[nxt]), buf(3, this.macro[nxt]), buf(4, this.surf), buf(5, this.flow[nxt]),
          buf(6, this.fixd), buf(11, this.macro[cur]), buf(12, this.flow[cur]), buf(14, this.stat), buf(16, this.clock),
          tex(17, this.vapor[nxt]), smC,
        ]),
        fix: g(this.pipes.fixStep, [
          U, buf(3, this.macro[nxt]), buf(4, this.surf), buf(5, this.flow[nxt]), buf(6, this.fixd), buf(7, this.drops),
          buf(14, this.stat), buf(16, this.clock), tex(23, this.rainTex),
        ]),
      });
      this.packGroups.push(g(this.pipes.pack, [
        U, buf(3, this.macro[cur]), sf, buf(5, this.flow[cur]), buf(6, this.fixd), buf(7, this.drops), buf(14, this.stat), lb, ac, ph,
        buf(24, this.packU.buffer),
      ]));
      if (this.depthPipe) {
        this.depthGroups.push(g(this.depthPipe, [U, buf(3, this.macro[cur]), sf, buf(5, this.flow[cur]), buf(6, this.fixd), buf(14, this.stat)]));
      }
      if (this.depthSteps) {
        const ds = this.depthSteps;
        this.depthStepGroups.push({
          pre: g(ds.pre, [U, sf, buf(6, this.fixd)]),
          mid: g(ds.mid, [U, buf(3, this.macro[nxt]), sf, buf(5, this.flow[nxt]), buf(6, this.fixd), buf(14, this.stat)]),
          post: g(ds.post, [U, buf(6, this.fixd)]),
        });
      }
    }
    if (this.depthPipe && this.depth) {
      this.depthOut = d.createBindGroup({
        layout: this.depthPipe.getBindGroupLayout(1),
        entries: [{ binding: 2, resource: this.depth.createView({ mipLevelCount: 1 }) }],
      });
    }
    this.packOut = d.createBindGroup({
      layout: this.pipes.pack.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: this.out.createView({ mipLevelCount: 1 }) }, { binding: 1, resource: this.water.createView() }],
    });
  }

  private writeUniforms() {
    const p = this.opts.params;
    const pr = this.paper.spec.roi;
    // the drizzle's droplets: on a coarse grid, where one would fill most of a cell, each is split so a
    // cell's dampness — and the wash its first water brings — is made of many (as on the coarsest);
    // on the finest each is a speck of its own
    const cellA = (this.opts.simSize[0] * this.opts.simSize[1]) / this.N;
    const rainVol = p.cellNoise ? Math.min(this.rain.vol, 0.03 * p.waterMm * cellA) : this.rain.vol;
    this.u
      .setU32(0, this.W).setU32(1, this.H).setU32(2, this.N).setU32(3, 0)
      .set(4, p.omega, p.evapRate, p.evapIdle, p.absorb)
      .set(8, p.capBase, p.capFiber, p.blockBase, p.blockAniso)
      .set(12, p.pinScale, p.fixBase, p.filterC, p.filterF)
      .set(16, ...this.opts.simMin, ...this.opts.simSize)
      .set(20, pr.x, pr.y, pr.w, pr.h)
      .set(24, p.dt)
      .setU32(25, this.nDrops)
      .set(26, p.fixDry, p.blockGrain)
      .set(28, p.suction, p.vmax, p.thinFilm, p.krMin)
      .set(32, p.krLo, p.krHi, p.head, p.lambdaC)
      .set(36, p.lambdaF, p.pinDiag, p.wickGrain, p.capInkC)
      .set(40, p.capInkF, p.wickAniso, p.solute, p.lambdaZ)
      .set(44, p.vapD, p.vapK, p.vapTau, this.drying.start / p.dt)
      .set(48, Math.max(1, this.drying.ramp / p.dt), p.aggC, p.pinNoise, p.waterMm)
      .set(52, this.maxDur, p.cellNoise ?? 0, this.rain.dur, rainVol)
      .set(56, ...this.rain.min, ...this.rain.size)
      .set(60, this.rain.rate, this.fixLapse >= 0 ? this.fixLapse : p.fixBase, 0, 0)
      .upload();
  }

  /** Drying schedule of the current shot (sim seconds): full drying ramps in over `ramp` from `start`. */
  /** how fast ink binds to the fibres while wet (1/s): the sheet's own (≈ 0.02) — and, once the
   *  drying ramps in, a time-lapse sheet's, whose minutes pass in seconds (≈ 2; default: the same) */
  setFixBase(v: number, lapse = v) {
    if (v === this.opts.params.fixBase && lapse === this.fixLapse) return;
    this.opts.params.fixBase = v;
    this.fixLapse = lapse;
    this.writeUniforms();
    this.dirty = true;
  }

  setDrying(start = 1e9, ramp = 1) {
    if (start === this.drying.start && ramp === this.drying.ramp) return;
    this.drying = { start, ramp };
    this.writeUniforms();
    this.dirty = true;
  }

  setDrops(drops: Drop[]) {
    const dt = this.opts.params.dt;
    const data = new Float32Array(MAX_DROPS * DROP_FLOATS);
    // every drop keeps its own seed; the beads the splashes pinch off land as drops of their own
    const all = drops.map((dr, i) => ({ ...dr, seed: dr.seed ?? i + 1 }));
    if (this.opts.satellites ?? true) {
      drops.forEach((dr, i) => {
        if (!(dr.vel && dr.R)) return;
        for (const s of satellites(impactOf(dr, i))) {
          all.push({
            pos: s.pos, radius: s.a, water: (2 * s.vol) / (Math.PI * s.a * s.a * this.opts.params.waterMm),
            inkC: dr.inkC, inkF: dr.inkF, t: dr.t + s.tau / 1000, dur: 0.001, seed: 0,
          });
        }
      });
    }
    // sorted by landing step: the sim finds the ones landing in a step by binary search
    all.sort((a, b) => a.t - b.t);
    const n = Math.min(MAX_DROPS, all.length);
    let maxDur = 1;
    for (let i = 0; i < n; i++) {
      const dr = all[i];
      const vel = dr.vel ?? 0, R = dr.R ?? 0;
      // an impact paints its spreading sheet for 6 ms (the splash itself is over in ~4)
      const radius = dr.radius ?? (vel > 0 ? spreadFactor(R, vel) * R : 1);
      const dur = Math.max(1, Math.round((vel > 0 ? 0.006 : dr.dur ?? 0.06) / dt));
      maxDur = Math.max(maxDur, dur);
      data.set([
        dr.pos[0], dr.pos[1], radius, dr.water ?? 0, dr.inkC, dr.inkF, Math.round(dr.t / dt), dur,
        vel, R, dr.seed, dr.oblique ?? 0,
      ], i * DROP_FLOATS);
    }
    this.dropList = all.slice(0, n);
    this.dropData = data.slice(0, n * DROP_FLOATS);
    this.gpu.device.queue.writeBuffer(this.drops, 0, data);
    this.nDrops = n;
    this.maxDur = maxDur;
    this.writeUniforms();
    this.dirty = true;
  }

  /** The sources of water and ink that run every step (a brush); the sim starts over. */
  setSources(sources: InkSource[]) {
    this.sources = sources;
    const bufs = [0, 1].map((par): InkBuffers => ({
      u: this.u.buffer, surf: this.surf, macro: this.macro[1 - par], flow: this.flow[1 - par], fixd: this.fixd, stat: this.stat, clock: this.clock,
      fIn: this.f[par], macroIn: this.macro[par], label: this.label, beadAcc: this.acc,
    })) as [InkBuffers, InkBuffers];
    for (const s of sources) s.attach(this, bufs);
    this.dirty = true;
  }

  /** Clear the sheet and recompute static cell properties. */
  reset(enc: GPUCommandEncoder) {
    for (const b of [...this.f, ...this.macro, ...this.flow, this.surf, this.fixd, this.clock, this.label, this.acc, this.phi]) enc.clearBuffer(b);
    for (const t of this.vapor) {
      enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }).end();
    }
    const pass = enc.beginComputePass({ label: 'ink-prep' });
    pass.setPipeline(this.pipes.prep);
    pass.setBindGroup(0, this.prepGroup);
    pass.dispatchWorkgroups(Math.ceil(this.W / 16), Math.ceil(this.H / 16));
    pass.end();
    for (const s of this.sources) s.reset(enc);
    this.steps = 0;
    this.version++;
    this.dirty = false;
  }

  /** Encode n simulation steps. */
  step(enc: GPUCommandEncoder, n: number) {
    const wx = Math.ceil(this.W / 16), wy = Math.ceil(this.H / 16);
    const pass = enc.beginComputePass({ label: 'ink-steps' });
    for (let i = 0; i < n; i++) {
      const g = this.groups[this.steps & 1];
      const dg = this.depthSteps ? this.depthStepGroups[this.steps & 1] : null;
      const depthPass = (e: 'pre' | 'mid' | 'post') => {
        if (!this.depthSteps || !dg) return;
        pass.setPipeline(this.depthSteps[e]);
        pass.setBindGroup(0, dg[e]);
        pass.dispatchWorkgroups(wx, wy);
      };
      pass.setPipeline(this.pipes.pin);
      pass.setBindGroup(0, g.pin);
      pass.dispatchWorkgroups(wx, wy);
      pass.setPipeline(this.pipes.vapor);
      pass.setBindGroup(0, g.vapor);
      pass.dispatchWorkgroups(Math.ceil(this.W / 64), Math.ceil(this.H / 64));
      depthPass('pre');
      for (const s of this.sources) s.encodeAt?.('preFlow', pass, this.steps, this.steps & 1);
      pass.setPipeline(this.pipes.flowStep);
      pass.setBindGroup(0, g.flow);
      pass.dispatchWorkgroups(wx, wy);
      depthPass('mid');
      for (const s of this.sources) s.encodeAt?.('postFlow', pass, this.steps, this.steps & 1);
      pass.setPipeline(this.pipes.fixStep);
      pass.setBindGroup(0, g.fix);
      pass.dispatchWorkgroups(wx, wy);
      depthPass('post');
      for (const e of ['beadInit', 'beadMerge', 'beadSum', 'beadShare'] as const) {
        pass.setPipeline(this.pipes[e]);
        pass.setBindGroup(0, this.beadGroups[e]);
        pass.dispatchWorkgroups(wx, wy);
      }
      for (const s of this.sources) s.encodeAt?.('preSources', pass, this.steps, this.steps & 1);
      for (const s of this.sources) s.encode(pass, this.steps, this.steps & 1);
      pass.setPipeline(this.pipes.tick);
      pass.setBindGroup(0, this.tickGroup);
      pass.dispatchWorkgroups(1);
      this.steps++;
    }
    this.version++;
    pass.end();
  }

  /**
   * Bring the simulation to sim time t (seconds). Returns the number of steps
   * still missing when `budget` ran out (callers may submit and call again).
   */
  advanceTo(enc: GPUCommandEncoder, t: number, budget = 1e9): number {
    const target = Math.max(0, Math.floor(t / this.opts.params.dt + 1e-6));
    if (this.frozenAt >= 0) {
      // (loaded packed fields stand for that one step; any other, and the state must be run for)
      if (target === this.frozenAt && !this.dirty) return 0;
      this.frozenAt = -1;
      this.dirty = true;
    }
    if (this.dirty || target < this.steps) this.reset(enc);
    const n = Math.min(target - this.steps, budget);
    if (n > 0) this.step(enc, n);
    return target - this.steps;
  }

  /**
   * advanceTo in pieces of at most `chunk` steps, each in a command buffer of its own, submitted now (so they run
   * before whatever the caller's encoder holds). A run from the start — a seek, a still — is minutes of GPU work, and
   * one buffer that long keeps the window server off the GPU until macOS's watchdog panics the machine.
   */
  advanceInPieces(t: number, chunk = Math.max(1, Math.round(4e7 / this.N))) {
    const d = this.gpu.device;
    let left = 1;
    while (left > 0) {
      const e = d.createCommandEncoder({ label: 'ink-advance' });
      left = this.advanceTo(e, t, chunk);
      d.queue.submit([e.finish()]);
    }
  }

  /** Debug: sums over the current state (reads back to the CPU). `edge` = [x0, x1, step] cells right of centre. */
  async stats(edge?: [number, number, number]) {
    const d = this.gpu.device;
    const cur = this.steps & 1;
    const read = async (src: GPUBuffer, bytes: number) => {
      const b = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const e = d.createCommandEncoder();
      e.copyBufferToBuffer(src, 0, b, 0, bytes);
      d.queue.submit([e.finish()]);
      await b.mapAsync(GPUMapMode.READ);
      const a = new Float32Array(b.getMappedRange().slice(0));
      b.unmap();
      b.destroy();
      return a;
    };
    const N = this.N;
    const [m, sf, fl, fx, st] = await Promise.all([
      read(this.macro[cur], N * 16), read(this.surf, N * 16), read(this.flow[cur], N * 16), read(this.fixd, N * 16),
      read(this.stat, 2 * N * 16),
    ]);
    let rho = 0, rhoMax = 0, wet = 0, pinned = 0, surfW = 0, inkF = 0, inkX = 0, inkS = 0, vmax = 0;
    let minX = 1e9, maxX = -1;
    for (let i = 0; i < N; i++) {
      const r = m[i * 4];
      rho += r;
      if (r > rhoMax) rhoMax = r;
      if (r > 1e-3) {
        wet++;
        const x = i % this.W;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      if (m[i * 4 + 3] > 0.5) pinned++;
      vmax = Math.max(vmax, Math.hypot(m[i * 4 + 1], m[i * 4 + 2]));
      surfW += sf[i * 4];
      inkS += sf[i * 4 + 1] + sf[i * 4 + 2];
      inkF += fl[i * 4 + 1] + fl[i * 4 + 2];
      inkX += fx[i * 4] + fx[i * 4 + 1];
    }
    const row = Math.floor(this.H / 2);
    const prof: string[] = [];
    const dep: string[] = [];
    for (let x = Math.floor(this.W / 2); x < Math.min(this.W, Math.floor(this.W / 2) + 330); x += 10) {
      const i = row * this.W + x;
      prof.push(`${x - Math.floor(this.W / 2)}:${m[i * 4].toFixed(3)}/${sf[i * 4].toFixed(2)}${m[i * 4 + 3] > 0.5 ? 'P' : ''}`);
      dep.push(`${x - Math.floor(this.W / 2)}:${(fx[i * 4] + fl[i * 4 + 1]).toFixed(3)}/${(fx[i * 4 + 1] + fl[i * 4 + 2]).toFixed(3)}/${(fx[i * 4 + 2] + fl[i * 4 + 3]).toFixed(3)}`);
    }
    // front radius in 32 directions from the wet cell centroid (roundness)
    let cx = 0, cy = 0;
    for (let i = 0; i < N; i++) if (m[i * 4] > 1e-3) { cx += i % this.W; cy += Math.floor(i / this.W); }
    cx /= Math.max(wet, 1); cy /= Math.max(wet, 1);
    const radii: number[] = [];
    for (let a = 0; a < 32; a++) {
      const th = (a / 32) * Math.PI * 2;
      let r = 0;
      for (let q = 0; q < 2000; q += 0.5) {
        const x = Math.round(cx + q * Math.cos(th)), y = Math.round(cy + q * Math.sin(th));
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) { r = -1; break; }
        if (m[(y * this.W + x) * 4] <= 1e-3) { r = q; break; }
      }
      radii.push(r);
    }
    const ok = radii.filter((r) => r > 0);
    const mean = ok.reduce((a, b) => a + b, 0) / Math.max(ok.length, 1);
    // axial (0°, 90°, …) vs diagonal (45°, …) vs in-between directions
    const pick = (f: (a: number) => boolean) => {
      const v = radii.filter((r, a) => r > 0 && f(a));
      return v.reduce((x, y) => x + y, 0) / Math.max(v.length, 1);
    };
    const round = {
      mean: +mean.toFixed(1),
      axial: +pick((a) => a % 8 === 0).toFixed(1),
      diag: +pick((a) => a % 8 === 4).toFixed(1),
      mid: +pick((a) => a % 4 === 2).toFixed(1),
      cv: +(Math.sqrt(ok.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(ok.length, 1)) / mean).toFixed(3),
    };
    // static paper properties: pin threshold and wicking factor spread
    const pstat = (c: number) => {
      let s1 = 0, s2 = 0, lo = 1e9, hi = -1e9;
      for (let i = 0; i < N; i++) { const v = st[(N + i) * 4 + c]; s1 += v; s2 += v * v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const mu = s1 / N;
      return [+mu.toFixed(3), +Math.sqrt(Math.max(s2 / N - mu * mu, 0)).toFixed(3), +lo.toFixed(3), +hi.toFixed(3)];
    };
    // heterogeneity by scale: std of block means of the pin threshold and the mean wicking factor
    const scales: Record<string, number[]> = {};
    for (const bs of [1, 4, 16, 48]) {
      const bw = Math.floor(this.W / bs), bh = Math.floor(this.H / bs);
      const vals: number[][] = [[], []];
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
        let a = 0, w = 0;
        for (let y = by * bs; y < (by + 1) * bs; y++) for (let x = bx * bs; x < (bx + 1) * bs; x++) {
          const i = y * this.W + x;
          a += st[(N + i) * 4 + 1];
          w += 0.25 * (st[i * 4] + st[i * 4 + 1] + st[i * 4 + 2] + st[i * 4 + 3]);
        }
        vals[0].push(a / (bs * bs)); vals[1].push(w / (bs * bs));
      }
      scales[`b${bs}`] = vals.map((v) => {
        const mu = v.reduce((x, y) => x + y, 0) / v.length;
        return +Math.sqrt(v.reduce((x, y) => x + (y - mu) ** 2, 0) / v.length).toFixed(3);
      });
    }
    const paper = { cap: pstat(0), thr: pstat(1), friction: pstat(3), scales };
    const edgeProf: string[] = [];
    if (edge) {
      for (let x = Math.floor(this.W / 2) + edge[0]; x <= Math.floor(this.W / 2) + edge[1]; x += edge[2]) {
        const i = row * this.W + x;
        edgeProf.push(`${x - Math.floor(this.W / 2)}:${(fx[i * 4 + 1] + fl[i * 4 + 2]).toFixed(3)}/${(fx[i * 4 + 2] + fl[i * 4 + 3]).toFixed(3)}/${m[i * 4].toFixed(2)}`);
      }
    }
    return { steps: this.steps, rho, rhoMax, wet, wetSpanCells: maxX - minX + 1, pinned, surfW, inkS, inkF, inkX, vmax, prof: prof.join(' '), dep: dep.join(' '), edge: edgeProf.join(' '), round, paper };
  }

  /** Write the render textures from the current state (and shape the beads for them). `t` is the
   *  frame's exact sim time, for splashes in progress between steps. */
  pack(enc: GPUCommandEncoder, t = this.steps * this.opts.params.dt) {
    this.packed = this.version;
    if (this.frozenAt >= 0) return;
    const live: number[] = [];
    this.dropList.forEach((dr, i) => {
      const tau = (t - dr.t) * 1000;
      if ((dr.vel ?? 0) > 0 && tau >= 0 && tau < 40 && live.length < MAX_LIVE) live.push(i);
    });
    this.packU.set(0, t).setU32(1, live.length);
    live.forEach((i, j) => this.packU.setU32(4 + j, i));
    this.packU.upload();
    const pass = enc.beginComputePass({ label: 'ink-pack' });
    const wx = Math.ceil(this.W / 16), wy = Math.ceil(this.H / 16);
    const run = (e: BeadPass) => {
      pass.setPipeline(this.pipes[e]);
      pass.setBindGroup(0, this.beadGroups[e]);
      pass.dispatchWorkgroups(wx, wy);
    };
    run('beadPhiClear');
    for (let i = 0; i < this.beadIters; i++) { run('beadPhiRed'); run('beadPhiBlack'); }
    run('beadPhiMax');
    pass.setPipeline(this.pipes.pack);
    pass.setBindGroup(0, this.packGroups[this.steps & 1]);
    pass.setBindGroup(1, this.packOut);
    pass.dispatchWorkgroups(Math.ceil(this.W / 16), Math.ceil(this.H / 16));
    if (this.depthPipe && this.depthOut) {
      pass.setPipeline(this.depthPipe);
      pass.setBindGroup(0, this.depthGroups[this.steps & 1]);
      pass.setBindGroup(1, this.depthOut);
      pass.dispatchWorkgroups(Math.ceil(this.W / 16), Math.ceil(this.H / 16));
    }
    pass.setPipeline(this.mipPipe);
    for (const groups of [this.mipGroups, this.depthMips]) {
      groups.forEach((g, i) => {
        pass.setBindGroup(0, g);
        pass.dispatchWorkgroups(Math.ceil(Math.max(1, this.W >> (i + 1)) / 8), Math.ceil(Math.max(1, this.H >> (i + 1)) / 8));
      });
    }
    pass.end();
  }
  // ---- a cache of packed states (stills and seeks: a state a run from 0 would take minutes to reach, loaded instead)

  /** the target step of sim time t (as advanceTo counts it) */
  stepOf(t: number) {
    return Math.max(0, Math.floor(t / this.opts.params.dt + 1e-6));
  }

  /** is the sim at step n with nothing changed since (its packed fields that step's) */
  at(n: number) {
    return !this.dirty && this.steps === n && this.packed === this.version;
  }

  /**
   * What the state follows from, hashed: the grid, the uniforms (the parameters, the drops' count, the drizzle, the
   * drying), the drops, the drizzle's map, the paper, the bead sweeps and the sim's shader. The packed fields of a
   * step cached under it (with the step) are what a run from 0 reaches there.
   */
  inputKey(): string {
    let a = 0x811c9dc5, b = 0x050c5d1f;
    const word = (x: number) => {
      a = Math.imul(a ^ (x & 0xff), 0x01000193); a = Math.imul(a ^ ((x >>> 8) & 0xff), 0x01000193);
      a = Math.imul(a ^ ((x >>> 16) & 0xff), 0x01000193); a = Math.imul(a ^ (x >>> 24), 0x01000193);
      b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 15;
    };
    const words = (v: Float32Array) => new Uint32Array(v.buffer, v.byteOffset, v.length).forEach(word);
    const text = (str: string) => { for (let i = 0; i < str.length; i++) word(str.charCodeAt(i)); };
    word(this.W); word(this.H); word(this.beadIters);
    words(this.u.data); words(this.dropData); words(this.rainData);
    text(JSON.stringify(this.paper.spec));
    text(shaderSource('media/ink_sim.wgsl'));
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  }

  /** the packed fields (out's base level, then water; rgba16float, rows unpadded) read back */
  async exportPacked(): Promise<ArrayBuffer> {
    const d = this.gpu.device;
    const row = this.W * 8, padded = Math.ceil(row / 256) * 256;
    const bufs = [this.out, this.water].map((tex) => {
      const b = d.createBuffer({ size: padded * this.H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ, label: 'ink-export' });
      const enc = d.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: tex, mipLevel: 0 }, { buffer: b, bytesPerRow: padded }, [this.W, this.H]);
      d.queue.submit([enc.finish()]);
      return b;
    });
    const out = new Uint8Array(2 * row * this.H);
    for (let k = 0; k < 2; k++) {
      await bufs[k].mapAsync(GPUMapMode.READ);
      const src = new Uint8Array(bufs[k].getMappedRange());
      for (let y = 0; y < this.H; y++) out.set(src.subarray(y * padded, y * padded + row), (k * this.H + y) * row);
      bufs[k].unmap();
      bufs[k].destroy();
    }
    return out.buffer;
  }

  /** load packed fields (exportPacked's) as the state at step n: out (its mips rebuilt from them) and water. Until
   *  the sim is asked for another step it stands there; then it runs from 0. */
  importPacked(n: number, data: ArrayBuffer) {
    const d = this.gpu.device;
    const row = this.W * 8;
    if (data.byteLength !== 2 * row * this.H) throw new Error(`ink cache: ${data.byteLength} bytes for ${this.W}×${this.H}`);
    d.queue.writeTexture({ texture: this.out, mipLevel: 0 }, data, { offset: 0, bytesPerRow: row }, [this.W, this.H]);
    d.queue.writeTexture({ texture: this.water }, data, { offset: row * this.H, bytesPerRow: row }, [this.W, this.H]);
    const enc = d.createCommandEncoder({ label: 'ink-import' });
    const pass = enc.beginComputePass({ label: 'ink-import-mips' });
    pass.setPipeline(this.mipPipe);
    this.mipGroups.forEach((g, i) => {
      pass.setBindGroup(0, g);
      pass.dispatchWorkgroups(Math.ceil(Math.max(1, this.W >> (i + 1)) / 8), Math.ceil(Math.max(1, this.H >> (i + 1)) / 8));
    });
    pass.end();
    d.queue.submit([enc.finish()]);
    this.steps = n;
    this.frozenAt = n;
    this.dirty = false;
    this.version++;
    this.packed = this.version;
  }

  /**
   * Run to sim time t and pack there (at packT, as pack takes it), through the dev server's cache (out/cache): a state
   * it holds is loaded, one it does not is run for and then stored. Only for a long run (more than `far` cell-steps
   * from where the sim is: a still, a seek, a render's first frame); a frame after the last is left to update, as
   * before. `&noInkCache` runs every time.
   */
  async advanceCached(t: number, packT?: number, far = 1e10) {
    const n = this.stepOf(t);
    if (this.at(n)) return;
    const from = this.dirty || n < this.steps || this.frozenAt >= 0 ? 0 : this.steps;
    if ((n - from) * this.N < far) return;
    const key = `${this.inputKey()}-${n}-${packT === undefined ? 'd' : Math.round(packT * 1e6)}`;
    const use = !new URLSearchParams(location.search).has('noInkCache');
    if (use) {
      const r = await fetch(`/__film/cache?key=${key}`).catch(() => undefined);
      if (r?.status === 200) {
        this.importPacked(n, await r.arrayBuffer());
        console.log(`ink cache: loaded ${key}`);
        return;
      }
      console.log(`ink cache: ${key} not there (${r?.status ?? 'no server'}); running to step ${n}`);
    }
    this.advanceInPieces(t);
    const enc = this.gpu.device.createCommandEncoder({ label: 'ink-pack' });
    this.pack(enc, packT);
    this.gpu.device.queue.submit([enc.finish()]);
    if (!use) return;
    const data = await this.exportPacked();
    const r = await fetch(`/__film/cache?key=${key}`, { method: 'POST', body: data }).catch((e) => String(e));
    if (typeof r === 'string' || !r.ok) console.warn(`ink cache: could not store ${key}: ${typeof r === 'string' ? r : r.status}`);
    else console.log(`ink cache: stored ${key} (${(data.byteLength / 2 ** 20).toFixed(1)} MB)`);
  }
}
