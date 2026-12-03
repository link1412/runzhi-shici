// Style frames (?lab=frame; 定妆, films/busuanzi-yongmei/docs/paint/frames.md): whole paintings made with the film's own brush, ink
// and paper — a sheet painted in levels (packages/engine/src/paint/frame/plan.ts), each its own ink sim over part of the sheet at
// its own cell (far washes coarse, the near tree fine), their ink adding as dry layers do; brush strokes through
// the brush source (brush/deposit.ts), washes through the wash source (media/wash.ts) — all made live by
// paint/frame/live.ts. Photographed from above as a painting hangs (yongmei/painting.wgsl: each level kept in
// depth; the optics of paper_lab.wgsl).
//
// Deterministic: each level's sim steps at a fixed dt from its start on the painting's clock and starts over on
// a backward seek. Before a still, the sims are brought to its time in chunks (settle), so a long painting does
// not go to the GPU as one submission.
//   &clean           no captions
//   &field=mm        the frame's width; &cx= &cy= its centre (mm)

import type { Gpu } from '@runzhi/engine/core/gpu';
import { FRAMES } from '../paintings/frames';
import { LiveLevel, MAX_LEVELS, PaintingPass, PaintKit, settleLevels } from '@runzhi/engine/paint/frame/live';
import type { FramePlan } from '@runzhi/engine/paint/frame/plan';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';

const Q = new URLSearchParams(location.search);

export const FRAME_LAB_SHOTS = (() => {
  let t = 0;
  return FRAMES.map((mk) => {
    const p = mk();
    const shot = { id: `frame-${p.id}`, label: p.label, caption: p.label, from: t, to: t + p.dur };
    t = shot.to;
    return shot;
  });
})();

interface Ready {
  plan: FramePlan;
  levels: LiveLevel[];
}

export class FrameLabScene implements Scene {
  readonly id = 'frame-lab';
  private gpu!: Gpu;
  private kit!: PaintKit;
  private painting!: PaintingPass;
  private layer!: TextLayer;
  private shot = -1;
  private ready: Ready | null = null;
  private local = 0;

  async init(gpu: Gpu) {
    this.gpu = gpu;
    this.kit = await PaintKit.load(gpu);
    this.painting = new PaintingPass(this.kit);
    this.layer = new TextLayer(gpu.device, 1280, 720);
  }

  private shotAt(t: number) {
    for (let i = 0; i < FRAME_LAB_SHOTS.length; i++) if (t < FRAME_LAB_SHOTS[i].to || i === FRAME_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  private enter(i: number) {
    if (this.ready) for (const l of this.ready.levels) l.free();
    this.ready = null;
    const plan = FRAMES[i]();
    if (plan.levels.length > MAX_LEVELS) throw new Error(`frame lab: ${plan.id} has ${plan.levels.length} levels (painting.wgsl draws ${MAX_LEVELS})`);
    this.ready = { plan, levels: plan.levels.map((l) => new LiveLevel(this.kit, l)) };
  }

  private toShot(t: number) {
    const i = this.shotAt(t);
    if (i !== this.shot) {
      this.shot = i;
      this.enter(i);
    }
    this.local = Math.max(0, t - FRAME_LAB_SHOTS[i].from);
    return this.ready!;
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    const r = this.toShot(f.t);
    for (const l of r.levels) l.update(enc, this.local);
  }

  async settle(f: FrameInfo) {
    const r = this.toShot(f.t);
    await settleLevels(this.gpu, r.levels.map((l): [LiveLevel, number] => [l, this.local]));
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const r = this.ready!, s = r.plan;
    const field = Number(Q.get('field') ?? 0) || s.sheet.w;
    const view = { cx: Number(Q.get('cx') ?? s.sheet.w / 2), cy: Number(Q.get('cy') ?? s.sheet.h / 2), field };
    // each level where it is on the sheet; &fenS= to try another scattering for 蛤粉
    const placed = r.levels.map((l) => ({ level: l, rect: { x0: l.plan.box.x0, y0: l.plan.box.y0, w: l.size[0], h: l.size[1] } }));
    this.painting.draw(enc, target, f, view, placed, { fenS: Number(Q.get('fenS') ?? 0) || undefined });
    if (Q.has('clean')) return;
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${s.id}|${f.t.toFixed(5)}|${f.width}`, (g, w) => this.drawOverlay(g as OffscreenCanvasRenderingContext2D, w, s));
    this.painting.drawLayer(enc, target, this.layer);
  }

  private drawOverlay(g: OffscreenCanvasRenderingContext2D, W: number, s: FramePlan) {
    const u = W / 1280;
    g.fillStyle = 'rgba(40,34,30,0.85)';
    g.font = `${20 * u}px "Songti SC", "STSong", serif`;
    g.textBaseline = 'top';
    g.fillText(`定妆 · ${s.label}`, 16 * u, 12 * u);
    g.font = `${13 * u}px "Songti SC", "STSong", serif`;
    g.fillStyle = 'rgba(70,62,54,0.85)';
    g.fillText(s.caption, 16 * u, 40 * u);
    g.font = `${11 * u}px Menlo, monospace`;
    g.textAlign = 'right';
    const steps = this.ready!.levels.map((l) => `${l.plan.id} ${l.ink.steps}步/${l.plan.cell}mm`).join('  ');
    g.fillText(`t=${this.local.toFixed(2)}s  ${steps}`, W - 16 * u, 16 * u);
    g.textAlign = 'left';
  }
}
