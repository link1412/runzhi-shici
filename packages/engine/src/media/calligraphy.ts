// 题画诗: each line of the poem written by Mao's own hand in its scene's 留白 as it is recited, character by
// character, and left on the paper (DESIGN §2.1) — each line in its own scene, like a poem inscribed on a painting.
//
// The ink is the manuscript's (T01: the 红格信笺 in 行草, its density maps — 飞白, pressure, the threads between
// strokes); no brush is simulated. What T09 reconstructed is how each glyph was written: its brush movements in
// order (笔顺 read through the cursive forms; direction by stroke type, the ink's own evidence — a hairline thread
// at the end it left by — where the cursive form departs from it), their pace (the press, slower at a 折, fast down
// a long sweep and through the threads, the pen lifted between movements), and so per texel when the brush passed
// it (tools/calligraphy/, assets/calligraphy/t09/). At a time t the true ink shows where the brush has been,
// freshly wet for a moment.
//
// The texture says how much has been laid, where, how fresh — not its colour: the scene's paper renderer decides
// that (black ink soaking into 宣纸; or 泥金 on 瓷青 paper in 镜 10, gold sitting on the surface: take x as the
// gold's coverage, z for its glint, and look = CALLI_LOOK.gold, which has no 湿晕).
//
// Usage, one instance per scene (an atlas is loaded once per device and base, and shared):
//   const calli = new Calligraphy();  await calli.init(gpu);
//   calli.setView([x, y, w, h], pxW, pxH);              // the sheet rectangle (mm, y up) the texture covers
//   const when = writeTimes(alignment, calli.index, { offset: PROLOGUE });
//   calli.setLines([poemLine(calli.index, 0, [x, y, w, h], 9, when)]);   // or any CalliLine
//   calli.render(enc, t);                                // → calli.texture (rgba16float; calligraphy.wgsl says
//                                                        //   what each channel holds)
//
// Placement follows Mao's own spacing: down a column, each glyph sits where he put it relative to his column's
// axis (its lean off the axis, his advance to the next glyph); a line too long for its box turns into the next
// column to the left, at his column pitch. The sheet's y runs up; texture row 0 is the rectangle's top, as the
// sea's ink texture (sample at (u, 1 − v) with v up). layoutPage instead sets glyphs where Mao put them on his own
// page (his columns at his spacing, as one block scaled).
//
// A second poem (卜算子·咏梅, films/busuanzi-yongmei/assets/calligraphy/t09/): init(gpu, YONGMEI.base) and pass `poem: YONGMEI`
// to writeTimes / poemLines / poemLine. 浪淘沙 (LANGTAOSHA) is the default everywhere.

import { generateMips } from '../core/mips';
import { shaderModule } from '../core/shaders';
import type { Gpu } from '../core/gpu';

const BASE = '/assets/calligraphy/t09/';
const MIPS = 4;

/** one line of writing on the sheet */
export interface CalliLine {
  /** T01 ids (assets/calligraphy/t01/index.json `id`: glyphs and punctuation), in the order written */
  glyphs: number[];
  /** the area on the sheet it is set in: min corner x, y and size w, h (mm, y up). The first column hangs from
   *  the box's top right; columns run right to left */
  box: [number, number, number, number];
  /** mm per character: Mao's median pitch down a column (one glyph and its gap) */
  height: number;
  /** per glyph, its writing window on the caller's clock (s): the brush lands, the last stroke lifts */
  times: [number, number][];
}

/** glyphs set where Mao put them on his page (Calligraphy.layoutPage) */
export interface CalliPage {
  /** T01 ids, and per glyph its writing window on the caller's clock (s) */
  glyphs: number[];
  times: [number, number][];
  /** the block's right edge and top on the sheet (mm, y up) */
  right: number;
  top: number;
  /** mm per Mao's median advance down a column (one glyph and its gap) */
  pitch: number;
  /** his columns that make the block (default: all) */
  cols?: number[];
  /** the columns after which his pages break (咏梅: 4, 8, 11) */
  breaks?: number[];
  /** the gap across a page break: his median column gap (default), or as on his pages */
  pageGap?: 'even' | 'mao';
}

/** a glyph as set: its atlas rect on the sheet (mm, y up) and its window */
export interface CalliPlaced {
  id: number;
  char: string;
  /** x0, y0 (bottom), x1, y1 (top), mm */
  quad: [number, number, number, number];
  /** its bbox (the ink's tight bounds) on the sheet, same convention */
  ink: [number, number, number, number];
  times: [number, number];
}

/** assets/calligraphy/t09/index.json, one entry (scan px: T01's B/W manuscript) */
export interface CalliGlyphInfo {
  id: number;
  n: number;
  char: string;
  kind: 'glyph' | 'punct';
  stem: string;
  /** natural duration (s): the hand's own pace for this glyph */
  duration: number | null;
  strokes: number | null;
  cropBox: [number, number, number, number];
  bbox: [number, number, number, number];
  centroid: [number, number];
  /** Mao's column (1 = rightmost) and the glyph's centroid off its axis (+ right) */
  col: number;
  axisDx: number;
  /** down to the next item's bbox top, if it is in the same column */
  advance: number | null;
}

export interface CalliIndex {
  scale: number;
  columnAxis: Record<string, [number, number]>;
  glyphs: CalliGlyphInfo[];
}

interface AtlasGlyph {
  rect: [number, number, number, number];
  origin: [number, number];
  size: [number, number];
}

interface AtlasMeta {
  w: number;
  h: number;
  scale: number;
  glyphs: Record<string, AtlasGlyph>;
}

/** a brush path (assets/calligraphy/t09/paths): density-map px of the glyph's crop, time 0..1 of its window */
interface Paths {
  scale: number;
  cropBox: [number, number, number, number];
  strokes: { label: string; points: [number, number][]; t: number[]; r: number[]; air: number[] }[];
}

export interface CalliLook {
  /** s over which a texel's ink comes up as the brush passes */
  rise: number;
  /** s for fresh ink (and the paper round it) to dry, 1/e */
  wet: number;
  /** s the bead at the brush tip shines */
  gleam: number;
  /** how wet the 湿晕 round fresh ink gets, 0..1 */
  halo: number;
}

/** ink: soaks into the paper, dark and glossy while wet, the water a little ahead of it in the fibres.
 *  gold (泥金): gold powder in glue on the surface — no 湿晕, the fresh paint glossy a little longer */
export const CALLI_LOOK: Record<'ink' | 'gold', CalliLook> = {
  ink: { rise: 0.012, wet: 0.45, gleam: 0.07, halo: 0.6 },
  gold: { rise: 0.012, wet: 0.7, gleam: 0.12, halo: 0 },
};

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
};

export class Calligraphy {
  /** rgba16float: (ink laid, wetness, freshness at the brush tip, coverage); see calligraphy.wgsl */
  texture!: GPUTexture;
  index!: CalliIndex;
  look: CalliLook = { ...CALLI_LOOK.ink };
  /** the lines as set (after setLines): every glyph's place and window */
  placed: CalliPlaced[] = [];

  private gpu!: Gpu;
  private atlas!: AtlasMeta;
  private inkTex!: GPUTexture;
  private arrTex!: GPUTexture;
  private pipe!: GPURenderPipeline;
  private bind?: GPUBindGroup;
  private ubuf!: GPUBuffer;
  private gbuf?: GPUBuffer;
  private sampler!: GPUSampler;
  private view: [number, number, number, number] = [0, 0, 100, 100];
  private byId = new Map<number, CalliGlyphInfo>();
  private pitch = 120;
  private gap = 20;
  private colPitch = 115;
  private paths = new Map<number, Paths>();
  private base = BASE;

  async init(gpu: Gpu, base = BASE): Promise<void> {
    this.gpu = gpu;
    const d = gpu.device;
    let perBase = shared.get(d);
    if (!perBase) shared.set(d, (perBase = new Map()));
    let sh = perBase.get(base);
    if (!sh) perBase.set(base, (sh = loadShared(gpu, base)));
    const S = await sh;
    this.index = S.index;
    this.atlas = S.atlas;
    this.inkTex = S.inkTex;
    this.arrTex = S.arrTex;
    this.pipe = S.pipe;
    this.sampler = S.sampler;
    this.base = base;
    for (const g of S.index.glyphs) this.byId.set(g.id, g);
    // Mao's spacing: his median advance down a column, the gap under a glyph, the distance between his columns
    const gl = S.index.glyphs.filter((g) => g.kind === 'glyph' && g.advance);
    this.pitch = median(gl.map((g) => g.advance!));
    this.gap = median(gl.map((g) => g.advance! - g.bbox[3]));
    const axes = Object.keys(S.index.columnAxis).sort((a, b) => +a - +b).map((k) => S.index.columnAxis[k]);
    const xAt = (ax: [number, number], y: number) => ax[0] * y + ax[1];
    this.colPitch = median(axes.slice(1).map((ax, i) => xAt(axes[i], 600) - xAt(ax, 600)));
    this.ubuf = d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'calli-u' });
    this.setView(this.view, 256, 256);
  }

  /** the sheet rectangle the texture covers (min corner, size; mm, y up) and its resolution */
  setView(rect: [number, number, number, number], width: number, height: number): void {
    this.view = rect;
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    if (!this.texture || this.texture.width !== w || this.texture.height !== h) {
      this.texture?.destroy();
      this.texture = this.gpu.device.createTexture({
        size: [w, h], format: 'rgba16float', label: 'calligraphy',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
    }
  }

  /** Mao's spacing for one line: where each of its glyphs goes on the sheet */
  layout(line: CalliLine): CalliPlaced[] {
    const s = line.height / this.pitch; // mm per scan px
    const [bx, by, bw, bh] = line.box;
    const out: CalliPlaced[] = [];
    let col = 0;
    let y = 0; // scan px down the column from the box's top to the glyph's bbox top
    const axisX = () => bx + bw - s * this.colPitch * (col + 0.5);
    const top = by + bh;
    line.glyphs.forEach((id, k) => {
      const g = this.byId.get(id), a = this.atlas.glyphs[String(id)];
      if (!g || !a) throw new Error(`calligraphy: no glyph ${id}`);
      const [, gy, gw, gh] = g.bbox;
      if (k > 0 && (y + gh) * s > bh && g.kind === 'glyph') {
        col++;
        y = 0;
      }
      // the centroid axisDx right of the axis, the bbox top at y
      const x0 = axisX() + s * (g.axisDx - (g.centroid[0] - a.origin[0]));
      const y1 = top - s * (y - (gy - a.origin[1]));
      const ix0 = axisX() + s * (g.axisDx - (g.centroid[0] - g.bbox[0]));
      const iy1 = top - s * y;
      out.push({
        id, char: g.char,
        quad: [x0, y1 - s * a.size[1], x0 + s * a.size[0], y1],
        ink: [ix0, iy1 - s * gh, ix0 + s * gw, iy1],
        times: line.times[k],
      });
      const next = line.glyphs[k + 1];
      if (next === undefined) return;
      // his own advance where the next is the next on his page, in his column; else a glyph and his median gap
      y += next === id + 1 && g.advance !== null ? g.advance : gh + this.gap;
    });
    return out;
  }

  /** set the lines to write (replaces the last set) */
  setLines(lines: CalliLine[]): void {
    this.setPlaced(lines.flatMap((l) => this.layout(l)));
  }

  /** Mao's own page for glyphs set as one block: each glyph where he put it (his columns, his leans and spacing),
   *  scaled so his median advance down a column is `pitch` mm, the block's right edge and top at `right`, `top`.
   *  The block is that of every glyph in `cols` (default: all), whichever of them are set, so a part written
   *  first (a title) sits where it will in the whole. Across his page breaks (`breaks`: the columns a page ends
   *  after) the gap between columns is at most his median column gap unless `pageGap` is 'mao'. A column's axis, for the
   *  gaps: the index's where it has three glyphs or more, else a vertical line through its centroids' mean. */
  layoutPage(page: CalliPage): CalliPlaced[] {
    const all = this.index.glyphs.filter((g) => !page.cols || page.cols.includes(g.col));
    const cols = [...new Set(all.map((g) => g.col))].sort((a, b) => a - b);
    // each column's axis x at its glyphs' middle height (scan px)
    const axisX = new Map<number, number>();
    for (const c of cols) {
      const gs = all.filter((g) => g.col === c && g.kind === 'glyph');
      const ys = gs.map((g) => g.centroid[1]);
      const ym = ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length);
      const ax = this.index.columnAxis[String(c)];
      axisX.set(c, gs.length >= 3 && ax ? ax[0] * ym + ax[1] : gs.reduce((a, g) => a + g.centroid[0], 0) / Math.max(1, gs.length));
    }
    const breaks = new Set(page.breaks ?? []);
    const gaps = cols.slice(1).map((c, i) => ({ after: cols[i], gap: axisX.get(cols[i])! - axisX.get(c)! }));
    const even = median(gaps.filter((g) => !breaks.has(g.after) && g.gap > 0).map((g) => g.gap));
    // (columns left of a break shift right by what the break's gap has over the median)
    const shift = new Map<number, number>([[cols[0], 0]]);
    gaps.forEach((g, i) => {
      const d = breaks.has(g.after) && page.pageGap !== 'mao' ? Math.max(0, g.gap - even) : 0;
      shift.set(cols[i + 1], shift.get(cols[i])! + d);
    });
    const R = Math.max(...all.map((g) => g.bbox[0] + g.bbox[2] + shift.get(g.col)!));
    const T = Math.min(...all.map((g) => g.bbox[1]));
    const s = page.pitch / this.pitch;
    const X = (x: number, c: number) => page.right - s * (R - (x + shift.get(c)!));
    const Y = (y: number) => page.top - s * (y - T);
    return page.glyphs.map((id, k) => {
      const g = this.byId.get(id), a = this.atlas.glyphs[String(id)];
      if (!g || !a) throw new Error(`calligraphy: no glyph ${id}`);
      const [bx, by, bw, bh] = g.bbox;
      return {
        id, char: g.char,
        quad: [X(a.origin[0], g.col), Y(a.origin[1] + a.size[1]), X(a.origin[0] + a.size[0], g.col), Y(a.origin[1])],
        ink: [X(bx, g.col), Y(by + bh), X(bx + bw, g.col), Y(by)],
        times: page.times[k],
      };
    });
  }

  /** set glyphs already placed (layout, layoutPage; replaces the last set) */
  setPlaced(placed: CalliPlaced[]): void {
    this.placed = placed;
    const n = Math.max(1, this.placed.length);
    const data = new Float32Array(n * 12);
    const { w: W, h: H } = this.atlas;
    this.placed.forEach((p, i) => {
      const r = this.atlas.glyphs[String(p.id)].rect;
      data.set([...p.quad, r[0] / W, r[1] / H, (r[0] + r[2]) / W, (r[1] + r[3]) / H, p.times[0], p.times[1], 0, 0], i * 12);
    });
    const d = this.gpu.device;
    if (!this.gbuf || this.gbuf.size < data.byteLength) {
      this.gbuf?.destroy();
      this.gbuf = d.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'calli-glyphs' });
      this.bind = undefined;
    }
    d.queue.writeBuffer(this.gbuf, 0, data);
    this.bind ??= d.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubuf } },
        { binding: 1, resource: { buffer: this.gbuf } },
        { binding: 2, resource: this.inkTex.createView() },
        { binding: 3, resource: this.arrTex.createView() },
        { binding: 4, resource: this.sampler },
      ],
    });
  }

  /** the writing at time t (the caller's clock) into `texture`. Deterministic in t: any order, any sub-frame */
  render(enc: GPUCommandEncoder, t: number): void {
    const L = this.look;
    this.gpu.device.queue.writeBuffer(this.ubuf, 0, new Float32Array([...this.view, t, L.rise, L.wet, L.gleam, L.halo, 0, 0, 0]));
    const pass = enc.beginRenderPass({
      label: 'calligraphy',
      colorAttachments: [{ view: this.texture.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }],
    });
    if (this.placed.length && this.bind) {
      pass.setPipeline(this.pipe);
      pass.setBindGroup(0, this.bind);
      pass.draw(6, this.placed.length);
    }
    pass.end();
  }

  /** load the brush paths of the glyphs set (for brushAt); a few hundred kB */
  async loadPaths(base = this.base): Promise<void> {
    await Promise.all(
      this.placed.map(async (p) => {
        if (this.paths.has(p.id)) return;
        const g = this.byId.get(p.id)!;
        this.paths.set(p.id, await fetch(`${base}paths/${g.stem}.json`).then((r) => r.json()));
      }),
    );
  }

  /** where the brush is at t, for every glyph being written then (after loadPaths): its tip on the sheet (mm),
   *  the half-width of the mark it is laying (mm), whether it is on the paper (false: in the air between strokes)
   *  and how fast it moves (mm/s) */
  brushAt(t: number): { id: number; x: number; y: number; r: number; down: boolean; speed: number }[] {
    const out: { id: number; x: number; y: number; r: number; down: boolean; speed: number }[] = [];
    for (const p of this.placed) {
      const [t0, t1] = p.times;
      if (t < t0 || t > t1) continue;
      const P = this.paths.get(p.id);
      if (!P) continue;
      const g = this.byId.get(p.id)!, a = this.atlas.glyphs[String(p.id)];
      const s = (p.quad[2] - p.quad[0]) / a.size[0]; // mm per scan px
      // density px of the crop → sheet mm
      const toMm = (q: [number, number]): [number, number] => [
        p.quad[0] + s * (g.cropBox[0] + q[0] / P.scale - a.origin[0]),
        p.quad[3] - s * (g.cropBox[1] + q[1] / P.scale - a.origin[1]),
      ];
      const u = (t - t0) / Math.max(t1 - t0, 1e-6);
      let hit = false;
      for (let k = 0; k < P.strokes.length && !hit; k++) {
        const S = P.strokes[k];
        const n = S.t.length;
        if (u < S.t[0] || u > S.t[n - 1]) {
          // between this stroke and the next: in the air, from its end to the next one's start
          const N = P.strokes[k + 1];
          if (N && u > S.t[n - 1] && u < N.t[0]) {
            const f = (u - S.t[n - 1]) / (N.t[0] - S.t[n - 1]);
            const A = toMm(S.points[n - 1]), B = toMm(N.points[0]);
            const dist = Math.hypot(B[0] - A[0], B[1] - A[1]);
            out.push({ id: p.id, x: A[0] + (B[0] - A[0]) * f, y: A[1] + (B[1] - A[1]) * f, r: 0, down: false, speed: dist / ((N.t[0] - S.t[n - 1]) * (t1 - t0)) });
            hit = true;
          }
          continue;
        }
        let i = 1;
        while (i < n - 1 && S.t[i] < u) i++;
        const f = (u - S.t[i - 1]) / Math.max(S.t[i] - S.t[i - 1], 1e-9);
        const A = toMm(S.points[i - 1]), B = toMm(S.points[i]);
        const ds = Math.hypot(B[0] - A[0], B[1] - A[1]);
        out.push({
          id: p.id, x: A[0] + (B[0] - A[0]) * f, y: A[1] + (B[1] - A[1]) * f,
          r: (s * (S.r[i - 1] + (S.r[i] - S.r[i - 1]) * f)) / P.scale, down: !S.air[i],
          speed: ds / Math.max((S.t[i] - S.t[i - 1]) * (t1 - t0), 1e-6),
        });
        hit = true;
      }
    }
    return out;
  }
}

interface Shared {
  index: CalliIndex;
  atlas: AtlasMeta;
  inkTex: GPUTexture;
  arrTex: GPUTexture;
  pipe: GPURenderPipeline;
  sampler: GPUSampler;
}
/** per device, per atlas (its base URL) */
const shared = new WeakMap<GPUDevice, Map<string, Promise<Shared>>>();

/** the atlas (assets/calligraphy/t09/atlas.*, tools/calligraphy/pack.py) on the GPU, with a few mip levels so a
 *  small inscription does not shimmer, and the pipeline: once per device and base */
async function loadShared(gpu: Gpu, base: string): Promise<Shared> {
  const d = gpu.device;
  const [index, atlas, bin] = await Promise.all([
    fetch(`${base}index.json`).then((r) => r.json() as Promise<CalliIndex>),
    fetch(`${base}atlas.json`).then((r) => r.json() as Promise<AtlasMeta>),
    fetch(`${base}atlas.bin.gz`).then((r) => r.arrayBuffer()),
  ]);
  // gzip, unless the server already inflated it
  let raw = new Uint8Array(bin);
  if (raw[0] === 0x1f && raw[1] === 0x8b) {
    const st = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
    raw = new Uint8Array(await new Response(st).arrayBuffer());
  }
  const { w, h } = atlas;
  const mk = (format: GPUTextureFormat, label: string) =>
    d.createTexture({
      size: [w, h], format, mipLevelCount: MIPS, label,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
  const inkTex = mk('rg8unorm', 'calli-ink');
  const arrTex = mk('r16float', 'calli-arrival');
  d.queue.writeTexture({ texture: inkTex }, raw, { offset: 0, bytesPerRow: w * 2 }, [w, h]);
  d.queue.writeTexture({ texture: arrTex }, raw, { offset: w * h * 2, bytesPerRow: w * 2 }, [w, h]);
  generateMips(d, inkTex);
  generateMips(d, arrTex);
  const mod = shaderModule(d, 'media/calligraphy.wgsl');
  const max: GPUBlendComponent = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
  const pipe = d.createRenderPipeline({
    label: 'calligraphy', layout: 'auto',
    vertex: { module: mod, entryPoint: 'vs_main' },
    fragment: { module: mod, entryPoint: 'fs_main', targets: [{ format: 'rgba16float', blend: { color: max, alpha: max } }] },
    primitive: { topology: 'triangle-list' },
  });
  const sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', label: 'calli' });
  return { index, atlas, inkTex, arrTex, pipe, sampler };
}

// ---------------------------------------------------------------------------
// The recitation → when each glyph is written (the twin of tools/calligraphy/timing.py)

/** A poem as recited and written (the twin of tools/calligraphy/common.py POEMS): its recited lines in order — a
 *  line is its text, or [as recited, as written] where they differ — matched to the manuscript's glyphs (T01 `n`)
 *  from `firstN` on, except a line in `lineN`, which takes the glyph numbers given (written elsewhere on the page);
 *  its unrecited title, written in a pre-roll (T01 ids); and where its atlas is. */
export interface CalliPoem {
  lines: (string | [string, string])[];
  firstN: number;
  lineN?: Record<number, number[]>;
  preroll: number[];
  base: string;
}

/** 浪淘沙·北戴河: the 红格信笺; the title (1–6) is not recited */
export const LANGTAOSHA: CalliPoem = {
  lines: ['大雨落幽燕', '白浪滔天', '秦皇岛外打鱼船', '一片汪洋都不见', '知向谁边', '往事越千年', '魏武挥鞭', '东临碣石有遗篇', '萧瑟秋风今又是', '换了人间'],
  firstN: 7,
  preroll: [1, 2, 3, 4, 5, 6],
  base: BASE,
};

/** 卜算子·咏梅: M1 (一九六二年一月作). The title is recited (lines 0–1: no pre-roll); the recited date is matched glyph
 *  for glyph to Mao's own date, written last on his page (n 50–57; films/busuanzi-yongmei/docs/calligraphy.md §3) */
export const YONGMEI: CalliPoem = {
  lines: ['卜算子', '咏梅', ['一九六一年十二月', '一九六二年一月作'], '风雨送春归', '飞雪迎春到', '已是悬崖百丈冰', '犹有花枝俏', '俏也不争春', '只把春来报', '待到山花烂漫时', '她在丛中笑'],
  firstN: 1,
  lineN: { 2: [50, 51, 52, 53, 54, 55, 56, 57] },
  preroll: [],
  base: '/assets/yongmei/calligraphy/t09/',
};

/** the title 浪淘沙·北戴河 (T01 ids 1–6; not recited) */
export const TITLE_IDS = LANGTAOSHA.preroll;

/** per recited line, the T01 ids of its glyphs, and last its punctuation where Mao wrote one */
export function poemLines(index: CalliIndex, punct = true, poem: CalliPoem = LANGTAOSHA): number[][] {
  const glyphs = index.glyphs.filter((g) => g.kind === 'glyph');
  const byN = new Map(glyphs.map((g) => [g.n, g]));
  const claimed = new Set(Object.values(poem.lineN ?? {}).flat());
  const seq = glyphs.filter((g) => g.n >= poem.firstN && !claimed.has(g.n)).sort((a, b) => a.n - b.n);
  let k = 0;
  return poem.lines.map((line, li) => {
    const text = typeof line === 'string' ? line : line[1];
    const ns = poem.lineN?.[li];
    const ids: number[] = [];
    let last: CalliGlyphInfo | undefined;
    [...text].forEach((ch, j) => {
      const g = ns ? byN.get(ns[j]) : seq[k++];
      if (!g || g.char !== ch) throw new Error(`calligraphy: line '${text}' expects ${ch}, the manuscript has ${g?.char}`);
      ids.push(g.id);
      last = g;
    });
    if (punct && last) {
      const n = last.n;
      for (const p of index.glyphs) if (p.kind !== 'glyph' && p.n === n) ids.push(p.id);
    }
    return ids;
  });
}

export interface WriteTimeOptions {
  /** the caller's clock at audio time 0 (the film: PROLOGUE) */
  offset?: number;
  /** s the brush lands before the voice's onset: the hand leads the voice */
  lead?: number;
  /** s at least between one glyph's lift and the next one's landing */
  gap?: number;
  /** fast speech: the fastest a glyph is written, a fraction of its natural duration (below this the hand falls
   *  behind, and catches up at the next pause) */
  squeeze?: number;
  /** slow speech: how much more slowly than its natural pace a glyph may be written (1: the hand waits instead) */
  stretch?: number;
  /** write the punctuation, flicked on just after the line's last character */
  punct?: boolean;
  /** the poem (default 浪淘沙) */
  poem?: CalliPoem;
}

/** each glyph's writing window from the recitation alignment (assets/audio/alignment.json): T01 id → [t0, t1] */
export function writeTimes(
  alignment: { chars: { start: number; line: number }[] },
  index: CalliIndex,
  o: WriteTimeOptions = {},
): Map<number, [number, number]> {
  const off = o.offset ?? 0, lead = o.lead ?? 0.12, gap = o.gap ?? 0.04;
  const squeeze = o.squeeze ?? 0.55, stretch = o.stretch ?? 1, punct = o.punct ?? true;
  const byId = new Map(index.glyphs.map((g) => [g.id, g]));
  const lines = poemLines(index, true, o.poem);
  const flat = lines.flatMap((ids, li) => ids.filter((id) => byId.get(id)!.kind === 'glyph').map((id) => ({ id, li })));
  const C = alignment.chars;
  if (flat.length !== C.length) throw new Error(`calligraphy: ${flat.length} glyphs, ${C.length} aligned characters`);
  const out = new Map<number, [number, number]>();
  let free = -1e9;
  flat.forEach(({ id, li }, k) => {
    const D = byId.get(id)!.duration ?? 0.5;
    const t0 = Math.max(C[k].start - lead, free);
    const nxt = k + 1 < C.length && C[k + 1].line === C[k].line ? C[k + 1] : null;
    const dur = nxt ? Math.min(Math.max(nxt.start - lead - gap - t0, D * squeeze), D * stretch) : D;
    out.set(id, [t0 + off, t0 + dur + off]);
    free = t0 + dur + gap;
    if (!nxt && punct)
      for (const pid of lines[li]) {
        const p = byId.get(pid)!;
        if (p.kind === 'glyph') continue;
        const p0 = t0 + dur + 0.06;
        out.set(pid, [p0 + off, p0 + (p.duration ?? 0.15) + off]);
        free = p0 + (p.duration ?? 0.15) + gap;
      }
  });
  return out;
}

/** a recited line ready to set: its glyphs (and punctuation), in `box` at `height` mm per character, timed */
export function poemLine(
  index: CalliIndex, line: number, box: CalliLine['box'], height: number, when: Map<number, [number, number]>, punct = true,
  poem: CalliPoem = LANGTAOSHA,
): CalliLine {
  const glyphs = poemLines(index, punct, poem)[line];
  return { glyphs, box, height, times: glyphs.map((id) => when.get(id) ?? [1e9, 1e9 + 0.5]) };
}
