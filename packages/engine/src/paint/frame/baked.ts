// A level painted ahead (films/busuanzi-yongmei/docs/paint/frames.md §9): its sim run once to its end, and what it left kept with when
// things came to each cell — then played back by developing (显影) that end cell by cell as the level's clock passes
// those times: a pass over its cells a frame in place of the sim's steps. What the painting draws is the same two
// fields the sim packs (ink_sim.wgsl's out and depth, with their mips), so a level baked and one live are drawn alike.
//
// The bake runs the sim twice (as a stroke atlas bake does): to its end, to see what it leaves —
// then again, noting after each pack (every `every` s of its clock) when each cell's coarse + fine ink first reached
// 15 % and 85 % of its end, when the water first reached it, and its wetness's course (wet, half dried, dry; how wet).
// Kept in the dev server's cache (out/cache; GET / POST /__film/cache) under a key hashed from everything the run
// follows from (levelKey); a level whose key is not there is baked when first asked for.
//
// Played back (yongmei/bake.wgsl develop), a cell's ink comes on the straight line through its 15 % and 85 % times;
// its water mark when the water came; its wetness rises as the water comes, holds, falls to half by its half-dried
// time and to nothing by its dry one. A wash's wet front and a stroke's bleed spread as they ran; what the sim does
// that is not monotone (ink carried off a cell again) shows only as it ends. Fronts may take its cells back along
// their clocks (Rewind): the painting comes off the paper as it went on, backwards, where they have passed.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { Uniforms } from '../../core/gpu';
import { Hash } from '../../core/hash';
import { shaderModule, shaderSource } from '../../core/shaders';
import { CHUNK_CELLS, LiveLevel, levelInputs, type LevelInputs, type PaintKit, type PaintLevel } from './live';
import type { LevelPlan } from './plan';

/** bumped when what a run does changes in a way its key does not see (the brushes' mechanics, the sources' code on
 *  the CPU, the bake's own course) */
const BAKE_VERSION = 1;
/** the shares of a cell's ink whose times are kept, and the wetness from which it counts as wet */
const LO = 0.15;
const HI = 0.85;
const WET_IN = 0.2;
/** a cell's end ink below which its times are not kept (it shows nothing) */
const EPS = 1e-5;
/** floats in bake.wgsl's B */
const B_FLOATS = 20;
/** bytes a cell: fin, tim, wet (bake.wgsl) */
const CELL_BYTES = 16 + 16 + 8;
/** as InkSim's out */
const OUT_MIPS = 8;

interface Pipes {
  capture: GPUComputePipeline;
  time: GPUComputePipeline;
  develop: GPUComputePipeline;
  mip: GPUComputePipeline;
}
const pipesOf = new WeakMap<GPUDevice, Pipes>();

function pipes(d: GPUDevice): Pipes {
  let p = pipesOf.get(d);
  if (!p) {
    const m = shaderModule(d, 'yongmei/bake.wgsl');
    const mk = (entryPoint: string) => d.createComputePipeline({ layout: 'auto', compute: { module: m, entryPoint }, label: `bake:${entryPoint}` });
    const mip = d.createComputePipeline({ layout: 'auto', compute: { module: shaderModule(d, 'media/mip_down.wgsl'), entryPoint: 'down' }, label: 'bake:mip' });
    p = { capture: mk('capture'), time: mk('time'), develop: mk('develop'), mip };
    pipesOf.set(d, p);
  }
  return p;
}

/**
 * What a level's run follows from, hashed — its bake's name in the cache: its grid, ink and schedule; each stroke's
 * brush, load and timing and its hand along it (sampled); the washes' maps and timing; the paper, the brushes' tables
 * and relief (kit.key); the shaders the run goes through. Not its pigments (they are the painting's) or its start.
 */
export function levelKey(kit: PaintKit, x: LevelInputs): string {
  const h = new Hash().word(BAKE_VERSION);
  const l = x.plan;
  h.text(JSON.stringify({ grid: x.grid, params: x.params, dry: x.dry ?? null, end: x.end ?? null, last: x.last, bind: l.bind ?? null }));
  const specs = new Map<unknown, string>();
  for (const s of x.strokes) {
    let spec = specs.get(s.spec);
    if (spec === undefined) specs.set(s.spec, (spec = JSON.stringify(s.spec)));
    h.text(spec).text(JSON.stringify([s.T, s.t0, s.dip ?? null, s.load ?? null, s.brush ?? null, s.wet ?? null, s.seed ?? null]));
    for (let i = 0; i <= 16; i++) h.text(JSON.stringify(s.pose((s.T * i) / 16)));
  }
  for (const w of x.washes) h.text(JSON.stringify([w.t0, w.t1, w.dur ?? null, w.rate ?? null, w.pour ?? null])).words(w.map);
  // (drops only where a level has them, so the other levels' keys are as they were)
  if (l.drops?.length) h.text(JSON.stringify(l.drops));
  h.text(kit.key);
  for (const f of ['media/ink_sim.wgsl', 'brush/deposit.wgsl', 'media/wash.wgsl']) h.text(shaderSource(f));
  return `lv-${h.hex()}`;
}

/** where a level's run ends: as planned, or a while after its last stroke or wash */
function endOf(x: LevelInputs) {
  return x.end ?? x.last + 6;
}

interface Head {
  v: number;
  key: string;
  id: string;
  W: number;
  H: number;
  end: number;
  every: number;
}

/** the bake as stored: a JSON line padded to 16 bytes, then fin, tim and wet (bake.wgsl), unpadded */
function blobOf(head: Head, parts: Uint8Array[]) {
  const text = JSON.stringify(head);
  const enc = new TextEncoder();
  const pad = (16 - ((enc.encode(text).length + 1) % 16)) % 16;
  const top = enc.encode(text + ' '.repeat(pad) + '\n');
  const out = new Uint8Array(top.length + parts.reduce((n, p) => n + p.length, 0));
  out.set(top, 0);
  let at = top.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function headOf(blob: ArrayBuffer): { head: Head; at: number } {
  const b = new Uint8Array(blob, 0, Math.min(blob.byteLength, 4096));
  const nl = b.indexOf(10);
  if (nl < 0) throw new Error('bake: no header');
  return { head: JSON.parse(new TextDecoder().decode(b.subarray(0, nl))) as Head, at: nl + 1 };
}

/** run a level to its end and time it (above); the bake as stored */
export async function bakeLevel(kit: PaintKit, x: LevelInputs, key: string, every = 0.02): Promise<ArrayBuffer> {
  const d = kit.gpu.device, P = pipes(d);
  const live = new LiveLevel(kit, x.plan, x);
  const ink = live.ink, W = ink.W, H = ink.H, N = W * H;
  // (the beads shape only the standing water's surface, which the painting does not draw)
  ink.beadIters = 0;
  const end = endOf(x);
  const chunk = Math.max(8, Math.floor(CHUNK_CELLS / N));
  const buf = (bytes: number, label: string) => d.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, label });
  const fin = buf(16 * N, 'bake-fin'), tim = buf(16 * N, 'bake-tim'), wet = buf(8 * N, 'bake-wet');
  const u = new Uniforms(d, B_FLOATS, 'bake');
  const base = (tex: GPUTexture) => tex.createView({ baseMipLevel: 0, mipLevelCount: 1 });
  const group = (pipe: GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
    d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
  const gCapture = group(P.capture, [[0, base(ink.out)], [1, base(ink.depth!)], [2, { buffer: fin }], [3, { buffer: tim }], [4, { buffer: wet }]]);
  const gTime = group(P.time, [[0, base(ink.out)], [2, { buffer: fin }], [3, { buffer: tim }], [4, { buffer: wet }], [7, { buffer: u.buffer }]]);
  const dispatch = (enc: GPUCommandEncoder, pipe: GPUComputePipeline, g: GPUBindGroup) => {
    const pass = enc.beginComputePass({ label: 'bake' });
    pass.setPipeline(pipe);
    pass.setBindGroup(0, g);
    pass.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
    pass.end();
  };
  // the sim brought to t a chunk a submission, packed there, and then what is to be done with the pack
  const run = async (t: number, then: (enc: GPUCommandEncoder) => void) => {
    for (;;) {
      const enc = d.createCommandEncoder({ label: 'bake-run' });
      const left = ink.advanceTo(enc, t, chunk);
      if (left <= 0) {
        ink.pack(enc, t);
        then(enc);
      }
      d.queue.submit([enc.finish()]);
      await d.queue.onSubmittedWorkDone();
      if (left <= 0) return;
    }
  };
  const t0 = performance.now();
  await run(end, (enc) => dispatch(enc, P.capture, gCapture));
  const t1 = performance.now();
  for (let k = 1; ; k++) {
    const t = Math.min(end, k * every);
    u.set(0, t, end, LO, HI).set(4, EPS, WET_IN, 0, 0).upload();
    await run(t, (enc) => dispatch(enc, P.time, gTime));
    if (t >= end) break;
  }
  const read = async (src: GPUBuffer) => {
    const st = d.createBuffer({ size: src.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ, label: 'bake-read' });
    const enc = d.createCommandEncoder();
    enc.copyBufferToBuffer(src, 0, st, 0, src.size);
    d.queue.submit([enc.finish()]);
    await st.mapAsync(GPUMapMode.READ);
    const out = new Uint8Array(st.getMappedRange().slice(0));
    st.unmap();
    st.destroy();
    return out;
  };
  const parts = [await read(fin), await read(tim), await read(wet)];
  for (const b of [fin, tim, wet, u.buffer]) b.destroy();
  live.free();
  const blob = blobOf({ v: BAKE_VERSION, key, id: x.plan.id, W, H, end, every }, parts);
  console.log(`bake: ${x.plan.id} ${W}×${H} to ${end.toFixed(2)} s: ran ${((t1 - t0) / 1000).toFixed(1)} s, timed ${((performance.now() - t1) / 1000).toFixed(1)} s (${(blob.length / 2 ** 20).toFixed(0)} MB)`);
  return blob.buffer;
}

/** a line on a level's sheet moving along `dir` (unit), now `at` mm along it: the cells it has passed are taken back
 *  `k` s of the level's clock for every mm they lie behind it */
export interface Front {
  dir: [number, number];
  at: number;
  k: number;
}

/** fronts taking a level back along its clock (at most two; a cell goes as far back as the farther takes it), ragged
 *  by `rag` mm over `ragScale` mm; `dry`: the cells taken back show no water */
export interface Rewind {
  fronts: Front[];
  rag?: number;
  ragScale?: number;
  dry?: boolean;
}

/** a level played back from its bake */
export class BakedLevel implements PaintLevel {
  readonly out: GPUTexture;
  readonly depth: GPUTexture;
  /** its clock stops here (s): the bake's end */
  readonly end: number;
  private W: number;
  private H: number;
  private bufs: GPUBuffer[];
  private u: Uniforms;
  private group: GPUBindGroup;
  private mips: GPUBindGroup[] = [];
  private at = '';

  constructor(
    private kit: PaintKit,
    readonly plan: LevelPlan,
    blob: ArrayBuffer,
  ) {
    const d = kit.gpu.device, P = pipes(d);
    const { head, at } = headOf(blob);
    const W = (this.W = head.W), H = (this.H = head.H), N = W * H;
    if (blob.byteLength !== at + CELL_BYTES * N) throw new Error(`bake ${head.key}: ${blob.byteLength} bytes for ${W}×${H}`);
    this.end = head.end;
    let off = at;
    this.bufs = [16, 16, 8].map((bytes, i) => {
      const b = d.createBuffer({ size: bytes * N, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: `baked-${['fin', 'tim', 'wet'][i]}` });
      d.queue.writeBuffer(b, 0, blob, off, bytes * N);
      off += bytes * N;
      return b;
    });
    const mipLevelCount = Math.min(OUT_MIPS, Math.floor(Math.log2(Math.min(W, H))) + 1);
    const tex = (label: string) => d.createTexture({
      size: [W, H], mipLevelCount, format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, label,
    });
    this.out = tex('baked-out');
    this.depth = tex('baked-depth');
    this.u = new Uniforms(d, B_FLOATS, 'baked');
    const base = (t: GPUTexture) => t.createView({ baseMipLevel: 0, mipLevelCount: 1 });
    this.group = d.createBindGroup({
      layout: P.develop.getBindGroupLayout(0),
      entries: [
        { binding: 2, resource: { buffer: this.bufs[0] } },
        { binding: 3, resource: { buffer: this.bufs[1] } },
        { binding: 4, resource: { buffer: this.bufs[2] } },
        { binding: 5, resource: base(this.out) },
        { binding: 6, resource: base(this.depth) },
        { binding: 7, resource: { buffer: this.u.buffer } },
      ],
    });
    for (const t of [this.out, this.depth]) {
      for (let i = 1; i < mipLevelCount; i++) {
        this.mips.push(d.createBindGroup({
          layout: P.mip.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: t.createView({ baseMipLevel: i - 1, mipLevelCount: 1 }) },
            { binding: 1, resource: t.createView({ baseMipLevel: i, mipLevelCount: 1 }) },
          ],
        }));
      }
    }
  }

  /** its own clock when the painting's is at t */
  time(t: number) {
    return Math.min(Math.max(0, t - this.plan.start), this.end);
  }

  /** its fields developed to the painting's time t, less what the fronts take back (when either moved) */
  update(enc: GPUCommandEncoder, t: number, rw?: Rewind | null) {
    const lt = this.time(t);
    const fr = (rw?.fronts ?? []).filter((f) => f.k > 0).slice(0, 2);
    const at = JSON.stringify([lt, fr]);
    if (at === this.at) return;
    this.at = at;
    const P = pipes(this.kit.gpu.device);
    const f = (i: number) => (fr[i] ? [fr[i].dir[0], fr[i].dir[1], fr[i].at, fr[i].k] : [1, 0, 0, 0]) as [number, number, number, number];
    this.u
      .set(0, lt, this.end, LO, HI)
      .set(4, EPS, WET_IN, this.plan.cell, rw?.dry ? 1 : 0)
      .set(8, this.plan.box.x0, this.plan.box.y0, rw?.rag ?? 0, rw?.ragScale ?? 20)
      .set(12, ...f(0))
      .set(16, ...f(1))
      .upload();
    const pass = enc.beginComputePass({ label: 'baked-develop' });
    pass.setPipeline(P.develop);
    pass.setBindGroup(0, this.group);
    pass.dispatchWorkgroups(Math.ceil(this.W / 16), Math.ceil(this.H / 16));
    pass.setPipeline(P.mip);
    const per = this.mips.length / 2;
    this.mips.forEach((g, j) => {
      const i = j % per;
      pass.setBindGroup(0, g);
      pass.dispatchWorkgroups(Math.ceil(Math.max(1, this.W >> (i + 1)) / 8), Math.ceil(Math.max(1, this.H >> (i + 1)) / 8));
    });
    pass.end();
  }

  /** its grid's size on its sheet (mm) */
  get size(): [number, number] {
    return [this.W * this.plan.cell, this.H * this.plan.cell];
  }

  free() {
    for (const b of this.bufs) b.destroy();
    for (const t of [this.out, this.depth]) t.destroy();
    this.u.buffer.destroy();
  }
}

/** a level played back: from the cache if its bake is there, else baked now (and stored); `onlyCached`: null if
 *  it is not there */
export async function bakedLevel(kit: PaintKit, plan: LevelPlan, onlyCached = false): Promise<BakedLevel | null> {
  const x = levelInputs(kit, plan);
  const key = levelKey(kit, x);
  const r = await fetch(`/__film/cache?key=${key}`).catch(() => undefined);
  if (r?.status === 200) {
    const blob = await r.arrayBuffer();
    console.log(`bake: ${plan.id} from the cache (${key}, ${(blob.byteLength / 2 ** 20).toFixed(0)} MB)`);
    return new BakedLevel(kit, plan, blob);
  }
  if (onlyCached) return null;
  const blob = await bakeLevel(kit, x, key);
  const s = await fetch(`/__film/cache?key=${key}`, { method: 'POST', body: blob }).catch((e) => String(e));
  if (typeof s === 'string' || !s.ok) console.warn(`bake: ${plan.id}: could not store ${key}: ${typeof s === 'string' ? s : s.status}`);
  return new BakedLevel(kit, plan, blob);
}
