// Pigments in the ink sim's water (films/busuanzi-yongmei/docs/brush/DESIGN.md B8): host side of media/pigment_sim.wgsl. A source of
// the ink sim (InkSource) that carries up to four pigments in the sim's own water — dyes that travel with it and
// stain the fibres, particles strained and settling onto the face, 粉 white on the face and taking up dye — puts
// drops and washes of pigment on the sheet, and gives the water other sources lay (a brush) a pigment to carry.
// It leaves the sim as it is (its passes run beside the sim's: InkSource.encodeAt). Deterministic as the ink sim
// is: fixed steps from the start, sums in fixed point.

import { storageBuffer, Uniforms, type Gpu } from '../core/gpu';
import { shaderModule } from '../core/shaders';
import type { InkBuffers, InkSim, InkSource, InkStage } from './ink';

/** How a pigment leaves the water (pigment_sim.wgsl). Amounts are coats (遍: packages/engine/src/pigments/palette.ts) times the
 *  paper's capacity in water units (CAP_REF): a wash at 1 coat per unit water that just fills the paper leaves
 *  about one coat. */
export interface PigmentPhysics {
  /** share strained onto the face as its water soaks in (particles ≈ 1, dyes 0) */
  strain: number;
  /** settling out of standing water onto the face (1/s): Stokes, v/h */
  settle: number;
  /** binding to clean fibres from the pore water (1/s) */
  stain: number;
  /** what one cell's fibres hold of it (amount, at average fibre density) */
  cap: number;
  /** the fibres' catch of it per cell the pore water carries it (particles that got in) */
  filt: number;
  /** a dye's share caught passing through particles on the face, per unit of host there; and its binding to
   *  them in standing water (1/s per unit of host) */
  lake: number;
  lakeRate: number;
  /** the most of it those particles take up, per unit of host (Langmuir), and how fast they give it back to the
   *  water (1/s; reversible: they hold more where the water is richer in it) */
  lakeCap: number;
  lakeOff: number;
  /** how much it takes up dye, lying on the face (粉 1) */
  host: number;
  /** how strongly it gathers in the paper's hollows on the face (render) */
  granulate: number;
}

const DYE = { strain: 0, settle: 0, filt: 0, host: 0, granulate: 0, lakeCap: 0.5, lakeOff: 0 };
const PARTICLE = { stain: 0, lake: 0, lakeRate: 0, lakeCap: 0, lakeOff: 0 };

/** Per pigment (PALETTE ids). Rates are assumptions, set by eye in ?lab=petal (no measurements at hand: films/busuanzi-yongmei/docs/vision/
 *  LOG.md 颜料介质): settling from Stokes (azurite r ≈ 15 µm, Δρ 2.8 → ~1.4 mm/s through a ~0.2 mm film; shell white
 *  r ≈ 3 µm, Δρ 1.7, in glue → ~0.03 mm/s); dyes bind to cellulose within a second or so (胭脂, 花青 most; 藤黄, a
 *  resin emulsion, least); a dye takes to 粉 on the face fast, up to a limit, and gives some back — so 粉 holds more
 *  where the water is richer in dye, and the dye's front sharpens itself (the 撞粉 edge). */
export const PIGMENT_PHYSICS: Record<string, PigmentPhysics> = {
  yanzhi: { ...DYE, stain: 2.5, cap: 1.2, lake: 0.2, lakeRate: 20, lakeCap: 0.6, lakeOff: 20 },
  huaqing: { ...DYE, stain: 0.5, cap: 1.2, lake: 0.08, lakeRate: 0.8 },
  tenghuang: { ...DYE, stain: 0.2, cap: 1.0, lake: 0.1, lakeRate: 0.3 },
  mo: { ...DYE, stain: 0.4, cap: 2.0, lake: 0.1, lakeRate: 0.3, strain: 0.3 },
  zheshi: { ...PARTICLE, strain: 0.7, settle: 2, cap: 1.5, filt: 0.1, host: 0.1, granulate: 0.3 },
  zhusha: { ...PARTICLE, strain: 0.98, settle: 10, cap: 1.5, filt: 0.3, host: 0.05, granulate: 0.5 },
  shiqing: { ...PARTICLE, strain: 1, settle: 8, cap: 1.5, filt: 0.5, host: 0.05, granulate: 0.6 },
  shilv: { ...PARTICLE, strain: 1, settle: 8, cap: 1.5, filt: 0.5, host: 0.05, granulate: 0.6 },
  gefen: { ...PARTICLE, strain: 0.95, settle: 0.2, cap: 2, filt: 0.05, host: 1, granulate: 0.15 },
};

/** the paper's water capacity a coat is counted against (lattice units: ink_sim.wgsl prep, cap at mean fibre) */
export const CAP_REF = 0.8;

/** Pigment put on the sheet. */
export interface PigmentSource {
  /** 'drop': a dome over the disc (pos, radius), inside the sheet's outline; 'wash': even inside the outline,
   *  thinning over the last `radius` mm before it, within `reach` mm of pos (default: all of it) */
  shape: 'drop' | 'wash';
  pos?: [number, number];
  radius: number;
  reach?: number;
  /** water per cell at its fullest (lattice units: a cell holds ≈ CAP_REF), delivered over `dur` */
  water: number;
  /** pigment per unit water, by id (coats when it fills the paper) */
  pigments: Record<string, number>;
  /** when (sim s), and over how long (default 0.1 s) */
  t: number;
  dur?: number;
}

const MAX_SRC = 32;
/** PigU (pigment_sim.wgsl): 15 vec4 of settings, then the sources */
const U_SRC = 60;

type Pass = 'size' | 'pre' | 'flow' | 'clear' | 'sum' | 'share' | 'mark' | 'carry' | 'source' | 'pack';
const ENTRY: Record<Pass, string> = {
  size: 'pigSize', pre: 'pigPre', flow: 'pigFlow', clear: 'pigBeadClear', sum: 'pigBeadSum', share: 'pigBeadShare',
  mark: 'pigMark', carry: 'pigCarry', source: 'pigSource', pack: 'pigPack',
};

export class PigmentMedium implements InkSource {
  /** the channels' pigments (PALETTE ids) */
  readonly ids: string[];
  /** render textures (pigPack), one pigment per channel: on the face, in the mat, the mat's × its depth */
  face!: GPUTexture;
  mat!: GPUTexture;
  matZ!: GPUTexture;
  private sim: InkSim | null = null;
  private u: Uniforms;
  private pFlow: GPUBuffer[] = [];
  private pSurf!: GPUBuffer;
  private pDep!: GPUBuffer;
  private pAcc!: GPUBuffer;
  private edgeBuf!: GPUBuffer;
  private pipes: Record<Pass, GPUComputePipeline>;
  private groups: Record<Exclude<Pass, 'size'>, GPUBindGroup>[] = [];
  private sizeGroup!: GPUBindGroup;
  private packOut!: GPUBindGroup;
  /** per source its steps [from, to) */
  private spans: [number, number][] = [];
  private carrying = false;

  constructor(
    private gpu: Gpu,
    ids: string[],
    readonly sources: PigmentSource[],
    /** the sheet's outline: signed distance (mm, negative inside) per sim cell, rows from the sim's min y; none:
     *  the whole sheet */
    private edge?: Float32Array,
  ) {
    if (ids.length > 4) throw new Error('PigmentMedium: at most four pigments');
    if (sources.length > MAX_SRC) throw new Error(`PigmentMedium: at most ${MAX_SRC} sources`);
    for (const s of sources) for (const id of Object.keys(s.pigments)) if (!ids.includes(id)) throw new Error(`PigmentMedium: ${id} is not one of ${ids.join(', ')}`);
    this.ids = ids;
    const d = gpu.device;
    const mod = shaderModule(d, 'media/pigment_sim.wgsl');
    const mk = (e: Pass) => d.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint: ENTRY[e] }, label: `pigment:${ENTRY[e]}` });
    this.pipes = Object.fromEntries((Object.keys(ENTRY) as Pass[]).map((e) => [e, mk(e)])) as Record<Pass, GPUComputePipeline>;
    this.u = new Uniforms(d, U_SRC + 4 * 3 * MAX_SRC, 'pigment');
  }

  /** the sheet's outline as the medium has it (signed distance per sim cell, mm), for a renderer */
  get edgeBuffer(): GPUBuffer { return this.edgeBuf; }

  /** The water other sources lay from now on (a brush: put the medium after it in InkSim.setSources) carries this
   *  pigment per unit water (coats when it fills the paper; by id, among the medium's); null: clear water. */
  setCarry(mix: Record<string, number> | null) {
    const c = [0, 1, 2, 3].map((j) => (mix && this.ids[j] ? mix[this.ids[j]] ?? 0 : 0));
    for (const id of Object.keys(mix ?? {})) if (!this.ids.includes(id)) throw new Error(`PigmentMedium: ${id} is not one of ${this.ids.join(', ')}`);
    this.carrying = c.some((v) => v > 0);
    this.u.set(48, ...c).upload();
  }

  attach(sim: InkSim, bufs: [InkBuffers, InkBuffers]) {
    const b0 = bufs[0];
    if (!b0.fIn || !b0.macroIn || !b0.label || !b0.beadAcc) throw new Error('PigmentMedium: the ink sim does not share its populations and beads');
    this.sim = sim;
    const d = this.gpu.device, N = sim.N, p = sim.opts.params;
    for (const b of [...this.pFlow, this.pSurf, this.pDep, this.pAcc, this.edgeBuf]) b?.destroy();
    this.pFlow = [storageBuffer(d, N * 16, 'pigment-flowA'), storageBuffer(d, N * 16, 'pigment-flowB')];
    this.pSurf = storageBuffer(d, N * 16, 'pigment-film');
    this.pDep = storageBuffer(d, 4 * N * 16, 'pigment-dep');
    this.pAcc = storageBuffer(d, N * 32, 'pigment-beads');
    this.edgeBuf = storageBuffer(d, N * 4, 'pigment-edge');
    const edge = this.edge ?? new Float32Array(N).fill(-1e3);
    if (edge.length !== N) throw new Error(`PigmentMedium: the outline has ${edge.length} cells, the sim ${N}`);
    d.queue.writeBuffer(this.edgeBuf, 0, edge);
    const tex = (label: string) => d.createTexture({
      size: [sim.W, sim.H], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, label,
    });
    for (const t of [this.face, this.mat, this.matZ]) t?.destroy();
    this.face = tex('pigment-face');
    this.mat = tex('pigment-mat');
    this.matZ = tex('pigment-matZ');
    // uniforms: the pigments' physics per channel, the sim's permeability, the sources
    const ph = (f: keyof PigmentPhysics) => [0, 1, 2, 3].map((c) => (this.ids[c] ? PIGMENT_PHYSICS[this.ids[c]][f] : 0));
    const dt = p.dt;
    this.u
      .setU32(0, sim.W).setU32(1, sim.H).setU32(2, N).setU32(3, this.sources.length)
      // (a bead's least water: as the sim's beads, ink_sim.wgsl surfWet)
      .set(4, dt, p.fixDry, (p.cellNoise ?? 0) > 0 ? 0.05 : 1e-5, 0)
      .set(8, ...sim.opts.simMin, ...sim.opts.simSize)
      .set(12, ...ph('strain')).set(16, ...ph('settle')).set(20, ...ph('stain')).set(24, ...ph('cap'))
      .set(28, ...ph('filt')).set(32, ...ph('lake')).set(36, ...ph('lakeRate')).set(40, ...ph('host'))
      .set(44, p.krMin, p.krLo, p.krHi, 0)
      .set(52, ...ph('lakeCap')).set(56, ...ph('lakeOff'));
    this.spans = this.sources.map((s, i) => {
      const a = Math.round(s.t / dt), n = Math.max(1, Math.round((s.dur ?? 0.1) / dt));
      const c = [0, 1, 2, 3].map((j) => (this.ids[j] ? s.pigments[this.ids[j]] ?? 0 : 0));
      const pos = s.pos ?? [0, 0];
      const o = U_SRC + 12 * i;
      this.u.set(o, pos[0], pos[1], s.radius, s.water).set(o + 4, ...c).set(o + 8, a, n, s.shape === 'wash' ? 1 : 0, s.reach ?? 1e9);
      return [a, a + n];
    });
    this.u.upload();
    const buf = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } });
    const U = buf(0, this.u.buffer);
    const g = (pipe: GPUComputePipeline, entries: GPUBindGroupEntry[], group = 0) => d.createBindGroup({ layout: pipe.getBindGroupLayout(group), entries });
    this.sizeGroup = g(this.pipes.size, [U, buf(14, this.edgeBuf), buf(15, b0.stat)]);
    // parity p: the step reads pFlow[p] and writes pFlow[1 − p]; bufs[p] holds the sim's state before (…In) and
    // after its flow
    this.groups = [0, 1].map((par) => {
      const b = bufs[par], pin = this.pFlow[par], pout = this.pFlow[1 - par];
      const P = this.pipes, sf = buf(4, b.surf), ps = buf(8, this.pSurf), pd = buf(9, this.pDep), ck = buf(10, b.clock);
      const lb = buf(11, b.label!), ba = buf(12, b.beadAcc!), pa = buf(13, this.pAcc), ed = buf(14, this.edgeBuf);
      return {
        pre: g(P.pre, [U, sf, pd]),
        flow: g(P.flow, [U, buf(1, b.fIn!), buf(2, b.macroIn!), buf(3, b.macro), sf, buf(5, b.stat), buf(6, pin), buf(7, pout), ps, pd]),
        clear: g(P.clear, [U, pa]),
        sum: g(P.sum, [U, sf, ps, ck, lb, ba, pa]),
        share: g(P.share, [U, sf, ps, lb, ba, pa]),
        mark: g(P.mark, [U, sf, pd]),
        carry: g(P.carry, [U, sf, ps, pd]),
        source: g(P.source, [U, sf, ps, ck, ed]),
        // (packing after a step of parity p: the latest pore water is pFlow[1 − p], the latest ρ bufs[p].macro)
        pack: g(P.pack, [U, buf(3, b.macro), buf(5, b.stat), buf(6, pout), ps, pd]),
      };
    });
    this.packOut = g(this.pipes.pack, [
      { binding: 0, resource: this.face.createView() }, { binding: 1, resource: this.mat.createView() }, { binding: 2, resource: this.matZ.createView() },
    ], 1);
  }

  reset(enc: GPUCommandEncoder) {
    if (!this.sim) return;
    for (const b of [...this.pFlow, this.pSurf, this.pDep, this.pAcc]) enc.clearBuffer(b);
    const pass = enc.beginComputePass({ label: 'pigment-size' });
    pass.setPipeline(this.pipes.size);
    pass.setBindGroup(0, this.sizeGroup);
    pass.dispatchWorkgroups(Math.ceil(this.sim.W / 16), Math.ceil(this.sim.H / 16));
    pass.end();
  }

  private run(pass: GPUComputePassEncoder, e: Exclude<Pass, 'size'>, parity: number) {
    const sim = this.sim!;
    pass.setPipeline(this.pipes[e]);
    pass.setBindGroup(0, this.groups[parity][e]);
    pass.dispatchWorkgroups(Math.ceil(sim.W / 16), Math.ceil(sim.H / 16));
  }

  encodeAt(stage: InkStage, pass: GPUComputePassEncoder, _step: number, parity: number) {
    if (!this.sim) return;
    if (stage === 'preFlow') this.run(pass, 'pre', parity);
    else if (stage === 'postFlow') this.run(pass, 'flow', parity);
    else {
      for (const e of ['clear', 'sum', 'share'] as const) this.run(pass, e, parity);
      if (this.carrying) this.run(pass, 'mark', parity);
    }
  }

  encode(pass: GPUComputePassEncoder, step: number, parity: number) {
    if (!this.sim) return;
    if (this.carrying) this.run(pass, 'carry', parity);
    if (this.spans.some(([a, b]) => step >= a && step < b)) this.run(pass, 'source', parity);
  }

  /** Write the render textures from the sim's current state (after InkSim.advanceTo). */
  pack(enc: GPUCommandEncoder) {
    const sim = this.sim;
    if (!sim) return;
    // the last step taken had parity (steps − 1) & 1
    const pass = enc.beginComputePass({ label: 'pigment-pack' });
    pass.setPipeline(this.pipes.pack);
    pass.setBindGroup(0, this.groups[(sim.steps + 1) & 1].pack);
    pass.setBindGroup(1, this.packOut);
    pass.dispatchWorkgroups(Math.ceil(sim.W / 16), Math.ceil(sim.H / 16));
    pass.end();
  }
}
