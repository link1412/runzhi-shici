// The brush on the sheet (画笔 B2–B3; films/busuanzi-yongmei/docs/brush/DESIGN.md §3.3, §5): strokes — a brush, a hand, what the
// brush was dipped in — as a source for the ink sim (media/ink.ts InkSource). The tuft is solved on the CPU
// ahead of the sim and open loop (its shape does not depend on the paper), its footprint recorded every solver
// step. The brushes' water and ink live on the GPU (shaders/brush/deposit.wgsl): each ink step dips the
// brushes whose strokes begin, lets the strokes on the paper give, and moves water along each brush toward
// the hair that holds it hardest. Deterministic: the record is the same bit for bit, and the GPU's sums of
// what each node gives are fixed point, so the order the cells add in does not matter.
//
// Strokes that name the same `brush` take turns with one: its water and ink carry over, so a stroke without
// dips goes on with what the last one left (一蘸多笔). One-way still: the paper does not give back.

import { storageBuffer, Uniforms, type Gpu } from '../core/gpu';
import { shaderModule } from '../core/shaders';
import type { InkBuffers, InkSim, InkSource } from '../media/ink';
import { Tuft, type BrushSpec, type Chord, type HandlePose } from './brush';

/** Ink per unit water: coarse (soot) and fine (glue and the finest soot), as the ink sim's drops have it. */
export interface Ink {
  inkC: number;
  inkF: number;
}

/** A brush set outright: how full of water (saturation, 0 … 1), and its ink. */
export interface BrushLoad extends Ink {
  sat: number;
}

/** What the painter does with the brush before a stroke (DESIGN §3.3), in order. */
export type Dip =
  /** set outright: every node at saturation `sat`, this ink (a lab's load) */
  | ({ op: 'set' } & BrushLoad)
  /** into clean water: full, its ink diluted by what it took up */
  | { op: 'soak' }
  /** into ink, the tuft up to `depth` of its length from the tip (0 … 1), for `time` s (default 1): the hair
   *  in the pool fills, and its ink turns toward the pool's */
  | ({ op: 'dip'; depth: number; time?: number } & Ink)
  /** on the dish's edge: each node keeps `keep` of its water */
  | { op: 'wipe'; keep: number }
  /** in clean water: full, `keep` of its ink left */
  | { op: 'rinse'; keep: number }
  /** on paper: `keep` of the water stays; of the ink in what the paper takes, half stays in the hair */
  | { op: 'blot'; keep: number };

/** 三墨法: soaked, wiped, two-thirds into the light ink, the tip into the dark, wiped (DESIGN §3.3) */
export function sanmo(light: Ink, dark: Ink, keep = 0.65): Dip[] {
  return [{ op: 'soak' }, { op: 'wipe', keep: 0.6 }, { op: 'dip', depth: 0.66, ...light }, { op: 'dip', depth: 0.2, ...dark }, { op: 'wipe', keep }];
}

export interface Stroke {
  spec: BrushSpec;
  /** the hand over the stroke's own time, 0 … T (s) */
  pose: (t: number) => HandlePose;
  T: number;
  /** when it starts, sim seconds */
  t0: number;
  /** done to the brush just before the stroke; without, it goes on as the last stroke left it */
  dip?: Dip[];
  /** shorthand for dip [{ op: 'set', ...load }] */
  load?: BrushLoad;
  /** strokes naming the same brush take turns with one (default: a brush of its own) */
  brush?: string | number;
  /** the hair's wetness for the tuft's mechanics (default: the brush's water after its dips, as if nothing had
   *  gone onto the paper since: the GPU holds the real water, and the CPU solves ahead of it) */
  wet?: number;
  /** which part of the hair's relief it draws on (default: its index among the strokes) */
  seed?: number;
}

/** The paper's side of the exchange (initial values, to calibrate in the lab: DESIGN §9 V1, V2, V4). */
export interface DepositParams {
  /** contact time constant of a soaked brush on dry paper (s), and how it grows as the brush empties: the
   *  rate goes as its relative permeability, S^krExp (the same law moves water along the tuft) */
  tauC: number;
  krExp: number;
  /** the paper's retention curve (van Genuchten: suction scale, kPa; n): fine pores, a wide spread */
  psiP: number;
  nP: number;
  /** pressure per mm the tuft is pressed into the paper (kPa/mm), and the excess pressure that leaves one
   *  capacity of water standing on the sheet (kPa) */
  kP: number;
  poolP: number;
  /** The hair's reach: the share of the paper under it the hair can touch. Pressed d mm, a dry brush's
   *  clumped hair reaches covDry·(1 − e^(−d/covD0)) — stiff dry clumps keep their gaps however hard they are
   *  pressed (Y01 measured 0.44–0.54 of dry strokes inked); in a wet one the water bridges the clumps and
   *  its meniscus draws the hair down, pressed or not, the most going to covWet (> 1: all of it) over
   *  saturations bridgeLo … bridgeHi — if the hair lingers: the bridges take time to form, so at speed v
   *  they form as 1 − e^(−vBridge/v) (快枯). The hair's relief (equalized) is touched where it is high
   *  enough, over covSoft; the paper's own high fibres first, its relief swaying the threshold over paperW. */
  covDry: number;
  covWet: number;
  covD0: number;
  covSoft: number;
  paperW: number;
  bridgeLo: number;
  bridgeHi: number;
  vBridge: number;
  /** brush widths the relief map spans along the stroke: Y01 measured its streaks over 4, but in 16 of 25
   *  regions they ran the whole 5.2 mm window (the correlation along is longer than it could see) */
  reliefAlong: number;
  /** how far above the paper (mm) the tuft still counts as on it */
  soft: number;
  /** the film on the hairs: as hair slides over the paper the fibres it touches wipe off its film, so a
   *  touched cell moves toward equilibrium per mm of hair slid past it, not per second — a dry brush still
   *  marks where it touches, at any speed. The slide that brings a cell 1/e of the way (mm) for a full
   *  brush, growing as the brush dries as S^−filmExp. */
  slide: number;
  filmExp: number;
  /** a dip: how fast the ink in the hair trades with the pool's (s) */
  dipTau: number;
}

export const XUAN_DEPOSIT: DepositParams = {
  tauC: 0.01, krExp: 2,
  psiP: 10, nP: 2,
  kP: 10, poolP: 2,
  covDry: 0.6, covWet: 1.6, covD0: 0.08, covSoft: 0.05, paperW: 0.2,
  bridgeLo: 0.2, bridgeHi: 0.6, vBridge: 150, reliefAlong: 16, soft: 0.015,
  slide: 0.3, filmExp: 1,
  dipTau: 0.5,
};

/** The hair's bottom relief (packages/engine/assets/brush/relief.*, made by tools/brush/relief_bin.py: the dry-brush streaks
 *  Y01 measured in Breath of Spring, then synthesized, with finer hair lines than its photographs resolve):
 *  rows run along the hair (periodic over `reliefAlong` brush widths), columns across one brush width;
 *  equalized, so a threshold 1 − f leaves f of it touching; 1 reaches down first. */
export interface Relief {
  data: Uint8Array;
  rows: number;
  cols: number;
}

export async function loadRelief(url = '/assets/brush/relief'): Promise<Relief> {
  const [meta, bin] = await Promise.all([fetch(`${url}.json`).then((r) => r.json()), fetch(`${url}.bin`).then((r) => r.arrayBuffer())]);
  return { data: new Uint8Array(bin), rows: meta.rows, cols: meta.cols };
}

/** sections per segment in the record; the solver's step (s) */
const PER_SEG = 4;
const DT = 1e-3;
/** brushes per source, nodes per brush (the shader's uniform arrays) */
const MAX_BRUSHES = 16;
const MAX_NODES = 16;
/** per chord: (ax, ay, bx, by), (la, lb, depth, s mm); per step, the stroke's frame (see Run.frame) */
const CHORD_FLOATS = 8;
const FRAME_FLOATS = 4;
/** an entry (one stroke's deposit, one brush's node pass or dips, in one ink step), and per ink step a
 *  header: its first entry, then how many deposits, node passes and dips */
const ENTRY_WORDS = 12;
const HEADER_WORDS = 4;
const INFO_WORDS = 8;
const OP_FLOATS = 8;
const OPS = { set: 0, soak: 1, dip: 2, wipe: 3, rinse: 4, blot: 5 } as const;

/** a brush's node: the share of the tuft's length it holds, from the root (0) to the tip (1); how much of it
 *  a dip `depth` from the tip reaches */
const reached = (span: [number, number], depth: number) => Math.min(1, Math.max(0, (span[1] - (1 - depth)) / Math.max(span[1] - span[0], 1e-6)));

/** One physical brush: its nodes in the shared buffers, and the CPU's open-loop copy of its water (the
 *  dips only) for the mechanics. */
class Brush {
  readonly cap: Float64Array;
  readonly span: [number, number][];
  readonly psi0: Float64Array;
  /** per node, the link to the next toward the tip: its conductance (µL/(s·kPa), soaked) */
  readonly link: Float64Array;
  readonly water: Float64Array;
  readonly runs: Run[] = [];

  constructor(
    readonly index: number,
    readonly spec: BrushSpec,
    /** its first node in the shared buffers */
    readonly node: number,
  ) {
    const tuft = new Tuft(spec, { x: 0, y: 0, z: spec.length + 1, alt: 0, azim: 0, twist: 0 });
    this.cap = tuft.waterCapacity();
    this.span = Array.from(this.cap, (_, k) => tuft.nodeSpan(k));
    this.psi0 = Float64Array.from(tuft.r, (r) => spec.psi * (spec.radius / r) ** spec.psiTaper);
    this.link = Float64Array.from(tuft.r, (r, k) => (k < tuft.n ? (spec.conduct * Math.PI * ((r + tuft.r[k + 1]) / 2) ** 2) / tuft.len[k] : 0));
    this.water = new Float64Array(this.cap.length);
  }

  get count() {
    return this.cap.length;
  }

  /** the dips, on the CPU's copy of the water; then how wet the hair that touches the paper is */
  dip(dips: Dip[]) {
    const W = this.water, cap = this.cap;
    for (const d of dips)
      for (let k = 0; k < W.length; k++) {
        if (d.op === 'set') W[k] = d.sat * cap[k];
        else if (d.op === 'soak' || d.op === 'rinse') W[k] = cap[k];
        else if (d.op === 'dip') W[k] += reached(this.span[k], d.depth) * (cap[k] - W[k]);
        else W[k] *= d.keep;
      }
    let w = 0, c = 0;
    for (let k = 0; k < W.length; k++)
      if (this.span[k][1] > 0.4) {
        w += W[k];
        c += cap[k];
      }
    return c > 0 ? w / c : 0;
  }
}

/** One stroke's solver and its footprint, recorded a solver step at a time (step 0: as it starts). */
class Run {
  readonly tuft: Tuft;
  /** solver steps in the stroke; chords per step */
  readonly steps: number;
  readonly C: number;
  readonly record: Float32Array;
  readonly frames: Float32Array;
  /** steps recorded (0 … solved), and of those on the GPU ([0, uploaded)) */
  solved = 0;
  uploaded = 0;
  /** its dips in the shared list: [op0, op1) */
  op0 = 0;
  op1 = 0;
  /** where it touched the sheet, once solved through (BrushDeposit.extent) */
  extent: [number, number, number, number] | null = null;
  /** how far the handle has gone along its path (mm), and the way it is going */
  private travel = 0;
  private dir: [number, number] = [1, 0];
  /** where on the hair's relief the stroke starts: along (mm) and across (mm) */
  private off: [number, number];

  constructor(
    readonly stroke: Stroke,
    readonly brush: Brush,
    /** its first step and chord in the shared buffers */
    readonly first: number,
    readonly rec: number,
    seed: number,
    wet: number,
  ) {
    const h = (k: number) => {
      const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    this.off = [1000 * h(1), 4 * stroke.spec.radius * h(2)];
    this.tuft = new Tuft(stroke.spec, stroke.pose(0));
    // (the mechanics take one wetness for the whole stroke: the water itself is the GPU's)
    this.tuft.wet = wet;
    this.steps = Math.ceil(stroke.T / DT - 1e-9);
    this.C = stroke.spec.segments * PER_SEG + 1;
    this.record = new Float32Array((this.steps + 1) * this.C * CHORD_FLOATS);
    this.frames = new Float32Array((this.steps + 1) * FRAME_FLOATS);
    this.dir = this.heading(0);
    this.write(0);
  }

  /** the way the handle goes at stroke time t: over the next and last few ms, or, standing still, the way it
   *  will next move (else last moved; else +x) */
  private heading(t: number): [number, number] {
    const s = this.stroke, at = (u: number) => s.pose(Math.max(0, Math.min(s.T, u)));
    const go = (a: number, b: number): [number, number] | null => {
      const p = at(a), q = at(b), dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy);
      return l > 1e-4 ? [dx / l, dy / l] : null;
    };
    const h = go(t - 0.005, t + 0.005);
    if (h) return h;
    for (let u = t; u < s.T; u += 0.01) {
      const d = go(u, u + 0.01);
      if (d) return d;
    }
    return this.dir;
  }

  /** The stroke's frame at step j, for the hair relief: a cell at x is at w = (x − h)·m⊥ across the path
   *  (h the handle, m the way it goes: across the brush, so a bundle of hair keeps its place) and at
   *  ℓ = travel + (x − h)·m along it (fixed to the paper). Stored as (m, ℓ − x·m, w − x·m⊥) so the shader
   *  needs only dot products. Y01 measured the streaks in these coordinates, on the paper. */
  private frame(j: number) {
    const s = this.stroke, t = Math.min(s.T, j * DT), p = s.pose(t);
    if (j > 0) {
      const q = s.pose(Math.min(s.T, (j - 1) * DT));
      this.travel += Math.hypot(p.x - q.x, p.y - q.y);
      this.dir = this.heading(t);
    }
    const [mx, my] = this.dir;
    this.frames.set([mx, my, this.off[0] + this.travel - (p.x * mx + p.y * my), this.off[1] - (p.x * -my + p.y * mx)], j * FRAME_FLOATS);
  }

  private write(j: number) {
    this.frame(j);
    let o = j * this.C * CHORD_FLOATS;
    const L = this.stroke.spec.length;
    for (const c of this.tuft.footprint(PER_SEG, true)) {
      this.record.set([c.a[0], c.a[1], c.b[0], c.b[1], c.la, c.lb, c.depth, c.s * L], o);
      o += CHORD_FLOATS;
    }
  }

  /** solve through step j */
  solveTo(j: number) {
    const s = this.stroke;
    while (this.solved < Math.min(j, this.steps)) {
      this.solved++;
      this.tuft.step(s.pose(Math.min(s.T, this.solved * DT)), DT);
      this.write(this.solved);
    }
  }

  depth(j: number, i: number) {
    return this.record[(j * this.C + i) * CHORD_FLOATS + 6];
  }

  /** the recorded footprint at step j (chords on the paper only) */
  chords(j: number): Chord[] {
    const out: Chord[] = [];
    for (let i = 0; i < this.C; i++) {
      const o = (j * this.C + i) * CHORD_FLOATS, r = this.record;
      if (!(r[o + 6] > 0)) continue;
      const a: [number, number] = [r[o], r[o + 1]], b: [number, number] = [r[o + 2], r[o + 3]];
      out.push({ a, b, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], depth: r[o + 6], s: r[o + 7] / this.stroke.spec.length, va: -1, vb: 1, la: r[o + 4], lb: r[o + 5] });
    }
    return out;
  }
}

export class BrushDeposit implements InkSource {
  private runs: Run[] = [];
  private brushes: Brush[] = [];
  readonly nodeCount: number;
  private chordBuf: GPUBuffer;
  private frameBuf: GPUBuffer;
  private brushBuf: GPUBuffer;
  private nodeInfoBuf: GPUBuffer;
  private opBuf: GPUBuffer;
  private nodeBuf: GPUBuffer;
  private nodeInit: GPUBuffer;
  private drawBuf: GPUBuffer;
  private entryBuf: GPUBuffer | null = null;
  private dbgBuf: GPUBuffer | null = null;
  private bufs: [InkBuffers, InkBuffers] | null = null;
  private u: Uniforms;
  private reliefTex: GPUTexture;
  private reliefSamp: GPUSampler;
  private pipes: { dip: GPUComputePipeline; deposit: GPUComputePipeline; nodes: GPUComputePipeline };
  private groups: { dip: GPUBindGroup; deposit: GPUBindGroup; nodes: GPUBindGroup }[] = [];
  private sim: InkSim | null = null;
  private maxSteps = 0;
  /** per ink step: where its entries start, and how many it has room for (an upper bound) */
  private start = new Uint32Array(0);
  private room = new Uint32Array(0);
  private reading = false;
  private readSeq = 0;
  private shown = 0;
  /** the brushes' water as the GPU last had it (display only): per node, µL / capacity / inks */
  water: Float32Array | null = null;

  constructor(
    private gpu: Gpu,
    readonly strokes: Stroke[],
    relief: Relief,
    private params: DepositParams = XUAN_DEPOSIT,
    /** keep, per cell, what the brush did (debugCrop) */
    private debug = false,
  ) {
    const d = gpu.device;
    // the brushes, each its strokes in turn
    const byKey = new Map<string | number, Brush>();
    let node = 0;
    const brushOf = (s: Stroke, i: number) => {
      const key = s.brush ?? `#${i}`;
      let b = byKey.get(key);
      if (!b) {
        if (byKey.size >= MAX_BRUSHES) throw new Error(`BrushDeposit: at most ${MAX_BRUSHES} brushes`);
        b = new Brush(byKey.size, s.spec, node);
        if (b.count > MAX_NODES) throw new Error(`BrushDeposit: at most ${MAX_NODES} nodes a brush`);
        node += b.count;
        byKey.set(key, b);
        this.brushes.push(b);
      } else if (b.spec !== s.spec) throw new Error(`BrushDeposit: brush ${String(key)} changes its spec`);
      return b;
    };
    const order = strokes.map((s, i) => ({ s, i, b: brushOf(s, i) })).sort((p, q) => p.s.t0 - q.s.t0 || p.i - q.i);
    const ops: number[] = [];
    const runs: Run[] = new Array(strokes.length);
    let step = 0, rec = 0;
    for (const { s, i, b } of order) {
      const last = b.runs[b.runs.length - 1];
      if (last && s.t0 < last.stroke.t0 + last.stroke.T) throw new Error(`BrushDeposit: stroke ${i} starts before its brush is free`);
      const dips: Dip[] = s.dip ?? (s.load ? [{ op: 'set', ...s.load }] : []);
      if (!last && !dips.length) throw new Error(`BrushDeposit: stroke ${i} is its brush's first, and it is not dipped`);
      const wet = b.dip(dips);
      const r = new Run(s, b, step, rec, s.seed ?? i, s.wet ?? wet);
      r.op0 = ops.length / OP_FLOATS;
      for (const dp of dips) ops.push(...BrushDeposit.encodeDip(dp));
      r.op1 = ops.length / OP_FLOATS;
      b.runs.push(r);
      runs[i] = r;
      step += r.steps + 1;
      rec += (r.steps + 1) * r.C;
    }
    this.runs = runs;
    this.nodeCount = node;
    this.chordBuf = storageBuffer(d, rec * CHORD_FLOATS * 4, 'brush-chords');
    this.frameBuf = storageBuffer(d, step * FRAME_FLOATS * 4, 'brush-frames');
    this.opBuf = storageBuffer(d, Math.max(1, ops.length) * 4, 'brush-dips');
    d.queue.writeBuffer(this.opBuf, 0, new Float32Array(ops));
    // per brush: its retention curve's n, its relief's width (one brush diameter); its nodes, chords per
    // solver step. Per node: its suction scale, its share of the tuft, its link toward the tip
    const info = new ArrayBuffer(MAX_BRUSHES * INFO_WORDS * 4);
    const fi = new Float32Array(info), ui = new Uint32Array(info);
    const nodeInfo = new Float32Array(MAX_BRUSHES * MAX_NODES * 4);
    const nodes = new Float32Array(node * 4);
    for (const b of this.brushes) {
      fi.set([b.spec.psiN, 2 * b.spec.radius], b.index * INFO_WORDS);
      ui[b.index * INFO_WORDS + 4] = b.count;
      ui[b.index * INFO_WORDS + 5] = b.spec.segments * PER_SEG + 1;
      for (let k = 0; k < b.count; k++) {
        nodeInfo.set([b.psi0[k], b.span[k][0], b.span[k][1], b.link[k]], (b.node + k) * 4);
        // (a brush starts dry and clean: its first stroke dips it)
        nodes.set([0, b.cap[k], 0, 0], (b.node + k) * 4);
      }
    }
    const uniform = (bytes: number, label: string) => d.createBuffer({ size: bytes, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label });
    this.brushBuf = uniform(info.byteLength, 'brush-info');
    d.queue.writeBuffer(this.brushBuf, 0, info);
    this.nodeInfoBuf = uniform(nodeInfo.byteLength, 'brush-node-info');
    d.queue.writeBuffer(this.nodeInfoBuf, 0, nodeInfo);
    this.nodeBuf = storageBuffer(d, nodes.byteLength, 'brush-nodes');
    this.nodeInit = storageBuffer(d, nodes.byteLength, 'brush-nodes-init');
    d.queue.writeBuffer(this.nodeInit, 0, nodes);
    d.queue.writeBuffer(this.nodeBuf, 0, nodes);
    this.drawBuf = storageBuffer(d, node * 4, 'brush-draw');
    this.reliefTex = d.createTexture({ size: [relief.cols, relief.rows], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'brush-relief' });
    d.queue.writeTexture({ texture: this.reliefTex }, relief.data, { bytesPerRow: relief.cols }, [relief.cols, relief.rows]);
    // across: one brush width, mirrored beyond (a tuft lying sideways is several); along: the map repeats
    this.reliefSamp = d.createSampler({ addressModeU: 'mirror-repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear' });
    const mod = shaderModule(d, 'brush/deposit.wgsl');
    const mk = (entryPoint: string) => d.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint }, label: `brush:${entryPoint}` });
    this.pipes = { dip: mk('dipStep'), deposit: mk('deposit'), nodes: mk('nodeStep') };
    this.u = new Uniforms(d, 40, 'brush-deposit');
  }

  /** a dip as the shader reads it: (op, a, b, c), (d, e, f, 0) */
  private static encodeDip(d: Dip): number[] {
    switch (d.op) {
      case 'set':
        return [OPS.set, d.sat, d.inkC, d.inkF, 0, 0, 0, 0];
      case 'soak':
        return [OPS.soak, 0, 0, 0, 0, 0, 0, 0];
      case 'dip':
        return [OPS.dip, d.depth, 0, 0, d.inkC, d.inkF, d.time ?? 1, 0];
      default:
        return [OPS[d.op], d.keep, 0, 0, 0, 0, 0, 0];
    }
  }

  /** the ink steps a stroke may give in: [from, to) */
  private span(run: Run, dt: number): [number, number] {
    const s = run.stroke;
    return [Math.floor(s.t0 / dt), Math.ceil((s.t0 + run.steps * DT) / dt)];
  }

  attach(sim: InkSim, bufs: [InkBuffers, InkBuffers]) {
    this.sim = sim;
    this.bufs = bufs;
    const d = this.gpu.device, p = sim.opts.params, P = this.params, dt = p.dt;
    this.maxSteps = Math.ceil(Math.max(...this.strokes.map((s) => s.t0 + s.T)) / dt) + 2;
    // room for each ink step's entries: the strokes that may give, the brushes in use, the dips (a step's
    // margin either side, against rounding)
    const room = (this.room = new Uint32Array(this.maxSteps));
    const add = (a: number, b: number) => {
      for (let s = Math.max(0, a - 1); s < Math.min(b + 1, this.maxSteps); s++) room[s]++;
    };
    for (const r of this.runs) {
      const [a, b] = this.span(r, dt);
      add(a, b);
      if (r.op1 > r.op0) add(a, a + 1);
    }
    for (const br of this.brushes) {
      br.runs.forEach((r, k) => {
        // a brush's dips land at the start of the step its stroke begins in: after its last stroke has gone
        if (k > 0 && this.span(r, dt)[0] < this.span(br.runs[k - 1], dt)[1])
          throw new Error(`BrushDeposit: brush ${br.index}'s strokes ${this.runs.indexOf(br.runs[k - 1])}, ${this.runs.indexOf(r)} share an ink step`);
      });
      add(this.span(br.runs[0], dt)[0], this.span(br.runs[br.runs.length - 1], dt)[1]);
    }
    this.start = new Uint32Array(this.maxSteps);
    let total = 0;
    for (let s = 0; s < this.maxSteps; s++) {
      this.start[s] = total;
      total += room[s];
    }
    this.entryBuf?.destroy();
    this.entryBuf = storageBuffer(d, (this.maxSteps * HEADER_WORDS + total * ENTRY_WORDS) * 4, 'brush-entries');
    this.dbgBuf?.destroy();
    this.dbgBuf = storageBuffer(d, this.debug ? sim.N * 16 : 16, 'brush-debug');
    const cw = sim.opts.simSize[0] / sim.W, ch = sim.opts.simSize[1] / sim.H;
    const roi = sim.paper.spec.roi;
    this.u
      .setU32(0, sim.W).setU32(1, sim.H).setU32(2, PER_SEG).setU32(3, this.maxSteps * HEADER_WORDS)
      .set(4, ...sim.opts.simMin, ...sim.opts.simSize)
      .set(8, roi.x, roi.y, roi.w, roi.h)
      // the paper's mip for a cell (as the sim's own prep reads it), its height scale (the renderer's hCap)
      .set(12, Math.max(0, Math.log2(cw / (roi.w / sim.paper.spec.texW))), 0.03, p.waterMm * cw * ch, dt)
      .set(16, P.tauC, P.krExp, P.psiP, P.nP)
      .set(20, P.kP, P.poolP, P.covDry, P.covWet)
      .set(24, P.soft, P.bridgeLo, P.bridgeHi, DT)
      .setU32(28, this.debug ? 1 : 0)
      .set(29, P.slide, P.filmExp, P.covD0)
      .set(32, P.covSoft, P.paperW, P.vBridge, P.reliefAlong)
      .set(36, P.dipTau)
      .upload();
    const paperSamp = d.createSampler({
      addressModeU: sim.paper.seamless ? 'repeat' : 'clamp-to-edge', addressModeV: sim.paper.seamless ? 'repeat' : 'clamp-to-edge',
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
    });
    const buf = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } });
    const g = (pipe: GPUComputePipeline, entries: GPUBindGroupEntry[]) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries });
    const common = [buf(0, this.u.buffer), buf(2, this.entryBuf), buf(3, this.brushBuf), buf(4, this.nodeBuf), buf(16, this.nodeInfoBuf)];
    this.groups = bufs.map((b) => ({
      dip: g(this.pipes.dip, [...common, buf(9, b.clock), buf(17, this.opBuf)]),
      deposit: g(this.pipes.deposit, [
        ...common, buf(1, this.chordBuf), buf(5, this.drawBuf), buf(6, b.surf), buf(7, b.macro), buf(8, b.stat), buf(9, b.clock),
        buf(14, this.frameBuf), buf(15, this.dbgBuf!),
        { binding: 10, resource: this.reliefTex.createView() }, { binding: 11, resource: this.reliefSamp },
        { binding: 12, resource: sim.paper.a.createView() }, { binding: 13, resource: paperSamp },
      ]),
      nodes: g(this.pipes.nodes, [...common, buf(5, this.drawBuf), buf(9, b.clock)]),
    }));
  }

  reset(enc: GPUCommandEncoder) {
    enc.copyBufferToBuffer(this.nodeInit, 0, this.nodeBuf, 0, this.nodeCount * 16);
    enc.clearBuffer(this.drawBuf);
    if (this.debug && this.dbgBuf) enc.clearBuffer(this.dbgBuf);
  }

  encode(pass: GPUComputePassEncoder, step: number, parity: number) {
    const sim = this.sim;
    if (!sim || !this.entryBuf || step >= this.maxSteps) return;
    const dt = sim.opts.params.dt;
    const dep: number[][] = [], nod: number[][] = [], dip: number[][] = [];
    let maxW = 0, maxH = 0;
    for (const run of this.runs) {
      const s = run.stroke, b = run.brush;
      if (run.op1 > run.op0 && this.span(run, dt)[0] === step) dip.push([0, 0, 0, 0, run.op0, run.op1, 0, 0, 0, b.node, b.index, 0]);
      // this ink step's window in solver steps from the stroke's start
      const lo = Math.max(0, (step * dt - s.t0) / DT), hi = Math.min(run.steps, ((step + 1) * dt - s.t0) / DT);
      if (hi <= lo) continue;
      const j0 = Math.floor(lo), j1 = Math.max(j0 + 1, Math.ceil(hi));
      run.solveTo(j1);
      this.upload(run, j1);
      const box = this.cells(sim, run, j0, j1);
      if (!box) continue;
      dep.push([box.x0, box.y0, box.w, box.h, j0, j1, lo, hi, run.rec, b.node, b.index, run.first]);
      maxW = Math.max(maxW, box.w);
      maxH = Math.max(maxH, box.h);
    }
    for (const b of this.brushes) {
      const a = this.span(b.runs[0], dt)[0], z = this.span(b.runs[b.runs.length - 1], dt)[1];
      if (step >= a && step < z) nod.push([0, 0, 0, 0, 0, 0, 0, 0, 0, b.node, b.index, 0]);
    }
    const n = dep.length + nod.length + dip.length;
    if (!n) return;
    if (n > this.room[step]) throw new Error(`BrushDeposit: ink step ${step} has ${n} entries, room for ${this.room[step]}`);
    // the entries: deposits, node passes, dips (floats at words 6, 7; the rest integers)
    const words = new ArrayBuffer(n * ENTRY_WORDS * 4), i32 = new Int32Array(words), f32 = new Float32Array(words);
    [...dep, ...nod, ...dip].forEach((e, k) => {
      for (let w = 0; w < ENTRY_WORDS; w++) {
        if (w === 6 || w === 7) f32[k * ENTRY_WORDS + w] = e[w];
        else i32[k * ENTRY_WORDS + w] = e[w];
      }
    });
    const q = this.gpu.device.queue, first = this.start[step];
    q.writeBuffer(this.entryBuf, step * HEADER_WORDS * 4, new Uint32Array([first, dep.length, nod.length, dip.length]));
    q.writeBuffer(this.entryBuf, (this.maxSteps * HEADER_WORDS + first * ENTRY_WORDS) * 4, words);
    const g = this.groups[parity];
    if (dip.length) {
      pass.setPipeline(this.pipes.dip);
      pass.setBindGroup(0, g.dip);
      pass.dispatchWorkgroups(1, 1, dip.length);
    }
    if (dep.length) {
      pass.setPipeline(this.pipes.deposit);
      pass.setBindGroup(0, g.deposit);
      pass.dispatchWorkgroups(Math.ceil(maxW / 8), Math.ceil(maxH / 8), dep.length);
    }
    if (nod.length) {
      pass.setPipeline(this.pipes.nodes);
      pass.setBindGroup(0, g.nodes);
      pass.dispatchWorkgroups(1, 1, nod.length);
    }
  }

  /** the record through step j onto the GPU */
  private upload(run: Run, j: number) {
    if (run.uploaded > j) return;
    const from = run.uploaded, C = run.C, q = this.gpu.device.queue;
    q.writeBuffer(this.chordBuf, (run.rec + from * C) * CHORD_FLOATS * 4, run.record, from * C * CHORD_FLOATS, (j + 1 - from) * C * CHORD_FLOATS);
    q.writeBuffer(this.frameBuf, (run.first + from) * FRAME_FLOATS * 4, run.frames, from * FRAME_FLOATS, (j + 1 - from) * FRAME_FLOATS);
    run.uploaded = j + 1;
  }

  /** the cells the footprint may touch over steps j0 … j1: the chords on the paper and their neighbours (the
   *  strip tapers toward those), a cell's margin; none if nothing touches */
  private cells(sim: InkSim, run: Run, j0: number, j1: number) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const r = run.record, C = run.C;
    for (let j = j0; j <= j1; j++) {
      for (let i = 0; i < C; i++) {
        if (!(run.depth(j, i) > 0 || (i > 0 && run.depth(j, i - 1) > 0) || (i + 1 < C && run.depth(j, i + 1) > 0))) continue;
        const o = (j * C + i) * CHORD_FLOATS;
        x0 = Math.min(x0, r[o], r[o + 2]);
        x1 = Math.max(x1, r[o], r[o + 2]);
        y0 = Math.min(y0, r[o + 1], r[o + 3]);
        y1 = Math.max(y1, r[o + 1], r[o + 3]);
      }
    }
    if (!(x1 >= x0)) return null;
    const [mx, my] = sim.opts.simMin, cw = sim.opts.simSize[0] / sim.W, ch = sim.opts.simSize[1] / sim.H;
    const cx0 = Math.max(0, Math.floor((x0 - mx) / cw) - 1), cy0 = Math.max(0, Math.floor((y0 - my) / ch) - 1);
    const cx1 = Math.min(sim.W, Math.ceil((x1 - mx) / cw) + 1), cy1 = Math.min(sim.H, Math.ceil((y1 - my) / ch) + 1);
    if (cx1 <= cx0 || cy1 <= cy0) return null;
    return { x0: cx0, y0: cy0, w: cx1 - cx0, h: cy1 - cy0 };
  }

  /** where stroke i has touched the sheet so far (mm: x0, y0, x1, y1), or null (display) */
  extent(i: number): [number, number, number, number] | null {
    const run = this.runs[i], r = run.record;
    if (run.extent) return run.extent;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j <= run.solved; j++)
      for (let c = 0; c < run.C; c++) {
        const o = (j * run.C + c) * CHORD_FLOATS;
        if (!(r[o + 6] > 0)) continue;
        x0 = Math.min(x0, r[o], r[o + 2]);
        x1 = Math.max(x1, r[o], r[o + 2]);
        y0 = Math.min(y0, r[o + 1], r[o + 3]);
        y1 = Math.max(y1, r[o + 1], r[o + 3]);
      }
    const ex: [number, number, number, number] | null = x1 >= x0 ? [x0, y0, x1, y1] : null;
    if (run.solved === run.steps) run.extent = ex;
    return ex;
  }

  /** stroke i's footprint at its own time t (as far as solved), for display */
  footprintAt(i: number, t: number): Chord[] {
    const run = this.runs[i];
    const j = Math.max(0, Math.min(run.solved, Math.round(t / DT)));
    return run.chords(j);
  }

  /** Ask for the brushes' water as the GPU has it now (it lands in `water` a frame or so later). */
  poll() {
    if (this.reading) return;
    this.reading = true;
    this.read()
      .catch(() => {})
      .finally(() => (this.reading = false));
  }

  /** The brushes' water once the work submitted so far is done, into `water` (unless a later read is
   *  already there). */
  async read() {
    const seq = ++this.readSeq, d = this.gpu.device, bytes = this.nodeCount * 16;
    const st = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ, label: 'brush-nodes-read' });
    const e = d.createCommandEncoder();
    e.copyBufferToBuffer(this.nodeBuf, 0, st, 0, bytes);
    d.queue.submit([e.finish()]);
    await st.mapAsync(GPUMapMode.READ);
    const w = new Float32Array(st.getMappedRange().slice(0));
    st.unmap();
    st.destroy();
    if (seq > this.shown) {
      this.shown = seq;
      this.water = w;
    }
  }

  /** Debug: cells [x0, x0 + w) × [y0, y0 + h) as they are now — what the brush did there (contact time (s),
   *  coarse ink given, water given (units), hair slid past in contact (mm)) and the sheet (coarse ink, fine
   *  ink, water / capacity, standing water). Row-major from y0, 4 floats a cell each. */
  async debugCrop(x0: number, y0: number, w: number, h: number) {
    const sim = this.sim!, b = this.bufs![1 - (sim.steps & 1)], d = this.gpu.device, W = sim.W, N = sim.N;
    const read = async (src: GPUBuffer, off: number) => {
      const bytes = W * h * 16, st = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const e = d.createCommandEncoder();
      e.copyBufferToBuffer(src, (off + y0 * W) * 16, st, 0, bytes);
      d.queue.submit([e.finish()]);
      await st.mapAsync(GPUMapMode.READ);
      const a = new Float32Array(st.getMappedRange().slice(0));
      st.unmap();
      st.destroy();
      return a;
    };
    const [dbg, m, fl, fx, sf, cap] = await Promise.all([
      this.debug ? read(this.dbgBuf!, 0) : Promise.resolve(new Float32Array(W * h * 4)),
      read(b.macro, 0), read(b.flow, 0), read(b.fixd, 0), read(b.surf, 0), read(b.stat, N),
    ]);
    const brush = new Float32Array(w * h * 4), sheet = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * W + x0 + x) * 4, o = (y * w + x) * 4;
        brush.set(dbg.subarray(i, i + 4), o);
        sheet.set([fl[i + 1] + sf[i + 1] + fx[i], fl[i + 2] + sf[i + 2] + fx[i + 1], m[i] / cap[i], sf[i]], o);
      }
    return { brush, sheet };
  }

  /** stroke i's brush's nodes in `water`: first index and count */
  nodesOf(i: number) {
    const b = this.runs[i].brush;
    return { first: b.node, count: b.count };
  }
}
