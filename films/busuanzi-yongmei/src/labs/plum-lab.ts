// Plum lab (?lab=plum; 画笔 B5, films/busuanzi-yongmei/docs/brush/plum.md §9): the brush paints plum the way 《芥子园画传·梅谱》
// teaches it. Shots (packages/engine/src/paint/plum/lab-plan.ts): the inks (墨色), how far ink bleeds past the hair (洇),
// the manual's seven twig primers of p.5 traced from Y02's measurements (描), twigs grown by the same grammar
// (生), the ring-drawn flower (圈花), the boneless flower (点花), a twig with flowers (生枝).
//
// Each shot is a plan: strokes as intents, compiled ahead of time (tools/plum/compile.ts →
// packages/engine/assets/brush/strokes-plum.json), painted through the brush source (brush/deposit.ts) onto the xuan paper's
// ink sim, photographed from above as ?lab=brushink does (scenes/paper_lab.wgsl; the same camera, light and
// uniforms). Each shot has its own sheet; a hand's strokes go one after another on its brush, the hands
// together. Deterministic: the ink sim steps at a fixed dt from the shot's start and starts over on a
// backward seek.
//   &clean           no captions (for side-by-sides)
//   &field=mm        the frame's width; &cx= &cy= its centre (mm)
//   &dbg             keep what the brush did per cell (film.lab.depositCrop, through render.mjs eval)

import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import { BRUSHES } from '@runzhi/engine/brush/brush';
import { Bleed, type BleedTable } from '@runzhi/engine/brush/bleed';
import { BrushCalib } from '@runzhi/engine/brush/calib';
import { BrushDeposit, loadRelief, type Relief, type Stroke } from '@runzhi/engine/brush/deposit';
import type { CompiledStroke } from '@runzhi/engine/brush/stroke';
import { InkSim, XUAN_INK, coarseInk } from '@runzhi/engine/media/ink';
import { Paper } from '@runzhi/engine/media/paper';
import { PaperLight } from '@runzhi/engine/media/paper-light';
import { loadOf } from '@runzhi/engine/paint/ink';
import { compilePlan, type Kept, type Tables } from '@runzhi/engine/paint/plum/compile';
import { PLUM_SHOT_LIST, labShots, type LabData, type ShotPlan } from '@runzhi/engine/paint/plum/lab-plan';
import { wetOf, type PlanStroke } from '@runzhi/engine/paint/plum/plan';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import { lightDir, thinLensCamera, type V3 } from '@runzhi/engine/render/lens';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { PAPER_LAB_U_FLOATS, paperLabOff } from './paper-lab-off';

const Q = new URLSearchParams(location.search);
const CELL = 0.1;
/** the paper lab's finest cell, which the ink constants are for */
const CELL0 = 24 / 1024;
/** when the first strokes start (s into the shot) */
const START = 0.3;

export const PLUM_LAB_SHOTS = (() => {
  let t = 0;
  return PLUM_SHOT_LIST.map((s) => {
    const shot = { id: `plum-${s.id}`, label: s.label, caption: s.label, from: t, to: t + s.dur };
    t = shot.to;
    return shot;
  });
})();

/** a planned stroke as painted: compiled, and when it starts */
interface Painted {
  plan: PlanStroke;
  c: CompiledStroke;
  kept: Kept;
  t0: number;
}

/** a shot ready to paint: its plan, strokes in time, and its own sheet */
interface Ready {
  plan: ShotPlan;
  painted: Painted[];
  ink: InkSim;
  dep: BrushDeposit;
  /** when the last stroke ends (s into the shot) */
  end: number;
}

const WARM: V3 = [1.0, 0.94, 0.84];
const SPRAY_MAX = 48;

export class PlumLabScene implements Scene {
  readonly id = 'plum-lab';
  private gpu!: Gpu;
  private paper!: Paper;
  private light!: PaperLight;
  private relief!: Relief;
  private pipe!: GPURenderPipeline;
  private overlay!: GPURenderPipeline;
  private layer!: TextLayer;
  private u!: Uniforms;
  private sampler!: GPUSampler;
  private samplerC!: GPUSampler;
  private blank!: GPUTexture;
  private plans: ShotPlan[] = [];
  private tables: Tables = { calib: {}, bleed: {} };
  private kept: Record<string, Kept> = {};
  private shot = -1;
  private ready: Ready | null = null;
  private local = 0;

  async init(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    this.relief = await loadRelief();
    const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [y02, kept, ...tabs] = await Promise.all([
      json('/assets/brush/plum-y02-p5.json'),
      json('/assets/brush/strokes-plum.json'),
      ...['baiyun', 'yejin', 'yanghao', 'yejin-xi'].flatMap((b) => [json(`/assets/brush/calib-${b}.json`), json(`/assets/brush/bleed-${b}.json`)]),
    ]);
    ['baiyun', 'yejin', 'yanghao', 'yejin-xi'].forEach((b, i) => {
      if (tabs[2 * i]) this.tables.calib[b] = new BrushCalib(tabs[2 * i]);
      if (tabs[2 * i + 1]) this.tables.bleed[b] = new Bleed(tabs[2 * i + 1] as BleedTable);
    });
    this.kept = kept ?? {};
    const data: LabData = { y02: y02 ?? undefined };
    if (!y02) console.warn('plum lab: no assets/brush/plum-y02-p5.json (tools/plum/y02.ts); 描 is empty');
    this.plans = labShots(data);
    // a 48 × 27 mm tile of 单宣 at 23 µm texels, repeating over the sheet (the sim reads it at its 0.1 mm cells)
    this.paper = new Paper(gpu, { widthMm: 48, heightMm: 27, texW: 2048, texH: 1152, seed: 11 });
    await this.paper.generate();
    this.light = new PaperLight(gpu, this.paper);
    this.pipe = fullscreenPipeline(d, 'scenes/paper_lab.wgsl', HDR_FORMAT);
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.overlay = fullscreenPipeline(d, 'yongmei/overlay2d.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.layer = new TextLayer(d, 1280, 720);
    this.u = new Uniforms(d, PAPER_LAB_U_FLOATS + 4 * SPRAY_MAX, 'plum-lab');
    this.blank = d.createTexture({ size: [4, 4], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'no-ink' });
    this.sampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.samplerC = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  private shotAt(t: number) {
    for (let i = 0; i < PLUM_LAB_SHOTS.length; i++) if (t < PLUM_LAB_SHOTS[i].to || i === PLUM_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  /** compile a shot's strokes (from what was kept where it matches) and lay them out in time: each hand's
   *  strokes one after another, with their pauses; the hands at once */
  private paint(plan: ShotPlan): { painted: Painted[]; end: number } {
    const clock = new Map<string, number>();
    let end = START, stale = 0;
    const painted = plan.strokes.map((p) => {
      const { c, kept, fresh } = compilePlan(p, this.tables, this.kept[p.id], 2);
      if (fresh) stale++;
      const hand = p.hand ?? p.brush, t0 = Math.max(p.after ?? 0, (clock.get(hand) ?? START - (p.gap ?? 0.15)) + (p.gap ?? 0.15));
      clock.set(hand, t0 + c.T);
      end = Math.max(end, t0 + c.T);
      return { plan: p, c, kept, t0 };
    });
    if (stale) console.warn(`plum lab: ${plan.id}: ${stale} strokes not in assets/brush/strokes-plum.json as they are now; compiled here (tools/plum/compile.ts --write)`);
    return { painted, end };
  }

  private enter(i: number) {
    const plan = this.plans[i], { painted, end } = this.paint(plan);
    const dur = PLUM_LAB_SHOTS[i].to - PLUM_LAB_SHOTS[i].from;
    if (end > dur - 0.5) console.warn(`plum lab: ${plan.id} paints until ${end.toFixed(2)} s of its ${dur} s`);
    const strokes: Stroke[] = painted.map(({ plan: p, c, t0 }) => ({
      spec: BRUSHES[p.brush], T: c.T, t0, pose: c.pose, brush: p.hand ?? p.brush, wet: wetOf(p),
      ...(p.dip === false ? {} : { load: loadOf(p.tone, wetOf(p)) }),
    }));
    const s = plan.sheet, cell = plan.cell ?? CELL;
    const ink = new InkSim(this.gpu, this.paper, {
      W: Math.round(s.w / cell), H: Math.round(s.h / cell), simMin: [s.x0, s.y0], simSize: [s.w, s.h],
      params: coarseInk({ ...XUAN_INK }, cell / CELL0, 1.5), satellites: false,
    });
    ink.beadIters = 60;
    const dep = new BrushDeposit(this.gpu, strokes, this.relief, undefined, Q.has('dbg'));
    ink.setSources([dep]);
    // (the last shot's sheet is let go: its buffers are freed with it)
    if (this.ready) PlumLabScene.free(this.ready.ink);
    this.ready = { plan, painted, ink, dep, end };
  }

  /** destroy a sim's GPU buffers and textures (the sims are large: 2 M cells ≈ 0.5 GB) */
  private static free(o: object) {
    for (const v of Object.values(o)) {
      const list = Array.isArray(v) ? v : [v];
      for (const x of list) if (x instanceof GPUBuffer || x instanceof GPUTexture) x.destroy();
    }
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    const i = this.shotAt(f.t);
    if (i !== this.shot) {
      this.shot = i;
      this.enter(i);
    }
    const r = this.ready!;
    this.local = Math.max(0, f.t - PLUM_LAB_SHOTS[i].from);
    r.ink.advanceTo(enc, this.local);
    r.ink.pack(enc, this.local);
  }

  async settle(f: FrameInfo) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, f);
    this.gpu.device.queue.submit([enc.finish()]);
    await this.ready!.dep.read();
  }

  /** Debug hook (render.mjs eval): the ink sim's sums at film time t. */
  async inkStats(t: number) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, { t } as FrameInfo);
    this.gpu.device.queue.submit([enc.finish()]);
    return this.ready!.ink.stats();
  }

  /** Debug hook (render.mjs eval): the shot at film time t — its sheet, frame, and each stroke: id, brush,
   *  when, its path (mm), how its compile came out */
  shotInfo(t: number) {
    const i = this.shotAt(t);
    if (i !== this.shot) {
      this.shot = i;
      this.enter(i);
    }
    const r = this.ready!;
    return {
      id: r.plan.id, from: PLUM_LAB_SHOTS[i].from, sheet: r.plan.sheet, view: r.plan.view, end: r.end,
      strokes: r.painted.map((p) => ({ id: p.plan.id, part: p.plan.part, brush: p.plan.brush, tone: p.plan.tone, t0: p.t0, T: p.c.T, path: p.plan.intent.path, report: p.kept.report })),
    };
  }

  /** Debug hook (render.mjs eval, with &dbg): at film time t, the cells over [x, x + w] × [y, y + h] mm —
   *  what the brush did and the sheet (BrushDeposit.debugCrop), as base64 float32 (h rows of w cells × 4) */
  async depositCrop(t: number, x: number, y: number, w: number, h: number) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, { t } as FrameInfo);
    this.gpu.device.queue.submit([enc.finish()]);
    const r = this.ready!, S = r.plan.sheet, cell = r.plan.cell ?? CELL;
    const c = (v: number) => Math.round(v / cell);
    const x0 = Math.max(0, c(x - S.x0)), y0 = Math.max(0, c(y - S.y0));
    const cw = Math.min(r.ink.W - x0, c(w)), ch = Math.min(r.ink.H - y0, c(h));
    const { brush, sheet } = await r.dep.debugCrop(x0, y0, cw, ch);
    const b64 = (a: Float32Array) => {
      const u = new Uint8Array(a.buffer);
      let s = '';
      for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000));
      return btoa(s);
    };
    return { x0: S.x0 + x0 * cell, y0: S.y0 + y0 * cell, cell, w: cw, h: ch, brush: b64(brush), sheet: b64(sheet) };
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const r = this.ready!, s = r.plan;
    // (square pixels at any aspect: the sensor as tall as the frame)
    const field = Number(Q.get('field') ?? 0) || s.view.field;
    const view = { cx: Number(Q.get('cx') ?? s.view.cx), cy: Number(Q.get('cy') ?? s.view.cy), field };
    const cam = thinLensCamera({ target: [view.cx, view.cy, 0], tiltDeg: 0, azimuthDeg: 0, fieldMm: field }, { focalMm: 100, fNumber: 11, sensorH: (36 * f.height) / f.width });
    const L = lightDir(35, 165);
    const hScale = 1.0, hCap = 0.03;
    this.light.update(enc, { L, soft: 0.35, hScale, hCap });
    const roi = this.paper.spec.roi, S = s.sheet;
    const inkK: V3 = [7.5, 7.2, 6.6], ior = 1.333, envBox = 0.25;
    // (as ?lab=brushink sets them: scenes/paper_lab.wgsl's uniforms)
    this.u
      .set(0, f.width, f.height, f.jitter[0], f.jitter[1])
      .set(4, ...cam.pos, cam.focusDist)
      .set(8, ...cam.right, cam.sensorW)
      .set(12, ...cam.up, cam.sensorH)
      .set(16, ...cam.fwd, cam.imgDist)
      .set(20, f.lens[0], f.lens[1], cam.aperture, 1.3)
      .set(24, ...L, 2.0)
      .set(28, ...WARM, 0.22)
      .set(32, 0, 0, 0, 0.82)
      .set(36, roi.x, roi.y, roi.w, roi.h)
      .set(40, 1 / this.paper.spec.texW, 1 / this.paper.spec.texH, hScale, hCap)
      .set(44, 0.012, 0.018, 0.034, 0.23)
      .set(48, 1.0, 0, 0.22, f.t)
      .set(52, 0.4, 0.35, 0.25, 0.35)
      .set(56, S.x0, S.y0, S.w, S.h)
      .set(60, ...inkK, 1)
      .set(64, 2.2, 1, XUAN_INK.waterMm, 0.3)
      .set(68, envBox, 30 * (0.14 / envBox) ** 2, 0.04, ior)
      .set(72, 0, 0, 0, 0)
      .set(76, 1, 1, 0, 0)
      .set(80, 0, 0, 1, 1)
      .set(84, 0, 0, 1, 1)
      .set(88, 1, 0, 0, 0)
      .set(92, 0, 0, 1, 1)
      .set(96, 0, 0, 0, 0)
      .upload();
    const blank = this.blank.createView();
    const bg = this.gpu.device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: this.paper.a.createView() },
        { binding: 2, resource: this.paper.b.createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: this.light.E.createView() },
        { binding: 5, resource: this.light.E1.createView() },
        { binding: 6, resource: this.light.E2.createView() },
        { binding: 7, resource: r.ink.out.createView() },
        { binding: 8, resource: r.ink.water.createView() },
        { binding: 9, resource: this.samplerC },
        ...[10, 11, 12, 13, 14, 15, 16, 17].map((binding) => ({ binding, resource: blank })),
        ...paperLabOff(this.gpu.device),
      ],
    });
    let pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    if (Q.has('clean')) return;
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${s.id}|${f.t.toFixed(5)}|${f.width}`, (g, w, h) => this.drawOverlay(g as OffscreenCanvasRenderingContext2D, w, h, s, view));
    pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.overlay);
    pass.setBindGroup(0, this.gpu.device.createBindGroup({
      layout: this.overlay.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.layer.texture.createView() }, { binding: 1, resource: this.samplerC }],
    }));
    pass.draw(3);
    pass.end();
  }

  private drawOverlay(g: OffscreenCanvasRenderingContext2D, W: number, H: number, s: ShotPlan, view: ShotPlan['view']) {
    const k = W / view.field, u = W / 1280;
    const X = (x: number) => W / 2 + (x - view.cx) * k, Y = (y: number) => H / 2 - (y - view.cy) * k;
    g.fillStyle = 'rgba(40,34,30,0.85)';
    g.font = `${22 * u}px "Songti SC", "STSong", serif`;
    g.textBaseline = 'top';
    g.fillText(`画梅 · ${s.label}`, 16 * u, 14 * u);
    g.font = `${14 * u}px "Songti SC", "STSong", serif`;
    g.fillStyle = 'rgba(70,62,54,0.85)';
    g.fillText(s.caption, 16 * u, 44 * u);
    g.font = `${12 * u}px Menlo, monospace`;
    g.textAlign = 'right';
    g.fillText(`t=${this.local.toFixed(3)}s  墨步 ${this.ready!.ink.steps}  格 ${this.ready!.plan.cell ?? CELL} mm`, W - 16 * u, 18 * u);
    g.textAlign = 'left';
    g.font = `${13 * u}px "Songti SC", "STSong", serif`;
    for (const n of s.names ?? []) g.fillText(n.text, X(n.at[0]), Y(n.at[1]));
  }
}
