// 字幕: each recited line written by Mao's own hand (the 题画's: T09, inscription.ts) in the frame's upper right as it
// is read — character by character on the voice (writeTimes: the brush lands a little ahead of the syllable), his
// threads and 飞白 — held until the next line comes, then let go. As on his page (章法): down a column, each glyph
// where he put it (its size, its lean off the column's axis, his advance to the next), a line turning into the next
// column to the left where his did (只把春来 | 报, 待到山花 | 烂漫时); every line hung from the same top, its first
// column at the same place, as the title stood at the start. The last line is the 题画's own: inscription.ts writes it
// into its place in the sky as it is read. The ink is his; its colour is the frame's: 墨 over the light frames, 蛤粉
// over a faint 墨 wash (烘托, as the painter brings out snow) over the dark — the storm, the night; the wash keeps the
// white off the moon and the blown snow behind it. It turns twice under a line, as the light does: the storm coming
// over 风雨, the dawn under 春来.
//
//   &nosub    no subtitles

import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { generateMips } from '@runzhi/engine/core/mips';
import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import type { Film } from '@runzhi/engine/film/film';
import { Calligraphy, CALLI_LOOK, poemLines, YONGMEI, type CalliPlaced } from '@runzhi/engine/media/calligraphy';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import type { FrameInfo } from '@runzhi/engine/render/scene';
import { voiceTimes } from './inscription';
import { SCREEN } from './stage';

/** the lines' top and the right edge of their first column (screen mm: the screen is 320 × 180), and mm per his
 *  median advance down a column (one glyph and its gap) */
const TOP = 167;
const RIGHT = 306;
const PITCH = 14;
/** a line let go over this long (s), gone this long before the next line's first glyph lands */
const LET_GO = 0.35;
const CLEAR = 0.05;
/** the texture: px per mm of the screen (at 1920 the screen has 6), its mips, the blank round the row (mm: the wash) */
const PX_MM = 8;
const MIPS = 6;
const MARGIN = 5;

/** a line as set, and when it is shown: its first glyph lands, its last lifts, it is let go */
interface Line {
  placed: CalliPlaced[];
  from: number;
  written: number;
  goFrom: number;
  goTo: number;
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export class Subtitles {
  private calli = new Calligraphy();
  private lines: Line[] = [];
  private shown: Line | null = null;
  private rect = { x0: 0, y0: 0, w: 1, h: 1 };
  private tex!: GPUTexture;
  private pipe!: GPURenderPipeline;
  private u!: Uniforms;
  private sampler!: GPUSampler;
  private ready = false;

  constructor(private gpu: Gpu) {}

  async init() {
    await this.calli.init(this.gpu, YONGMEI.base);
    this.calli.look = { ...CALLI_LOOK.ink };
    const d = this.gpu.device;
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.pipe = fullscreenPipeline(d, 'yongmei/subtitle.wgsl', HDR_FORMAT, {}, { color: over, alpha: over });
    this.u = new Uniforms(d, 16, 'subtitle');
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  }

  /** the lines from the voice (once) */
  setup(film: Film) {
    if (this.ready) return;
    this.ready = true;
    const idx = this.calli.index;
    const byId = new Map(idx.glyphs.map((g) => [g.id, g]));
    const when = voiceTimes(film, idx);
    // (the poem: after the title's two lines and the date)
    const poem = poemLines(idx, false, YONGMEI).slice(3);
    // every glyph where he put it on his page; mm per scan px, and his column pitch (mm: the median distance between
    // his columns' axes, page breaks and all)
    const ids = poem.flat();
    const page = new Map(this.calli.layoutPage({ glyphs: ids, times: ids.map(() => [0, 0] as [number, number]), right: 0, top: 0, pitch: PITCH }).map((p) => [p.id, p]));
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const s = PITCH / median(idx.glyphs.filter((g) => g.kind === 'glyph' && g.advance).map((g) => g.advance!));
    const axes = Object.keys(idx.columnAxis).sort((a, b) => +a - +b).map((k) => idx.columnAxis[k]);
    const colMm = s * median(axes.slice(1).map((ax, i) => axes[i][0] * 600 + axes[i][1] - (ax[0] * 600 + ax[1])));
    // (a glyph's column axis on the page: its centroid less its offset from the axis)
    const axisOf = (p: CalliPlaced) => {
      const g = byId.get(p.id)!;
      return p.ink[0] + s * (g.centroid[0] - g.bbox[0] - g.axisDx);
    };
    this.lines = poem.slice(0, -1).map((line) => {
      // his columns in the line, each hung from the top: its first glyph's ink there, its axis a column further left
      const placed: CalliPlaced[] = [];
      let col = -1, k = -1, dx = 0, dy = 0;
      for (const id of line) {
        const p = page.get(id)!, c = byId.get(id)!.col;
        if (c !== col) {
          col = c;
          k++;
          dx = RIGHT - (k + 0.5) * colMm - axisOf(p);
          dy = TOP - p.ink[3];
        }
        placed.push({
          ...p,
          quad: [p.quad[0] + dx, p.quad[1] + dy, p.quad[2] + dx, p.quad[3] + dy],
          ink: [p.ink[0] + dx, p.ink[1] + dy, p.ink[2] + dx, p.ink[3] + dy],
          times: when.get(id)!,
        });
      }
      const from = Math.min(...placed.map((q) => q.times[0])), written = Math.max(...placed.map((q) => q.times[1]));
      return { placed, from, written, goFrom: 0, goTo: 0 };
    });
    // held until the next line comes (the last until the 题画's own line begins), but at least a moment after it is
    // written
    const last = when.get(poem[poem.length - 1][0])![0];
    this.lines.forEach((l, i) => {
      l.goTo = Math.max((this.lines[i + 1]?.from ?? last) - CLEAR, l.written + 0.3);
      l.goFrom = Math.max(l.goTo - LET_GO, l.written + 0.15);
    });
    // the texture: every line's glyphs and the wash round them
    const qs = this.lines.flatMap((l) => l.placed.map((p) => p.quad));
    const x0 = Math.min(...qs.map((q) => q[0])) - MARGIN, x1 = Math.max(...qs.map((q) => q[2])) + MARGIN;
    const y0 = Math.min(...qs.map((q) => q[1])) - MARGIN, y1 = Math.min(SCREEN.h, Math.max(...qs.map((q) => q[3])) + MARGIN);
    this.rect = { x0, y0, w: x1 - x0, h: y1 - y0 };
    const W = Math.round(this.rect.w * PX_MM), H = Math.round(this.rect.h * PX_MM);
    this.calli.setView([x0, y0, this.rect.w, this.rect.h], W, H);
    this.tex = this.gpu.device.createTexture({
      size: [W, H], format: 'rgba16float', mipLevelCount: MIPS, label: 'subtitle',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    console.log(`subtitles: ${this.lines.length} lines, ${this.lines.map((l) => `${l.from.toFixed(2)}–${l.written.toFixed(2)}/${l.goTo.toFixed(2)}`).join(' ')}; x ${x0.toFixed(1)}–${x1.toFixed(1)} y ${y0.toFixed(1)}–${y1.toFixed(1)} mm`);
  }

  /** the line being read at t over what is drawn into `target`: `fen` 0 墨 … 1 蛤粉, `night` the frame's, `expo` the
   *  grade's exposure (painting.wgsl tone.x; the night's 蛤粉 held down with it) */
  draw(enc: GPUCommandEncoder, target: GPUTextureView, f: FrameInfo, t: number, fen: number, night: number, expo = 0.8) {
    if (!this.ready) return;
    const l = this.lines.find((l) => t < l.goTo);
    if (!l || t < l.from - 0.05) return;
    const k = 1 - smooth(l.goFrom, l.goTo, t);
    if (k <= 0) return;
    if (l !== this.shown) this.calli.setPlaced((this.shown = l).placed);
    this.calli.render(enc, t);
    const src = this.calli.texture;
    enc.copyTextureToTexture({ texture: src }, { texture: this.tex }, [src.width, src.height]);
    generateMips(this.gpu.device, this.tex, enc);
    // (蛤粉 a little less bright by night: the snow's white, not a light)
    // (and by night down with the grade: drawn after it, at the darkest night (争春, the exposure 0.6) the writing was
    // whiter than any white in the picture — a caption, not the painting's)
    const white = (0.88 - 0.13 * night) * (1 - night * (1 - Math.min(1, expo / 0.8) ** 0.8));
    this.u
      .set(0, f.width, f.height, f.jitter[0], f.jitter[1])
      .set(4, this.rect.x0, this.rect.y0, this.rect.w, this.rect.h)
      .set(8, fen, k, white, 0)
      .set(12, SCREEN.w, SCREEN.h, 0, 0)
      .upload();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, this.gpu.device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: this.tex.createView() },
        { binding: 2, resource: this.sampler },
      ],
    }));
    pass.draw(3);
    pass.end();
  }
}
