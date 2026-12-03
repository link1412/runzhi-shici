// Brush lab, with ink (?lab=brushink; films/busuanzi-yongmei/docs/brush/DESIGN.md §11, B2–B4): the brush solver's strokes (B1)
// put down on the xuan paper's ink sim through the brush source (packages/engine/src/brush/deposit.ts), photographed from
// above with the paper lab's camera and light (scenes/paper_lab.wgsl). Shots: a 中锋 line from a full brush
// of 浓墨, a 侧锋 stroke in 淡墨, and nine short lines — three speeds by three loads (九宫格), where slow
// should bleed, fast should go dry, and 飞白 should come of itself; then a brush loaded by 三墨法 (浓 in the
// tip, 淡 in the belly: one stroke with both in it), and one dip for six lines, each drier than the last;
// then strokes the stroke compiler made from intents (packages/engine/src/brush/stroke.ts, ./brush-intents.ts): widths asked
// for, drawn over as guides (宽度), and the ways a stroke comes in and goes out (起收).
//
// Deterministic: the ink sim steps at a fixed dt from the shot's start and starts over on a backward seek
// (the strokes' solver records are kept). The sheet is seen from above as it is: x right, y up.
//   &brush=yanghao   another brush
//   &view=11|12|13   the ink fields (coarse ink, fine ink, wetness) instead of the photograph
//   &field=mm        the frame's width; &cx= &cy= its centre (mm)
//   &dbg             keep what the brush did per cell (film.lab.depositCrop, through render.mjs eval)
//   &depth=0         the ink spread evenly through the sheet's thickness, as before the ink had a depth
//                    (films/busuanzi-yongmei/docs/vision/LOG.md 墨的深度); &view=14 shows the depth (white: on the face)

import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import { BRUSHES, type BrushSpec, type HandlePose } from '@runzhi/engine/brush/brush';
import { loadCalib, type BrushCalib } from '@runzhi/engine/brush/calib';
import { BrushDeposit, loadRelief, sanmo, type Relief, type Stroke } from '@runzhi/engine/brush/deposit';
import { SCENARIOS } from '@runzhi/engine/brush/scenarios';
import { compileStroke, intentKey, type CompiledStroke } from '@runzhi/engine/brush/stroke';
import { B4_ENDS, B4_WET, B4_WIDTH, type LabIntent } from './brush-intents';
import { InkSim, XUAN_INK, coarseInk } from '@runzhi/engine/media/ink';
import { Paper } from '@runzhi/engine/media/paper';
import { PaperLight } from '@runzhi/engine/media/paper-light';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import { lightDir, thinLensCamera, type V3 } from '@runzhi/engine/render/lens';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { PAPER_LAB_U_FLOATS, paperLabOff } from './paper-lab-off';

const Q = new URLSearchParams(location.search);
const SPEC: BrushSpec = BRUSHES[Q.get('brush') ?? 'baiyun'] ?? BRUSHES.baiyun;

/** the sheet the sim covers (mm), at 0.1 mm a cell (飞白's streaks are 0.2–3 mm across, Y01) */
const SHEET = { x0: -12, y0: -32, w: 174, h: 64 };
const CELL = 0.1;
/** the paper lab's finest cell, which the ink constants are for */
const CELL0 = 24 / 1024;

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** ink per unit water (coarse soot, fine): 浓 and 淡 */
const NONG = { inkC: 1.0, inkF: 0.15 };
const DAN = { inkC: 0.08, inkF: 0.03 };

/** what the brush is and was dipped in */
type Dipped = Pick<Stroke, 'load' | 'dip' | 'brush'>;

/** one of the B1 scenarios, its hand moved by (dx, dy) */
function scenario(id: string, dx: number, dy: number, how: Dipped, t0 = 0.3): Stroke {
  const sc = SCENARIOS.find((s) => s.id === id)!;
  return {
    spec: SPEC, T: sc.T, t0, ...how,
    pose: (t) => {
      const p = sc.pose(t, SPEC);
      return { ...p, x: p.x + dx, y: p.y + dy };
    },
  };
}

/** a 中锋 line along +x from (x, y): pressed `press` mm, `len` mm in `dur` s, lifting through its last quarter */
function line(x: number, y: number, len: number, dur: number, press: number, how: Dipped, t0 = 0.3): Stroke {
  const alt = 0.35, z0 = SPEC.length * Math.cos(alt) + 0.5;
  const down = 0.2, m0 = 0.15, m1 = m0 + dur, l0 = m0 + 0.75 * dur, l1 = Math.max(m1, l0 + Math.max(0.12, 0.3 * dur));
  return {
    spec: SPEC, T: l1, t0, ...how,
    pose: (t): HandlePose => {
      const p = t < down ? press * ease(t / down) : t < l0 ? press : press * (1 - ease((t - l0) / (l1 - l0)));
      return { x: x + len * ease((t - m0) / dur), y, z: z0 - p, alt, azim: 0, twist: 0 };
    },
  };
}

/** the stroke compiler's calibration for the brush, and the lab's strokes compiled ahead of time
 *  (tools/brush/compile.ts --write); loaded by init (none for a brush without a calibration) */
let B4: { calib: BrushCalib; kept: Record<string, { key: string; press: number[]; shift: number[]; report: { err: number; worst: number } }> } | null = null;
/** each intent compiled, and how close its width came (made once) */
const compiled = new Map<string, { c: CompiledStroke; err: number; worst: number }>();

function compiledStroke(li: LabIntent) {
  let e = compiled.get(li.id);
  if (!e && B4) {
    const k = B4.kept[li.id];
    if (k && k.key === intentKey(li.intent, SPEC, B4.calib, B4_WET)) {
      const c = compileStroke(li.intent, SPEC, B4.calib, { wet: B4_WET, press: k.press, shift: k.shift, iterations: 0, check: false });
      e = { c, err: k.report.err, worst: k.report.worst };
    } else {
      // (seconds of the tuft solver per stroke, on the page)
      console.warn(`brush-ink lab: ${li.id} is not in assets/brush/strokes-lab.json as it is now; compiling it here (tools/brush/compile.ts --write)`);
      const c = compileStroke(li.intent, SPEC, B4.calib, { wet: B4_WET, iterations: 2 });
      e = { c, err: c.report!.err, worst: c.report!.worst };
    }
    compiled.set(li.id, e);
  }
  return e;
}

/** the compiled strokes, each with its own brush set to the wetness they were compiled for */
function intents(list: LabIntent[], t0 = 0.3): Stroke[] {
  return list.flatMap((li) => {
    const e = compiledStroke(li);
    return e ? [{ spec: SPEC, T: e.c.T, t0, pose: e.c.pose, load: { sat: B4_WET, ...NONG } }] : [];
  });
}

interface InkShot {
  id: string;
  label: string;
  caption: string;
  dur: number;
  strokes: () => Stroke[];
  /** what each stroke is called on the sheet */
  names?: string[];
  /** the intents the strokes were compiled from: named, with how close they came, and the widths asked for
   *  drawn as guides */
  intents?: LabIntent[];
  /** the frame: its centre on the sheet and its width, mm */
  view: { cx: number; cy: number; field: number };
}

const LOADS = [0.85, 0.45, 0.15];
/** 墨色: 浓墨 (and 焦, thicker) diluted step by step — coarse ink per unit water, fine in proportion */
const RAMP = [2, 1, 0.5, 0.25, 0.13, 0.06, 0.03];
const SPEEDS = [2, 0.5, 0.15];
const SHOTS: InkShot[] = [
  {
    id: 'zhongfeng', label: '中锋 · 浓墨', caption: '满笔浓墨中锋一画:圆头、匀身、出锋;停笔后墨还在洇', dur: 4.5,
    strokes: () => [scenario('zhongfeng', 10, 0, { load: { sat: 0.75, ...NONG } })],
    view: { cx: 40, cy: 0, field: 100 },
  },
  {
    id: 'cefeng', label: '侧锋 · 淡墨', caption: '笔杆放倒,笔肚横扫:宽而毛', dur: 4,
    strokes: () => [scenario('cefeng', 10, -8, { load: { sat: 0.4, ...DAN } })],
    view: { cx: 40, cy: 8, field: 100 },
  },
  {
    id: 'grid', label: '九宫格', caption: '横:慢 · 中 · 快(40 mm 走 2 / 0.5 / 0.15 秒);竖:满 · 半 · 枯', dur: 5,
    strokes: () => LOADS.flatMap((sat, r) => SPEEDS.map((dur, c) => line(55 * c, 18 - 18 * r, 40, dur, 8, { load: { sat, ...NONG } }))),
    names: LOADS.flatMap((_, r) => SPEEDS.map((_, c) => `${'满半枯'[r]} · ${'慢中快'[c]}`)),
    view: { cx: 75, cy: 0, field: 178 },
  },
  {
    id: 'sanmo', label: '三墨', caption: '三墨法:清水润笔,笔肚蘸淡,笔尖点浓 —— 侧锋一笔一边浓一边淡;中锋一笔中浓边淡', dur: 4.5,
    strokes: () => [scenario('cefeng', 10, -12, { dip: sanmo(DAN, NONG) }), line(10, -21, 40, 1, 11, { dip: sanmo(DAN, NONG) })],
    names: ['侧锋', '中锋'],
    view: { cx: 40, cy: -2, field: 100 },
  },
  {
    id: 'yizhan', label: '一蘸多笔', caption: '蘸一次浓墨,刮去余墨,侧锋连扫六笔:一笔比一笔干', dur: 9.5,
    strokes: () =>
      Array.from({ length: 6 }, (_, k) =>
        scenario('cefeng', 70 * Math.floor(k / 3), -2.8 - 19 * (k % 3), { brush: 'one', dip: k ? undefined : [{ op: 'dip', depth: 1, ...NONG }, { op: 'wipe', keep: 0.5 }] }, 0.3 + 1.5 * k),
      ),
    names: ['一', '二', '三', '四', '五', '六'],
    view: { cx: 61, cy: 0, field: 136 },
  },
  {
    id: 'kuandu', label: '宽度', caption: '笔法编译:给宽度画出宽度 —— 中锋 2 / 4 / 7、半侧 6、S 形 2→7→2、侧锋 12(虚线是要的宽度;差:笔毛扫过的宽度)', dur: 4.5,
    strokes: () => intents(B4_WIDTH), intents: B4_WIDTH,
    view: { cx: 75, cy: 0, field: 178 },
  },
  {
    id: 'qishou', label: '起收', caption: '笔法编译:藏锋回锋 · 顺入出锋成鼠尾 · 顺入顿收 · 露锋提收', dur: 4.5,
    strokes: () => intents(B4_ENDS), intents: B4_ENDS,
    view: { cx: 75, cy: 0, field: 178 },
  },
  {
    id: 'mose', label: '墨色', caption: '墨色:浓墨逐次加水(每行粗墨 2 · 1 · 0.5 · 0.25 · 0.13 · 0.06 · 0.03);左湿笔慢写,右枯笔快写', dur: 5,
    strokes: () => RAMP.flatMap((x, r) => [
      line(0, 24 - 8 * r, 50, 1, 8, { load: { sat: 0.75, inkC: x, inkF: 0.15 * x } }),
      line(80, 24 - 8 * r, 50, 0.3, 8, { load: { sat: 0.2, inkC: x, inkF: 0.15 * x } }),
    ]),
    names: RAMP.flatMap((x) => [`${x}`, '']),
    view: { cx: 75, cy: 0, field: 178 },
  },
];

export const INK_LAB_SHOTS = (() => {
  let t = 0;
  return SHOTS.map((s) => {
    const shot = { id: `ink-${s.id}`, label: s.label, caption: s.caption, from: t, to: t + s.dur };
    t = shot.to;
    return shot;
  });
})();

const WARM: V3 = [1.0, 0.94, 0.84];
const SPRAY_MAX = 48;

export class BrushInkLabScene implements Scene {
  readonly id = 'brush-ink-lab';
  private gpu!: Gpu;
  private paper!: Paper;
  private light!: PaperLight;
  private ink!: InkSim;
  private relief!: Relief;
  private pipe!: GPURenderPipeline;
  private overlay!: GPURenderPipeline;
  private layer!: TextLayer;
  private u!: Uniforms;
  private sampler!: GPUSampler;
  private samplerC!: GPUSampler;
  private blank!: GPUTexture;
  private view = Number(Q.get('view') ?? 0);
  /** the ink kept in depth and rendered in layers (paper_lab.wgsl INK_DEPTH) */
  private depth = Q.get('depth') !== '0';
  private shot = -1;
  /** each shot's strokes, made once (their solver records are kept across seeks) */
  private deps = new Map<number, BrushDeposit>();
  private local = 0;

  async init(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    this.relief = await loadRelief();
    try {
      const [calib, kept] = await Promise.all([loadCalib(SPEC.id), fetch('/assets/brush/strokes-lab.json').then((r) => (r.ok ? r.json() : {}))]);
      B4 = { calib, kept };
    } catch {
      console.warn(`brush-ink lab: no calibration for ${SPEC.id} (tools/brush/calib.ts); the compiled strokes are left out`);
    }
    // a 48 × 27 mm tile of 单宣 at 23 µm texels, repeating over the sheet (the sim reads it at its 0.1 mm cells)
    this.paper = new Paper(gpu, { widthMm: 48, heightMm: 27, texW: 2048, texH: 1152, seed: 11 });
    await this.paper.generate();
    this.light = new PaperLight(gpu, this.paper);
    this.ink = new InkSim(gpu, this.paper, {
      W: Math.round(SHEET.w / CELL), H: Math.round(SHEET.h / CELL), simMin: [SHEET.x0, SHEET.y0], simSize: [SHEET.w, SHEET.h],
      params: coarseInk({ ...XUAN_INK }, CELL / CELL0, 1.5), satellites: false, depth: this.depth,
    });
    this.ink.beadIters = 60;
    this.pipe = fullscreenPipeline(d, 'scenes/paper_lab.wgsl', HDR_FORMAT, {}, undefined, 'auto', { INK_DEPTH: this.depth ? 1 : 0 });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.overlay = fullscreenPipeline(d, 'yongmei/overlay2d.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.layer = new TextLayer(d, 1280, 720);
    this.u = new Uniforms(d, PAPER_LAB_U_FLOATS + 4 * SPRAY_MAX, 'brush-ink-lab');
    this.blank = d.createTexture({ size: [4, 4], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'no-ink' });
    this.sampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.samplerC = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  private shotAt(t: number) {
    for (let i = 0; i < INK_LAB_SHOTS.length; i++) if (t < INK_LAB_SHOTS[i].to || i === INK_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  private dep() {
    return this.deps.get(this.shot)!;
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    const i = this.shotAt(f.t);
    if (i !== this.shot) {
      this.shot = i;
      if (!this.deps.has(i)) this.deps.set(i, new BrushDeposit(this.gpu, SHOTS[i].strokes(), this.relief, undefined, Q.has('dbg')));
      this.ink.setSources([this.deps.get(i)!]);
    }
    this.local = Math.max(0, f.t - INK_LAB_SHOTS[i].from);
    this.ink.advanceTo(enc, this.local);
    this.ink.pack(enc, this.local);
    this.dep().poll();
  }

  /** Before an exported frame: the sim run to f.t and the brushes' water read back, for the overlay. */
  async settle(f: FrameInfo) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, f);
    this.gpu.device.queue.submit([enc.finish()]);
    await this.dep().read();
  }

  /** Debug hook (render.mjs eval): the ink sim's sums at lab time t. */
  async inkStats(t: number) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, { t } as FrameInfo);
    this.gpu.device.queue.submit([enc.finish()]);
    return this.ink.stats();
  }

  /** Debug hook (render.mjs eval, with &dbg): at lab time t, the cells over [x, x + w] × [y, y + h] mm — what
   *  the brush did and the sheet (BrushDeposit.debugCrop), as base64 float32 (h rows of w cells × 4) */
  async depositCrop(t: number, x: number, y: number, w: number, h: number) {
    const enc = this.gpu.device.createCommandEncoder();
    this.update(enc, { t } as FrameInfo);
    this.gpu.device.queue.submit([enc.finish()]);
    const c = (v: number) => Math.round(v / CELL);
    const x0 = Math.max(0, c(x - SHEET.x0)), y0 = Math.max(0, c(y - SHEET.y0));
    const cw = Math.min(this.ink.W - x0, c(w)), ch = Math.min(this.ink.H - y0, c(h));
    const { brush, sheet } = await this.dep().debugCrop(x0, y0, cw, ch);
    const b64 = (a: Float32Array) => {
      const u = new Uint8Array(a.buffer);
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    return { x0: SHEET.x0 + x0 * CELL, y0: SHEET.y0 + y0 * CELL, cell: CELL, w: cw, h: ch, brush: b64(brush), sheet: b64(sheet) };
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const s = SHOTS[this.shot];
    const field = Number(Q.get('field') ?? 0) || s.view.field;
    const view = { cx: Number(Q.get('cx') ?? s.view.cx), cy: Number(Q.get('cy') ?? s.view.cy), field };
    const cam = thinLensCamera({ target: [view.cx, view.cy, 0], tiltDeg: 0, azimuthDeg: 0, fieldMm: field }, { focalMm: 100, fNumber: 11 });
    const L = lightDir(35, 165);
    const hScale = 1.0, hCap = 0.03;
    this.light.update(enc, { L, soft: 0.35, hScale, hCap });
    const roi = this.paper.spec.roi;
    const inkK: V3 = [7.5, 7.2, 6.6], ior = 1.333, envBox = 0.25;
    this.u
      .set(0, f.width, f.height, f.jitter[0], f.jitter[1])
      .set(4, ...cam.pos, cam.focusDist)
      .set(8, ...cam.right, cam.sensorW)
      .set(12, ...cam.up, cam.sensorH)
      .set(16, ...cam.fwd, cam.imgDist)
      // lens sample, aperture, exposure; the key light (direction, intensity), its colour, the fill
      .set(20, f.lens[0], f.lens[1], cam.aperture, 1.3)
      .set(24, ...L, 2.0)
      .set(28, ...WARM, 0.22)
      // what is behind the sheet, how much it shows through; the paper texture's window, texel, relief
      .set(32, 0, 0, 0, 0.82)
      .set(36, roi.x, roi.y, roi.w, roi.h)
      .set(40, 1 / this.paper.spec.texW, 1 / this.paper.spec.texH, hScale, hCap)
      // paper K/S (warm ivory 生宣), sheen, debug view, fiber rims, time; diffusion weights
      .set(44, 0.012, 0.018, 0.034, 0.23)
      .set(48, 1.0, this.view, 0.22, f.t)
      .set(52, 0.4, 0.35, 0.25, 0.35)
      // the ink: its domain, absorption (松烟), soot's extra; standing water: on, depth per unit, highest
      .set(56, SHEET.x0, SHEET.y0, SHEET.w, SHEET.h)
      .set(60, ...inkK, 1)
      .set(64, 2.2, 1, XUAN_INK.waterMm, 0.3)
      // the studio in the water; no falling drop, no spray, no coarser levels, no sea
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
        { binding: 7, resource: this.ink.out.createView() },
        { binding: 8, resource: this.ink.water.createView() },
        { binding: 9, resource: this.samplerC },
        ...[10, 11, 12, 13, 14, 15, 16].map((binding) => ({ binding, resource: blank })),
        { binding: 17, resource: this.ink.depth?.createView() ?? blank },
        ...paperLabOff(this.gpu.device),
      ],
    });
    let pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    // numbers and the brushes' footprints over it
    const dep = this.dep();
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${f.t.toFixed(5)}|${f.width}|${dep.water?.[0] ?? 0}`, (g, w, h) => this.drawOverlay(g as OffscreenCanvasRenderingContext2D, w, h, s, view, dep));
    pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.overlay);
    pass.setBindGroup(0, this.gpu.device.createBindGroup({
      layout: this.overlay.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.layer.texture.createView() }, { binding: 1, resource: this.samplerC }],
    }));
    pass.draw(3);
    pass.end();
  }

  private drawOverlay(g: OffscreenCanvasRenderingContext2D, W: number, H: number, s: InkShot, view: InkShot['view'], dep: BrushDeposit) {
    const k = W / view.field, u = W / 1280;
    const X = (x: number) => W / 2 + (x - view.cx) * k, Y = (y: number) => H / 2 - (y - view.cy) * k;
    g.fillStyle = 'rgba(40,34,30,0.85)';
    g.font = `${22 * u}px "Songti SC", "STSong", serif`;
    g.textBaseline = 'top';
    g.fillText(`画笔 · 落墨 · ${s.label}`, 16 * u, 14 * u);
    g.font = `${14 * u}px "Songti SC", "STSong", serif`;
    g.fillStyle = 'rgba(70,62,54,0.85)';
    g.fillText(s.caption, 16 * u, 44 * u);
    g.font = `${12 * u}px Menlo, monospace`;
    g.textAlign = 'right';
    g.fillText(`${SPEC.name}  t=${this.local.toFixed(3)}s  墨步 ${this.ink.steps}  格 ${CELL} mm`, W - 16 * u, 18 * u);
    g.textAlign = 'left';
    // the widths asked for, either side of the path (where they hold: the head and the tail are 起 and 收's)
    if (s.intents) {
      g.strokeStyle = 'rgba(70,150,255,0.9)';
      g.lineWidth = 1;
      g.setLineDash([4 * u, 3 * u]);
      for (const li of s.intents) {
        const e = compiled.get(li.id);
        if (!e) continue;
        const P = e.c.path, w = li.intent.width, [l0, l1] = e.c.body;
        for (const side of [1, -1]) {
          g.beginPath();
          for (let l = l0, j = 0; l <= l1 + 1e-6; l += 0.5, j++) {
            const p = P.at(l), t = P.dir(l), h = (side * (typeof w === 'function' ? w(l / P.L) : w)) / 2;
            const x = X(p[0] - t[1] * h), y = Y(p[1] + t[0] * h);
            if (j) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.stroke();
        }
      }
      g.setLineDash([]);
    }
    // each brush's water is shown by the stroke it is on (the latest begun; before any, its first)
    const on = new Map<number, number>();
    dep.strokes.forEach((st, i) => {
      const b = dep.nodesOf(i).first, j = on.get(b), sj = j === undefined ? null : dep.strokes[j];
      if (!sj || (st.t0 <= this.local ? sj.t0 > this.local || st.t0 > sj.t0 : sj.t0 > this.local && st.t0 < sj.t0)) on.set(b, i);
    });
    dep.strokes.forEach((st, i) => {
      const t = this.local - st.t0;
      // the water left in the brush, as the GPU has it
      const nd = dep.nodesOf(i), wa = dep.water;
      let w = 0, cap = 0;
      if (wa) for (let j = 0; j < nd.count; j++) [w, cap] = [w + wa[(nd.first + j) * 4], cap + wa[(nd.first + j) * 4 + 1]];
      // over the top left of where it has touched (else its hand's start)
      const p0 = st.pose(0), ex = dep.extent(i), at = ex ? { x: ex[0] + 2, y: ex[3] + 3 } : { x: p0.x - 8, y: p0.y + 6 };
      g.fillStyle = 'rgba(70,62,54,0.8)';
      g.font = `${11 * u}px Menlo, "Songti SC", monospace`;
      const li = s.intents?.[i], e = li && compiled.get(li.id);
      const name = s.names?.[i] ? `${s.names[i]}  ` : '';
      const water = on.get(nd.first) === i ? `含水 ${cap ? ((100 * w) / cap).toFixed(1) : '—'}%` : '';
      g.fillText(li && e ? `${li.name}  差 ${(100 * e.err).toFixed(1)}%(至多 ${(100 * e.worst).toFixed(0)}%)` : `${name}${water}`, X(at.x), Y(at.y));
      if (t < 0 || t > st.T) return;
      // the tuft on the paper now, and the handle
      g.strokeStyle = 'rgba(200,50,40,0.75)';
      g.lineWidth = 1;
      const fp = dep.footprintAt(i, t);
      g.beginPath();
      fp.forEach((c, j) => (j ? g.lineTo(X(c.a[0]), Y(c.a[1])) : g.moveTo(X(c.a[0]), Y(c.a[1]))));
      for (let j = fp.length - 1; j >= 0; j--) g.lineTo(X(fp[j].b[0]), Y(fp[j].b[1]));
      if (fp.length) g.closePath();
      g.stroke();
      const p = st.pose(t);
      g.fillStyle = 'rgba(200,50,40,0.8)';
      g.beginPath();
      g.arc(X(p.x), Y(p.y), 3 * u, 0, 2 * Math.PI);
      g.fill();
    });
  }
}
