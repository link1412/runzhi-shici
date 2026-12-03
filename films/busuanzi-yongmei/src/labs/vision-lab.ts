// Vision lab (?lab=vision; films/busuanzi-yongmei/docs/vision/DESIGN.md §5): a spectral still life — 墨/赭石 bark, a red plum of 胭脂
// over 蛤粉, snow, bluish ice, a 石青 and a 石绿 rock, 腊梅 in 藤黄 — through a compressed night (dusk, the full moon,
// the dark before dawn, the blue hour, sunrise, morning; packages/engine/src/vision/timeline.ts), the eye adapting along it.
// Four panels: the physical radiance (a camera exposed for the white), what the eye sees, the painting (the
// percept unmixed into the palette and laid on xuan), and a debug view.
//
// Stateless per frame: the light, the eye's adaptation (tabulated at init) and the unmixing (table + LM, no warm
// start) depend only on t.
//   &clock=24          freeze the clock (hours; 24 = midnight) with a fully adapted eye
//   &adapt=full        a fully adapted eye all along (no lag)
//   &compression=60    eye seconds per film second (default `clock`: the eye keeps the clock's time, as through a
//                      real night)
//   &dbg=0…4           the debug panel: pigments, fit error, the percept, rod hue / chroma gain, candidate sets
//   &iters=4           LM steps per candidate set;  &smooth=0  no bilateral regularisation

import { Uniforms, storageBuffer, type Gpu } from '@runzhi/engine/core/gpu';
import { computePipeline, fullscreenPipeline } from '@runzhi/engine/core/shaders';
import { Paper } from '@runzhi/engine/media/paper';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { D65 } from '@runzhi/engine/pigments/data';
import { PALETTE } from '@runzhi/engine/pigments/palette';
import { lutParamHash } from '@runzhi/engine/unmix/lut-grid';
import { UnmixLut } from '@runzhi/engine/unmix/lut';
import { recipeText, targetOf } from '@runzhi/engine/unmix/solve';
import { adaptedTo, EYE, eyeFrame, perceive, stimulusOf, type EyeFrame, type EyeParams, type Stimulus } from '@runzhi/engine/vision/eye';
import { EYE_DEFINES, lutWords, packUnmix } from '@runzhi/engine/vision/gpu-pack';
import { MATERIALS } from '@runzhi/engine/vision/materials';
import { EyeTrack, NIGHT_KEYS, momentAt, type Moment } from '@runzhi/engine/vision/timeline';
import { skyAt, illuminationAt } from '@runzhi/engine/vision/light';
import { spectrum, type V3 } from '@runzhi/engine/pigments/spectral';

const Q = new URLSearchParams(location.search);
const LUT_URL = '/assets/yongmei/vision/unmix_lut';

const DUR = NIGHT_KEYS[NIGHT_KEYS.length - 1][0];
export const VISION_LAB_SHOTS = [
  { id: 'v-dusk', label: '黄昏', caption: '日落后:暖色还在,太阳 −7° 前后红梅失去胭脂', from: 0, to: 10 },
  { id: 'v-moon', label: '月夜', caption: '满月当空 0.25 lx:视杆接手,红梅成墨,冰与石青带一点淡蓝', from: 10, to: 34 },
  { id: 'v-dawn', label: '黎明', caption: '月落,黎明前最暗(0.05 lx);蓝调里冰是淡花青', from: 34, to: 46.2 },
  { id: 'v-rise', label: '日出', caption: '民用晨光压进一秒:视锥醒来,红梅成胭脂', from: 46.2, to: 52 },
  { id: 'v-morning', label: '清晨', caption: '日光:各色归位', from: 52, to: DUR },
];

/** a point inside each material, world units (for the probe) */
const SAMPLE: Record<string, [number, number]> = {
  snow: [150, 12], ice: [110, 2], petal: [76, 34.5], bark: [140, 77], rockBlue: [28, 76], rockGreen: [66, 82], flower: [104, 74],
};
const WORLD = [160, 90];
const UFLOATS = 16 + 7 * 4 + 21 * 4 + 9 * 4;

const hexLin = (h: string): V3 => {
  const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return v.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as V3;
};

interface FrameState {
  t: number;
  m: Moment;
  fr: EyeFrame;
  stim: Stimulus[][];
  percept: V3[];
  recipe: Float64Array[];
  dE: number[];
}

export class VisionLabScene implements Scene {
  readonly id = 'vision-lab';
  private gpu!: Gpu;
  /** the eye runs on the clock (default) or at a fixed compression (&compression=60) */
  private followClock = (Q.get('compression') ?? 'clock') === 'clock';
  private p: EyeParams = { ...EYE, compression: this.followClock ? EYE.compression : Number(Q.get('compression')) };
  private track!: EyeTrack;
  private lut!: UnmixLut;
  private cst!: GPUBuffer;
  private lutBuf!: GPUBuffer;
  private rec: GPUBuffer | null = null;
  private rec2: GPUBuffer | null = null;
  private grid = [0, 0];
  private solvePipe!: GPUComputePipeline;
  private smoothPipe!: GPUComputePipeline;
  private panelPipe!: GPURenderPipeline;
  private overlay!: GPURenderPipeline;
  private layer!: TextLayer;
  private u!: Uniforms;
  private paper!: Paper;
  private sampler!: GPUSampler;
  private samplerC!: GPUSampler;
  private state: FrameState | null = null;
  private clockFix = Q.has('clock') ? Number(Q.get('clock')) : null;
  private fullAdapt = Q.get('adapt') === 'full';
  private view = Number(Q.get('dbg') ?? 0);
  private iters = Number(Q.get('iters') ?? 4);
  private smooth = Q.get('smooth') !== '0';
  private lutWarning = '';

  async init(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    const [bin, meta] = await Promise.all([
      fetch(`${LUT_URL}.bin`).then((r) => {
        if (!r.ok) throw new Error(`unmix LUT: ${r.status}`);
        return r.arrayBuffer();
      }),
      fetch(`${LUT_URL}.json`).then((r) => r.json() as Promise<{ hash: string }>),
    ]);
    if (meta.hash !== lutParamHash()) {
      this.lutWarning = `unmix LUT is stale (${meta.hash} ≠ ${lutParamHash()}): run tools/vision/build-unmix-lut.ts`;
      (globalThis as unknown as { __filmLog?: (l: string, s: string) => void }).__filmLog?.('warn', this.lutWarning);
    }
    const bytes = new Uint8Array(bin);
    this.lut = new UnmixLut(bytes);
    const packed = packUnmix();
    this.cst = d.createBuffer({ size: packed.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'vision-cst' });
    d.queue.writeBuffer(this.cst, 0, packed.data);
    const words = lutWords(bytes);
    this.lutBuf = storageBuffer(d, words.byteLength, 'vision-lut');
    d.queue.writeBuffer(this.lutBuf, 0, words);
    const defines = { ...packed.defines, ...EYE_DEFINES };
    this.solvePipe = computePipeline(d, 'vision/solve.wgsl', 'main', defines);
    this.smoothPipe = computePipeline(d, 'vision/smooth.wgsl', 'main', defines);
    this.panelPipe = fullscreenPipeline(d, 'vision/panels.wgsl', HDR_FORMAT, defines);
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.overlay = fullscreenPipeline(d, 'yongmei/overlay2d.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.layer = new TextLayer(d, 1280, 720);
    this.u = new Uniforms(d, UFLOATS, 'vision-lab');
    this.paper = new Paper(gpu, { widthMm: 48, heightMm: 27, texW: 2048, texH: 1152, seed: 11 });
    await this.paper.generate();
    this.sampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.samplerC = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.track = new EyeTrack(DUR + 1, { p: this.p, followClock: this.followClock });
  }

  /** the moment, the eye and the still life's percepts and recipes at film time t (CPU) */
  private stateAt(t: number): FrameState {
    if (this.state && this.state.t === t) return this.state;
    let m: Moment;
    if (this.clockFix !== null) {
      const sky = skyAt(this.clockFix);
      const light = illuminationAt(sky);
      const white = stimulusOf(spectrum(1), light.global);
      m = { t, sky, light, white, La: white.Y * 0.5, Las: white.V * 0.5 };
    } else m = momentAt(t);
    const es = this.clockFix !== null || this.fullAdapt ? adaptedTo(m.La, m.Las) : this.track.at(t);
    const fr = eyeFrame(es, m.La, m.Las, m.white, this.p);
    const L = m.light;
    const stim = MATERIALS.map((mt) => [stimulusOf(mt.R, L.diffuse), stimulusOf(mt.R, L.sun), stimulusOf(mt.R, L.moon)]);
    const percept: V3[] = [], recipe: Float64Array[] = [], dE: number[] = [];
    for (const mt of MATERIALS) {
      const pc = perceive(stimulusOf(mt.R, L.global), fr, this.p).lab;
      const s = this.lut.solve(targetOf(pc), this.iters);
      percept.push(pc);
      recipe.push(s.c);
      dE.push(s.dE);
    }
    this.state = { t, m, fr, stim, percept, recipe, dE };
    return this.state;
  }

  update(_enc: GPUCommandEncoder, f: FrameInfo) {
    this.stateAt(f.t);
  }

  private ensureGrid(w: number, h: number) {
    if (this.grid[0] === w && this.grid[1] === h && this.rec) return;
    this.rec?.destroy();
    this.rec2?.destroy();
    this.grid = [w, h];
    this.rec = storageBuffer(this.gpu.device, w * h * 64, 'vision-rec');
    this.rec2 = storageBuffer(this.gpu.device, w * h * 64, 'vision-rec2');
  }

  private writeUniforms(s: FrameState, pw: number, ph: number) {
    const fr = s.fr, sky = s.m.sky;
    const dir = (elev: number, az: number) => {
      const r = Math.PI / 180;
      return [Math.sin(az * r) * Math.cos(elev * r), -Math.cos(az * r) * Math.cos(elev * r), Math.sin(elev * r)];
    };
    const roi = this.paper.spec.roi;
    const dispWhite = D65.Y.reduce((a, b) => a + b, 0);
    this.u
      .set(0, fr.area, fr.a1, fr.a2, fr.m)
      .set(4, ...fr.white, fr.whiteMes)
      .set(8, fr.whiteY, fr.whiteV, fr.D, fr.brightness * fr.transient)
      .set(12, fr.chromaAdapt, fr.rodReady, this.p.nightBlue[0], this.p.nightBlue[1])
      .set(16, pw, ph, this.grid[0], this.grid[1])
      .set(20, this.view, this.iters, 0.9 / Math.max(s.m.white.Y, 1e-9), s.t)
      .set(24, ...dir(sky.sunElev, sky.sunAz), 0)
      .set(28, ...dir(sky.moonAlt, sky.moonAz), 0)
      .set(32, roi.x, roi.y, roi.w, roi.h)
      // texel; sheet mm per world unit (the painting is 240 mm wide); relief
      .set(36, 1 / this.paper.spec.texW, 1 / this.paper.spec.texH, 240 / WORLD[0], 2.5)
      .set(40, dispWhite, this.smooth ? 1 : 0, 2.0, 1.5);
    s.stim.forEach((ls, m) => ls.forEach((st, k) => this.u.set(44 + (3 * m + k) * 4, st.X, st.Y, st.Z, st.V)));
    PALETTE.forEach((pg, j) => this.u.set(44 + 84 + 4 * j, ...hexLin(pg.swatch), 1));
    this.u.upload();
  }

  /** the solve and smoothing passes for the current uniforms */
  private compute(enc: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites) {
    const d = this.gpu.device;
    const [w, h] = this.grid;
    const solveBg = d.createBindGroup({
      layout: this.solvePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: { buffer: this.cst } },
        { binding: 2, resource: { buffer: this.lutBuf } },
        { binding: 3, resource: { buffer: this.rec! } },
      ],
    });
    const smoothBg = d.createBindGroup({
      layout: this.smoothPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: { buffer: this.rec! } },
        { binding: 2, resource: { buffer: this.rec2! } },
      ],
    });
    const pass = enc.beginComputePass({ label: 'vision-solve', timestampWrites });
    pass.setPipeline(this.solvePipe);
    pass.setBindGroup(0, solveBg);
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    pass.setPipeline(this.smoothPipe);
    pass.setBindGroup(0, smoothBg);
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    pass.end();
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const s = this.stateAt(f.t);
    const pw = Math.floor(f.width / 2), ph = Math.floor(f.height / 2);
    this.ensureGrid(Math.max(8, Math.round(pw / 2)), Math.max(8, Math.round(ph / 2)));
    this.writeUniforms(s, pw, ph);
    this.compute(enc);
    const d = this.gpu.device;
    let pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.panelPipe);
    pass.setBindGroup(0, d.createBindGroup({
      layout: this.panelPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: { buffer: this.cst } },
        { binding: 2, resource: { buffer: this.rec2! } },
        { binding: 3, resource: this.paper.a.createView() },
        { binding: 4, resource: this.sampler },
      ],
    }));
    pass.draw(3);
    pass.end();
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${f.t.toFixed(4)}|${f.width}|${this.view}`, (g, w, h) => this.drawOverlay(g as OffscreenCanvasRenderingContext2D, w, h, s));
    pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.overlay);
    pass.setBindGroup(0, d.createBindGroup({
      layout: this.overlay.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.layer.texture.createView() }, { binding: 1, resource: this.samplerC }],
    }));
    pass.draw(3);
    pass.end();
  }

  private drawOverlay(g: OffscreenCanvasRenderingContext2D, W: number, H: number, s: FrameState) {
    const u = W / 1920, pw = W / 2, ph = H / 2;
    const sky = s.m.sky, fr = s.fr;
    const lux = s.m.white.Y * Math.PI;
    const hh = ((sky.clock % 24) + 24) % 24;
    const clock = `${String(Math.floor(hh)).padStart(2, '0')}:${String(Math.floor((hh % 1) * 60)).padStart(2, '0')}`;
    const shot = VISION_LAB_SHOTS.find((x) => s.t < x.to) ?? VISION_LAB_SHOTS[VISION_LAB_SHOTS.length - 1];
    const box = (x: number, y: number, w: number, h: number) => {
      g.fillStyle = 'rgba(12,12,14,0.55)';
      g.fillRect(x, y, w, h);
    };
    const titles = ['物理辐亮度(相机按白曝光)', '眼睛看见的', '画:反解成宣纸上的颜料', ['调试:颜料(主色 + 斜线次色)', '调试:拟合误差 ΔE94(0–10)', '调试:画家要画的感知色', '调试:R 视杆色相 · G 彩度增益 · B m', '调试:候选颜料组数'][this.view] ?? '调试'];
    g.textBaseline = 'top';
    titles.forEach((tt, i) => {
      const x = (i % 2) * pw, y = Math.floor(i / 2) * ph;
      g.font = `${20 * u}px "Songti SC", "STSong", serif`;
      const tw = g.measureText(tt).width;
      box(x + 10 * u, y + 10 * u, tw + 20 * u, 32 * u);
      g.fillStyle = 'rgba(240,236,228,0.95)';
      g.fillText(tt, x + 20 * u, y + 16 * u);
    });
    // the moment
    {
      const lines = [
        `${shot.label} · ${shot.caption}`,
        `t ${s.t.toFixed(2)} s   ${this.clockFix !== null ? '定格' : ''}${clock}   太阳 ${sky.sunElev.toFixed(1)}°   月 ${sky.moonAlt.toFixed(1)}°   ${lux < 10 ? lux.toPrecision(2) : lux.toFixed(0)} lx`,
        `适应 ${this.fullAdapt || this.clockFix !== null ? '完全' : this.followClock ? '随钟点' : `压缩 ${this.p.compression}×`}   瞳孔 ${Math.sqrt((4 * fr.area) / Math.PI).toFixed(1)} mm   m ${fr.m.toFixed(2)}   α₁ ${fr.a1.toFixed(2)}   彩度 ${fr.chromaAdapt.toFixed(2)}   眼增益 ${(fr.brightness * fr.transient).toFixed(2)}`,
      ];
      g.font = `${15 * u}px "Songti SC", "STSong", Menlo, monospace`;
      const tw = Math.max(...lines.map((l) => g.measureText(l).width));
      const x = W - tw - 30 * u, y = 52 * u;
      box(x - 10 * u, y - 6 * u, tw + 20 * u, 76 * u);
      g.fillStyle = 'rgba(240,236,228,0.95)';
      lines.forEach((l, i) => g.fillText(l, x, y + i * 23 * u));
    }
    // the recipes, per material (CPU path, same as the GPU's up to f32)
    {
      g.font = `${14 * u}px "Songti SC", "STSong", Menlo, monospace`;
      const rows = MATERIALS.map((mt, i) => {
        const p = s.percept[i];
        return `${mt.zh.padEnd(3, '　')} L ${p[0].toFixed(0).padStart(3)} C ${Math.hypot(p[1], p[2]).toFixed(1).padStart(4)}  → ${recipeText(s.recipe[i])}${s.dE[i] > 1 ? `  (ΔE ${s.dE[i].toFixed(1)})` : ''}`;
      });
      const tw = Math.max(...rows.map((l) => g.measureText(l).width));
      const x = W - tw - 30 * u, y = H - rows.length * 21 * u - 22 * u;
      box(x - 10 * u, y - 8 * u, tw + 20 * u, rows.length * 21 * u + 14 * u);
      g.fillStyle = 'rgba(240,236,228,0.95)';
      rows.forEach((l, i) => g.fillText(l, x, y + i * 21 * u));
    }
    if (this.lutWarning) {
      g.fillStyle = 'rgba(255,80,60,0.95)';
      g.font = `${14 * u}px Menlo, monospace`;
      g.fillText(this.lutWarning, 20 * u, H - 24 * u);
    }
  }

  // ------------------------------------------------------------------------------- hooks (tools/render.mjs eval)

  /** CPU numbers at film time t: the moment, the eye, each material's percept and recipe */
  stateJson(t: number) {
    const s = this.stateAt(t);
    return {
      t, clock: s.m.sky.clock, sunElev: s.m.sky.sunElev, moonAlt: s.m.sky.moonAlt, lux: s.m.white.Y * Math.PI,
      eye: { m: s.fr.m, a1: s.fr.a1, chroma: s.fr.chromaAdapt, gain: s.fr.brightness * s.fr.transient, D: s.fr.D },
      mats: Object.fromEntries(MATERIALS.map((mt, i) => [mt.id, { percept: s.percept[i], recipe: recipeText(s.recipe[i]), c: Array.from(s.recipe[i]), dE: s.dE[i] }])),
    };
  }

  /** the GPU's recipes at each material's sample point against the CPU path's, at film time t (grid w × h) */
  async probe(t: number, w = 480, h = 270) {
    const s = this.stateAt(t);
    this.ensureGrid(w, h);
    this.writeUniforms(s, 2 * w, 2 * h);
    const d = this.gpu.device;
    const enc = d.createCommandEncoder();
    this.compute(enc);
    const bytes = w * h * 64;
    const rb = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    enc.copyBufferToBuffer(this.rec!, 0, rb, 0, bytes);
    d.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ);
    const a = new Float32Array(rb.getMappedRange().slice(0));
    rb.unmap();
    rb.destroy();
    const out: Record<string, unknown> = {};
    MATERIALS.forEach((mt, i) => {
      const [x, y] = SAMPLE[mt.id];
      const k = (Math.floor((y / WORLD[1]) * h) * w + Math.floor((x / WORLD[0]) * w)) * 16;
      const c = Array.from(a.subarray(k, k + 9));
      out[mt.id] = {
        gpu: recipeText(c), cpu: recipeText(s.recipe[i]), gpuC: c.map((v) => +v.toFixed(4)), cpuC: Array.from(s.recipe[i], (v) => +v.toFixed(4)),
        gpuDE: +a[k + 9].toFixed(3), cpuDE: +s.dE[i].toFixed(3), sets: a[k + 10],
        gpuLab: Array.from(a.subarray(k + 12, k + 15), (v) => +v.toFixed(2)), cpuLab: s.percept[i].map((v) => +v.toFixed(2)),
      };
    });
    return out;
  }

  /** milliseconds of GPU work for the solve + smoothing passes at a grid (median of n runs; GPU timestamps when the
   *  device has them, else wall clock) */
  async timeSolve(t: number, w = 480, h = 270, n = 5) {
    const s = this.stateAt(t);
    this.ensureGrid(w, h);
    this.writeUniforms(s, 2 * w, 2 * h);
    const d = this.gpu.device;
    const ms: number[] = [];
    const qs = this.gpu.timestamps ? d.createQuerySet({ type: 'timestamp', count: 2 }) : null;
    const qb = qs ? d.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : null;
    const rb = qs ? d.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }) : null;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      const enc = d.createCommandEncoder();
      this.compute(enc, qs ? { querySet: qs, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } : undefined);
      if (qs && qb && rb) {
        enc.resolveQuerySet(qs, 0, 2, qb, 0);
        enc.copyBufferToBuffer(qb, 0, rb, 0, 16);
      }
      d.queue.submit([enc.finish()]);
      if (rb) {
        await rb.mapAsync(GPUMapMode.READ);
        const v = new BigUint64Array(rb.getMappedRange().slice(0));
        rb.unmap();
        ms.push(Number(v[1] - v[0]) / 1e6);
      } else {
        await d.queue.onSubmittedWorkDone();
        ms.push(performance.now() - t0);
      }
    }
    qs?.destroy();
    return { ms: ms.sort((x, y) => x - y)[Math.floor(n / 2)], gpuTimer: !!qs };
  }

  /** milliseconds per whole frame at W × H (solve, smoothing, panels, overlay): n frames submitted back to back,
   *  wall clock to the last one done (throughput; Apple GPUs' pass timestamps overlap and mislead) */
  async timeFrame(t: number, W = 1920, H = 1080, n = 20) {
    const d = this.gpu.device;
    const tex = d.createTexture({ size: [W, H], format: HDR_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const one = () => {
      const enc = d.createCommandEncoder();
      this.render(enc, { t, width: W, height: H } as FrameInfo, tex.createView());
      d.queue.submit([enc.finish()]);
    };
    one();
    await d.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) one();
    await d.queue.onSubmittedWorkDone();
    const ms = (performance.now() - t0) / n;
    tex.destroy();
    return +ms.toFixed(2);
  }
}
