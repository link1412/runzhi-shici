// Petal lab (?lab=petal; films/busuanzi-yongmei/docs/brush/DESIGN.md B8, plum.md §8.6): pigments on xuan through the pigment medium
// (packages/engine/src/media/pigment.ts) riding the ink sim's water — one plum petal on its own small sheet (a PatchSheet, in the
// petal's coordinates, bounded by its outline: the 圈 drawn in glue-rich ink sizes the paper, and the wash stops
// there), 白粉 laid first and 胭脂 dropped in while it is damp (撞粉一瓣); then the 消寒图's five weathers, one
// petal each, the 胭脂 where the rhyme puts it — 上阴、下晴、左风、右雨、雪当中; then 胭脂 put in by a brush (its
// water carries the pigment); then 撞粉 itself, 粉 dropped into a damp wash of 胭脂; then a mineral, 石青, strained
// onto the face and granulating, with 花青 dropped into it. Seen from above as it is: x right, y up; tip up.
//
// Deterministic: each shot's sims step at a fixed dt from the shot's start and start over on a backward seek.
//   &view=1|2|3|4    the face's particles, the mat's dye, the dye's depth, wetness (red) / standing water (green)
//   &field=mm        the frame's width; &cx= &cy= its centre (mm)
//   &cell=mm         the sim's cell (default 0.05)
//   &bench=n         time n sim steps of the shot's sheet once (console: ms per step), for the film's budget

import { BRUSHES } from '@runzhi/engine/brush/brush';
import { BrushDeposit, loadRelief, type Relief, type Stroke } from '@runzhi/engine/brush/deposit';
import { SCENARIOS } from '@runzhi/engine/brush/scenarios';
import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import { InkSim, XUAN_INK, coarseInk, type InkSource } from '@runzhi/engine/media/ink';
import { Paper } from '@runzhi/engine/media/paper';
import { PaperLight } from '@runzhi/engine/media/paper-light';
import { CAP_REF, PIGMENT_PHYSICS, PigmentMedium, type PigmentSource } from '@runzhi/engine/media/pigment';
import { PIGMENT_INDEX } from '@runzhi/engine/pigments/palette';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import { lightDir, type V3 } from '@runzhi/engine/render/lens';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { EYE_DEFINES, packUnmix } from '@runzhi/engine/vision/gpu-pack';

const Q = new URLSearchParams(location.search);

/** sim cell (mm): a petal ~10 mm across in 200 cells (&cell= another, for the budget) */
const CELL = Number(Q.get('cell') ?? 0) || 0.05;
/** the paper lab's finest cell, which the ink constants are for */
const CELL0 = 24 / 1024;

/** A plum petal (Prunus mume: round to broadly obovate, 8–12 mm, narrowing to a short claw at the base), in its own
 *  coordinates: base at the origin, tip toward +y. The outline as a polygon around the centre of its round part: a
 *  circle whose lower half is drawn in and down to the claw. */
export const PETAL_L = 10;
const PETAL_C: [number, number] = [0, 0.56 * PETAL_L];
const PETAL_R = 0.47 * PETAL_L;
export function petalOutline(n = 160): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    const s = Math.sin(a), c = Math.cos(a);
    // toward the base (−y): narrower, and longer, to the claw at the origin
    const w = Math.max(0, -s) ** 4;
    return [PETAL_C[0] + PETAL_R * c * (1 - 0.25 * w), PETAL_C[1] + PETAL_R * s * (1 + 0.1 * w)];
  });
}

/** where the 消寒图 rhyme puts the colour, in petal coordinates (上下左右 of the picture: the petal's tip up) */
const WEATHER: Record<string, { zh: string; at: [number, number] }> = {
  yin: { zh: '阴 · 上', at: [0, 0.6] },
  qing: { zh: '晴 · 下', at: [0, -0.55] },
  feng: { zh: '风 · 左', at: [-0.6, 0] },
  yu: { zh: '雨 · 右', at: [0.6, 0] },
  xue: { zh: '雪 · 中', at: [0, 0] },
};
const at = (w: [number, number], o: [number, number]): [number, number] => [o[0] + PETAL_C[0] + w[0] * PETAL_R, o[1] + PETAL_C[1] + w[1] * PETAL_R];

/** signed distance (mm, negative inside) from a set of polygons, per cell of a W × H grid over [min, min + size) */
function sdf(polys: [number, number][][], W: number, H: number, min: [number, number], cell: number) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = min[0] + (x + 0.5) * cell, py = min[1] + (y + 0.5) * cell;
      let best = Infinity;
      for (const P of polys) {
        let d2 = Infinity, inside = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          const [ax, ay] = P[j], [bx, by] = P[i];
          if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
          const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
          const dx = px - ax - t * ex, dy = py - ay - t * ey;
          d2 = Math.min(d2, dx * dx + dy * dy);
        }
        best = Math.min(best, (inside ? -1 : 1) * Math.sqrt(d2));
      }
      out[y * W + x] = best;
    }
  }
  return out;
}

interface PetalShot {
  id: string;
  label: string;
  caption: string;
  dur: number;
  /** the sheet (mm) */
  sheet: { x0: number; y0: number; w: number; h: number };
  /** the petals' origins (base), and a name under each */
  petals: { at: [number, number]; name?: string }[];
  pigments: string[];
  sources: PigmentSource[];
  /** a brush that puts water on the sheet, carrying this pigment (PigmentMedium.setCarry) */
  brush?: { stroke: Stroke; carry: Record<string, number> };
  /** the sheet dries from `start` over `ramp` s */
  dry: { start: number; ramp: number };
  view: { cx: number; cy: number; field: number };
}

const BASE = (o: [number, number], t = 0.2): PigmentSource => ({ shape: 'wash', radius: 0.5, water: 0.3, pigments: { gefen: 3 }, t, dur: 0.3, pos: at([0, 0], o), reach: PETAL_L });
const DROP = (p: [number, number], t: number, conc = 2.4, water = 5, radius = 1.3): PigmentSource => ({ shape: 'drop', pos: p, radius, water, pigments: { yanzhi: conc }, t, dur: 0.12 });

/** the brush lab's 点 (B1 scenario: the handle upright, pressed and lifted) at p, `lift` mm less deep, at t0, from
 *  a brush at saturation `sat` with no ink in it (its water carries the pigment) */
function dab(p: [number, number], t0: number, lift: number, sat: number): Stroke {
  const sc = SCENARIOS.find((s) => s.id === 'dian')!;
  const spec = BRUSHES.baiyun;
  return {
    spec, T: sc.T, t0, load: { sat, inkC: 0, inkF: 0 },
    pose: (t) => {
      const q = sc.pose(t, spec);
      return { ...q, x: p[0], y: p[1], z: q.z + lift };
    },
  };
}

const ONE: [number, number] = [0, 0];
const FIVE = ['yin', 'qing', 'feng', 'yu', 'xue'];
const FIVE_AT = FIVE.map((_, i): [number, number] => [-26 + 13 * i, 0]);

const SHOTS: PetalShot[] = [
  {
    id: 'zhuangfen', label: '撞粉一瓣', caption: '白粉打底,未干时胭脂撞入(瓣根):胭脂推着水向外走,一路染进纤维,近处深、远处淡,停处成硬边', dur: 7,
    sheet: { x0: -7, y0: -1.5, w: 14, h: 13 }, petals: [{ at: ONE }], pigments: ['gefen', 'yanzhi'],
    sources: [BASE(ONE), DROP(at(WEATHER.qing.at, ONE), 1.4)],
    dry: { start: 3.2, ramp: 1.0 },
    view: { cx: 0, cy: 5, field: 22 },
  },
  {
    id: 'xiaohan', label: '消寒五瓣', caption: '上阴、下晴、左风、右雨、雪当中:胭脂按那一天的天气撞在瓣的上下左右中', dur: 7,
    sheet: { x0: -33, y0: -1.5, w: 66, h: 13 }, petals: FIVE.map((w, i) => ({ at: FIVE_AT[i], name: WEATHER[w].zh })), pigments: ['gefen', 'yanzhi'],
    sources: [...FIVE_AT.map((o) => BASE(o)), ...FIVE.map((w, i) => DROP(at(WEATHER[w].at, FIVE_AT[i]), 1.4))],
    dry: { start: 3.2, ramp: 1.0 },
    view: { cx: 0, cy: 5, field: 72 },
  },
  {
    id: 'dianban', label: '笔点胭脂', caption: '白粉打底,未干时白云笔蘸胭脂点入瓣根:颜料随笔里的水落到纸上(笔的水带颜料)', dur: 7,
    sheet: { x0: -7, y0: -1.5, w: 14, h: 13 }, petals: [{ at: ONE }], pigments: ['gefen', 'yanzhi'],
    sources: [BASE(ONE)],
    brush: { stroke: dab(at(WEATHER.qing.at, ONE), 1.4, 2.5, 0.85), carry: { yanzhi: 2.4 } },
    dry: { start: 3.2, ramp: 1.0 },
    view: { cx: 0, cy: 5, field: 22 },
  },
  {
    id: 'zhuang', label: '撞粉', caption: '先上胭脂,未干时撞入白粉:粉的水把含胭脂的水推开,粉沉在中间,胭脂被推成硬边的环', dur: 7,
    sheet: { x0: -7, y0: -1.5, w: 14, h: 13 }, petals: [{ at: ONE }], pigments: ['gefen', 'yanzhi'],
    sources: [
      { shape: 'wash', radius: 0.5, water: 0.4, pigments: { yanzhi: 1.4 }, t: 0.2, dur: 0.3, pos: at([0, 0], ONE), reach: PETAL_L },
      { shape: 'drop', pos: at([0, 0.05], ONE), radius: 2.0, water: 2.6, pigments: { gefen: 2.5 }, t: 1.4, dur: 0.12 },
    ],
    dry: { start: 3.2, ramp: 1.0 },
    view: { cx: 0, cy: 5, field: 22 },
  },
  {
    id: 'kuang', label: '石青', caption: '矿物颜料:石青水多,颗粒从积水里沉到纸面、积在纸纹凹处(颗粒化);未干时点入花青,染料走、颗粒不走', dur: 7,
    sheet: { x0: -7, y0: -1.5, w: 14, h: 13 }, petals: [{ at: ONE }], pigments: ['shiqing', 'huaqing'],
    sources: [
      { shape: 'wash', radius: 0.5, water: 1.2, pigments: { shiqing: 0.15 }, t: 0.2, dur: 0.3, pos: at([0, 0], ONE), reach: PETAL_L },
      { ...DROP(at([0.3, 0.4], ONE), 1.4), pigments: { huaqing: 1.6 } },
    ],
    dry: { start: 3.2, ramp: 1.0 },
    view: { cx: 0, cy: 5, field: 22 },
  },
];

export const PETAL_LAB_SHOTS = (() => {
  let t = 0;
  return SHOTS.map((s) => {
    const shot = { id: `petal-${s.id}`, label: s.label, caption: s.caption, from: t, to: t + s.dur };
    t = shot.to;
    return shot;
  });
})();

const WARM: V3 = [1.0, 0.94, 0.84];

interface Sheet {
  ink: InkSim;
  medium: PigmentMedium;
  edge: Float32Array;
  W: number;
}

export class PetalLabScene implements Scene {
  readonly id = 'petal-lab';
  private gpu!: Gpu;
  private paper!: Paper;
  private light!: PaperLight;
  private pipe!: GPURenderPipeline;
  private overlay!: GPURenderPipeline;
  private layer!: TextLayer;
  private u!: Uniforms;
  private cst!: GPUBuffer;
  private sampler!: GPUSampler;
  private samplerC!: GPUSampler;
  private view = Number(Q.get('view') ?? 0);
  private shot = -1;
  private sheets = new Map<number, Sheet>();
  private local = 0;
  private benched = new Set<number>();
  private relief!: Relief;

  async init(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    this.paper = new Paper(gpu, { widthMm: 48, heightMm: 27, texW: 2048, texH: 1152, seed: 11 });
    await this.paper.generate();
    this.light = new PaperLight(gpu, this.paper);
    this.relief = await loadRelief();
    const packed = packUnmix();
    this.cst = d.createBuffer({ size: packed.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'petal-cst' });
    d.queue.writeBuffer(this.cst, 0, packed.data);
    this.pipe = fullscreenPipeline(d, 'yongmei/pigment_sheet.wgsl', HDR_FORMAT, { ...packed.defines, ...EYE_DEFINES });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.overlay = fullscreenPipeline(d, 'yongmei/overlay2d.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.layer = new TextLayer(d, 1280, 720);
    this.u = new Uniforms(d, 80, 'petal-lab');
    this.sampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.samplerC = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  private shotAt(t: number) {
    for (let i = 0; i < PETAL_LAB_SHOTS.length; i++) if (t < PETAL_LAB_SHOTS[i].to || i === PETAL_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  private sheetOf(i: number): Sheet {
    let sh = this.sheets.get(i);
    if (sh) return sh;
    const s = SHOTS[i];
    const W = Math.round(s.sheet.w / CELL), H = Math.round(s.sheet.h / CELL);
    const outline = petalOutline();
    const polys = s.petals.map((p) => outline.map(([x, y]): [number, number] => [x + p.at[0], y + p.at[1]]));
    const edge = sdf(polys, W, H, [s.sheet.x0, s.sheet.y0], CELL);
    const ink = new InkSim(this.gpu, this.paper, {
      W, H, simMin: [s.sheet.x0, s.sheet.y0], simSize: [s.sheet.w, s.sheet.h],
      params: coarseInk({ ...XUAN_INK }, CELL / CELL0, 1.5), satellites: false,
    });
    ink.beadIters = 60;
    ink.setDrying(s.dry.start, s.dry.ramp);
    const medium = new PigmentMedium(this.gpu, s.pigments, s.sources, edge);
    // (a brush first: the medium, after it, gives the water it laid the brush's pigment)
    const brush: InkSource[] = s.brush ? [new BrushDeposit(this.gpu, [s.brush.stroke], this.relief)] : [];
    if (s.brush) medium.setCarry(s.brush.carry);
    ink.setSources([...brush, medium]);
    sh = { ink, medium, edge, W };
    this.sheets.set(i, sh);
    return sh;
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    const i = this.shotAt(f.t);
    this.shot = i;
    const sh = this.sheetOf(i);
    this.local = Math.max(0, f.t - PETAL_LAB_SHOTS[i].from);
    sh.ink.advanceTo(enc, this.local);
    sh.ink.pack(enc, this.local);
    sh.medium.pack(enc);
  }

  /** (&bench=n) time n steps of the shot's sheet, once per shot: one submission, so the queue's fixed latency
   *  (~60 ms here: films/busuanzi-yongmei/docs/vision/LOG.md V4) is spread over them. The sheet starts over after. */
  async settle(f: FrameInfo) {
    const n = Number(Q.get('bench') ?? 0);
    const i = this.shotAt(f.t);
    if (!(n > 0) || this.benched.has(i)) return;
    this.benched.add(i);
    const d = this.gpu.device, sh = this.sheetOf(i);
    const run = async (steps: number) => {
      const enc = d.createCommandEncoder();
      if (steps === 0) sh.ink.reset(enc);
      else sh.ink.step(enc, steps);
      d.queue.submit([enc.finish()]);
      await d.queue.onSubmittedWorkDone();
    };
    await run(0);
    await run(Math.round(1.5 / sh.ink.opts.params.dt));   // (past the wash and the drop: the sheet wet)
    const t0 = performance.now();
    await run(n);
    const ms = performance.now() - t0;
    console.warn(`petal bench ${SHOTS[i].id}: ${sh.W}×${sh.ink.H} cells, dt ${(sh.ink.opts.params.dt * 1e3).toFixed(3)} ms; ${n} steps in ${ms.toFixed(1)} ms = ${(ms / n).toFixed(4)} ms a step, ${(ms / n / sh.ink.opts.params.dt / 1e3).toFixed(3)} s a sim s`);
    await run(0);
    // (and back to f.t, as update left it)
    const enc = d.createCommandEncoder();
    sh.ink.advanceTo(enc, this.local);
    sh.ink.pack(enc, this.local);
    sh.medium.pack(enc);
    d.queue.submit([enc.finish()]);
    await d.queue.onSubmittedWorkDone();
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const s = SHOTS[this.shot];
    const sh = this.sheetOf(this.shot);
    const field = Number(Q.get('field') ?? 0) || s.view.field;
    const view = { cx: Number(Q.get('cx') ?? s.view.cx), cy: Number(Q.get('cy') ?? s.view.cy), field };
    const L = lightDir(35, 165);
    const hScale = 1.0, hCap = 0.03;
    this.light.update(enc, { L, soft: 0.35, hScale, hCap });
    const roi = this.paper.spec.roi;
    const idx = [0, 1, 2, 3].map((c) => (s.pigments[c] ? PIGMENT_INDEX[s.pigments[c]] : -1));
    const gran = [0, 1, 2, 3].map((c) => (s.pigments[c] ? PIGMENT_PHYSICS[s.pigments[c]].granulate : 0));
    this.u
      .set(0, f.width, f.height, field, 0.92)
      .set(4, view.cx, view.cy, s.sheet.x0, s.sheet.y0)
      .set(8, s.sheet.w, s.sheet.h, 1 / this.paper.spec.texW, 1 / this.paper.spec.texH)
      .set(12, roi.x, roi.y, roi.w, roi.h)
      .set(16, ...L, 2.0)
      .set(20, ...WARM, 0.22)
      .set(24, 0.4, 0.35, 0.25, 0.35)
      .set(28, hScale, hCap, 1.0, this.view)
      .set(32, ...idx)
      .set(36, ...gran)
      .set(40, 0.3, 0.9, 1, 0)
      .set(44, CAP_REF, 0.82, XUAN_INK.waterMm, sh.W)
      .upload();
    const d = this.gpu.device;
    const bg = d.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: { buffer: this.cst } },
        { binding: 2, resource: this.paper.a.createView() },
        { binding: 3, resource: this.paper.b.createView() },
        { binding: 4, resource: this.sampler },
        { binding: 5, resource: this.light.E.createView() },
        { binding: 6, resource: this.light.E1.createView() },
        { binding: 7, resource: this.light.E2.createView() },
        { binding: 8, resource: sh.ink.out.createView() },
        { binding: 9, resource: sh.ink.water.createView() },
        { binding: 10, resource: sh.medium.face.createView() },
        { binding: 11, resource: sh.medium.mat.createView() },
        { binding: 12, resource: sh.medium.matZ.createView() },
        { binding: 13, resource: this.samplerC },
        { binding: 14, resource: { buffer: sh.medium.edgeBuffer } },
      ],
    });
    let pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${f.t.toFixed(5)}|${f.width}|${this.shot}`, (g, w, h) => this.drawOverlay(g as OffscreenCanvasRenderingContext2D, w, h, s, view));
    pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.overlay);
    pass.setBindGroup(0, d.createBindGroup({
      layout: this.overlay.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.layer.texture.createView() }, { binding: 1, resource: this.samplerC }],
    }));
    pass.draw(3);
    pass.end();
  }

  private drawOverlay(g: OffscreenCanvasRenderingContext2D, W: number, H: number, s: PetalShot, view: PetalShot['view']) {
    const k = W / view.field, u = W / 1280;
    const X = (x: number) => W / 2 + (x - view.cx) * k, Y = (y: number) => H / 2 - (y - view.cy) * k;
    g.fillStyle = 'rgba(40,34,30,0.85)';
    g.font = `${22 * u}px "Songti SC", "STSong", serif`;
    g.textBaseline = 'top';
    g.fillText(`颜料 · ${s.label}`, 16 * u, 14 * u);
    g.font = `${14 * u}px "Songti SC", "STSong", serif`;
    g.fillStyle = 'rgba(70,62,54,0.85)';
    g.fillText(s.caption, 16 * u, 44 * u);
    g.font = `${12 * u}px Menlo, monospace`;
    g.textAlign = 'right';
    const sh = this.sheets.get(this.shot);
    g.fillText(`t=${this.local.toFixed(3)}s  墨步 ${sh?.ink.steps ?? 0}  格 ${CELL} mm`, W - 16 * u, 18 * u);
    g.textAlign = 'center';
    g.font = `${14 * u}px "Songti SC", "STSong", serif`;
    for (const p of s.petals) if (p.name) g.fillText(p.name, X(p.at[0]), Y(p.at[1] - 0.6));
    g.textAlign = 'left';
  }
}
