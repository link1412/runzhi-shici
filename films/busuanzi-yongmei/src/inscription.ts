// 题画 and 印 (films/busuanzi-yongmei/docs/shots/v5.md): Mao's own manuscript of the poem (M1, 一九六二年一月作; T09:
// films/busuanzi-yongmei/assets/calligraphy/t09, films/busuanzi-yongmei/docs/calligraphy.md) written into the sky of the bridge's sheet (断桥孤梅,
// duanqiaoPlan, 320 × 180 mm), in the blank between the old plum and the far peaks — his own columns at his own
// spacing, scaled as one block (Calligraphy.layoutPage). The title 卜算子 咏梅 (his columns 1–2) is written as it is
// read at the start, large, on the paper the dusk's grey and rain are kept off (duanqiao.ts TITLE_OPEN), and stays
// there while the sheet is in the film (it carries it down to the water and up into the white as we rise). In the
// morning the sheet has the whole block, the title at the poem's size at its right end: the last line (his columns
// 11–12) is written into its place as it is read, then the rest fills in leftward toward it (his columns 3–10, a wave:
// a column every 0.1 s, each top to bottom, nearly all in flight at once), then his date
// (column 13, unrecited, last as on his page: 一九六二年一月作), then a seal, 白文 「报春」 in 朱砂.
//
// What it hands the painting (painting.wgsl, live.ts PaintingPass): the writing as calligraphy.wgsl renders it (ink
// laid, wetness, -, coverage) over a rectangle of the sheet, with mips; the seal's impression (a = its red); and where
// both are on the screen. The painting soaks the ink into the paper with the sheet's own levels' (as the card shows:
// its inset, its sheet's shape, what is nearer) and lays the 朱砂 on the face.
//
//   &ti=a|b|c          the morning's block's layout (INSCRIPTION_LAYOUTS; default b)
//   &tiR= &tiT= &tiP=  or the block's right edge, top and pitch on the sheet (mm), overriding the layout's

import type { Gpu } from '@runzhi/engine/core/gpu';
import { generateMips } from '@runzhi/engine/core/mips';
import type { Film } from '@runzhi/engine/film/film';
import { Calligraphy, CALLI_LOOK, writeTimes, poemLines, YONGMEI, type CalliIndex, type CalliPlaced } from '@runzhi/engine/media/calligraphy';
import { TITLE_OPEN } from './paintings/duanqiao';
import type { Box } from '@runzhi/engine/paint/frame/plan';

/** the block on the sheet: its right edge (the title's), its top, mm per Mao's median advance down a column */
export interface InscriptionLayout {
  right: number;
  top: number;
  pitch: number;
}

/** three ways to set it in the sky between the old plum (its upper branches to about x 71, y 158; the young limb's
 *  flowers to about (127, 130)) and the far peaks (their left flank from (207, 102) up to the summit (238, 161)).
 *  The block is ~13.7 × 6.2 pitches. Its top must stay under ~156: at 5.5 s, as the camera starts down with the
 *  petal, the frame's top is at about y 158 on the sheet (at A 166, at A′ 170). */
export const INSCRIPTION_LAYOUTS: Record<string, InscriptionLayout> = {
  // 疏: small, wholly inside the blank; sky left all round it
  a: { right: 208, top: 153, pitch: 5.5 },
  // 中: the title by the peaks' left flank, the date and the seal under it clear of the young limb's flowers (at 154,
  // 6.5 the seal sat on a twig's tip; the morning's frame has its top at ~170, so the block goes up)
  b: { right: 213, top: 158, pitch: 6.3 },
  // 大: across the whole blank, its right end in the peaks' mist, its left over the plum's twigs
  c: { right: 216, top: 156, pitch: 7.5 },
};

/** his pages break after these columns (the four pages laid right to left as one sheet) */
const BREAKS = [4, 8, 11];
/** the writing's texture: px per mm of the sheet, and its mips */
const PX_MM = 10;
const MIPS = 5;
/** ink laid at the manuscript's full density (the painting's coarse units) */
const INK = 1.0;
/** the seal: its side (mm), how much 朱砂 a full impression lays, and its texture (px) */
const SEAL_MM = 8;
const SEAL_RED = 5.0;
/** 印泥: 朱砂 ground with oil and 艾绒, deeper than the dry pigment's wash (plan.ts PIGMENT_K) — K/S per channel for
 *  R∞ ≈ 0.46, 0.025, 0.022 (linear; a seal's red on paper, about sRGB 180 45 40 under a white light), and its scattering */
const SEAL_KS: [number, number, number, number] = [0.48, 28, 32, 1.5];
const SEAL_PX = 512;
/** the carved lines' width, over the side */
const SEAL_LINE = 0.078;
/** blank paper round the stone in the texture, a share of its side each way (so the coarse mips the painting reads
 *  at the seal's size on the screen, and the clamped edge, stay clear of the red) */
const SEAL_PAD = 0.08;

/** each glyph's window on the voice (writeTimes; film s). A reading without the date — the painted film's — has it put
 *  back unread as eight characters after the title, written in no time just after it: they hold nothing up after */
export function voiceTimes(film: Film, idx: CalliIndex): Map<number, [number, number]> {
  const al = film.cues.alignment;
  const dated = (al.lines ?? []).some((l) => l.role === 'date');
  const chars = dated ? al.chars : [...al.chars.slice(0, 5), ...Array.from({ length: 8 }, (_, k) => ({ start: -1e4 + k, line: -1 })), ...al.chars.slice(5)];
  return writeTimes({ chars }, idx, { offset: film.cues.audioStart, poem: YONGMEI });
}

/** what the painting needs this frame */
export interface InscriptionDraw {
  /** the writing (calligraphy.wgsl's channels), over `rect` on the screen (mm, y up; row 0 its top) */
  ink: GPUTexture;
  rect: Box;
  inkK: number;
  /** the seal's impression (a: its red), over `sealRect` on the screen; how much 朱砂 (0: not yet pressed), and how
   *  far the impression has spread (mip levels) */
  seal: GPUTexture;
  sealRect: Box;
  sealK: number;
  sealKS: [number, number, number, number];
  spread: number;
}

export class Inscription {
  readonly layout: InscriptionLayout;
  /** every glyph as set on the sheet in the morning, with its window (film s) */
  placed: CalliPlaced[] = [];
  /** the title as it is written large at the start; and when the sheet takes the morning's block instead (film s:
   *  while the sheet is out of the film) */
  opening: CalliPlaced[] = [];
  swapAt = 1e9;
  private shown: CalliPlaced[] | null = null;
  /** the ink's bounds on the sheet: the title's at the start, the whole block's in the morning */
  private inkBoxes: [Box, Box] = [{ x0: 0, y0: 0, w: 0, h: 0 }, { x0: 0, y0: 0, w: 0, h: 0 }];
  /** the seal's rectangle on the sheet, and when it is pressed (film s) */
  sealBox: Box = { x0: 0, y0: 0, w: SEAL_MM, h: SEAL_MM };
  sealAt = 1e9;
  private calli = new Calligraphy();
  private box!: Box;
  private ink!: GPUTexture;
  private seal!: GPUTexture;
  private ready = false;

  constructor(private gpu: Gpu, q: URLSearchParams) {
    const base = INSCRIPTION_LAYOUTS[q.get('ti') ?? 'b'] ?? INSCRIPTION_LAYOUTS.b;
    const num = (k: string, d: number) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
    this.layout = { right: num('tiR', base.right), top: num('tiT', base.top), pitch: num('tiP', base.pitch) };
  }

  async init() {
    await this.calli.init(this.gpu, YONGMEI.base);
    this.calli.look = { ...CALLI_LOOK.ink };
    this.seal = sealTexture(this.gpu.device);
  }

  /** the windows from the film's cues, the places from the layout (once) */
  setup(film: Film) {
    if (this.ready) return;
    this.ready = true;
    const c = (r: string, o = 0) => film.cues.t(r, o);
    const idx = this.calli.index;
    const byId = new Map(idx.glyphs.map((g) => [g.id, g]));
    const times = new Map<number, [number, number]>();
    // the title: with the voice (lines 0–1, 卜算子 咏梅; the voice's 0 is the film's audioStart); and the last line,
    // 她在丛中笑 (his columns 11–12), into its place in the sky as it is read — the lines before it were written as
    // they were read in the frame's corner (subtitles.ts)
    const voice = voiceTimes(film, idx);
    const lines = poemLines(idx, true, YONGMEI);
    for (const id of [...lines[0], ...lines[1], ...lines[lines.length - 1]]) times.set(id, voice.get(id)!);
    // the rest of the poem: a wave of columns from 笑's end, right to left toward it — a column every COL_EVERY s,
    // nearly all of them in flight at once (here the poem comes back onto the sky in one breath), each top to bottom at
    // ~0.12 s a glyph (the hand's own pace, the slow ones a little slower), its punctuation flicked on
    const T0 = c('笑', 0.45), COL_EVERY = 0.1;
    const cols = [3, 4, 5, 6, 7, 8, 9, 10];
    let end = T0;
    cols.forEach((col, k) => {
      let t = T0 + COL_EVERY * k;
      for (const g of idx.glyphs.filter((g) => g.col === col).sort((a, b) => a.id - b.id)) {
        const d = g.kind === 'glyph' ? 0.12 * Math.min(Math.max((g.duration ?? 0.55) / 0.55, 0.75), 1.35) : 0.05;
        times.set(g.id, [t, t + d]);
        t += d + 0.012;
      }
      end = Math.max(end, t);
    });
    // his date, last, small and quick, as he wrote it (unrecited); then the seal
    let t = end + 0.05;
    for (const g of idx.glyphs.filter((g) => g.col === 13).sort((a, b) => a.id - b.id)) {
      times.set(g.id, [t, t + 0.07]);
      t += 0.078;
    }
    this.sealAt = t + 0.25;
    const ids = idx.glyphs.map((g) => g.id).filter((id) => times.has(id));
    this.placed = this.calli.layoutPage({ glyphs: ids, times: ids.map((id) => times.get(id)!), ...this.layout, breaks: BREAKS });
    const title = ids.filter((id) => byId.get(id)!.col <= 2);
    this.opening = this.calli.layoutPage({ glyphs: title, times: title.map((id) => times.get(id)!), ...TITLE_OPEN, cols: [1, 2] });
    this.swapAt = c('她', -2.5);
    // the seal: pressed at the date's lower left — its top level with the date's foot less a little, its right edge just
    // left of the column (beside the foot, not floating up by the column's middle)
    const date = this.placed.filter((p) => byId.get(p.id)!.col === 13);
    const foot = date[date.length - 1].ink;
    const x1 = Math.min(...date.map((p) => p.ink[0])) - 0.5, y1 = foot[1] + 0.15 * SEAL_MM;
    // (the texture's rectangle: the stone and the blank round it)
    const T = SEAL_MM / (1 - 2 * SEAL_PAD), pad = SEAL_PAD * T;
    this.sealBox = { x0: x1 - SEAL_MM - pad, y0: y1 - SEAL_MM - pad, w: T, h: T };
    const bounds = (set: CalliPlaced[]): Box => {
      const x0 = Math.min(...set.map((p) => p.quad[0])), y0 = Math.min(...set.map((p) => p.quad[1]));
      return { x0, y0, w: Math.max(...set.map((p) => p.quad[2])) - x0, h: Math.max(...set.map((p) => p.quad[3])) - y0 };
    };
    this.inkBoxes = [bounds(this.opening), bounds(this.placed)];
    // the texture: both blocks' ink bounds with a margin
    const m = 2, both = [...this.placed, ...this.opening];
    const x0 = Math.min(...both.map((p) => p.quad[0])) - m, x1b = Math.max(...both.map((p) => p.quad[2])) + m;
    const y0 = Math.min(...both.map((p) => p.quad[1])) - m, y1b = Math.max(...both.map((p) => p.quad[3])) + m;
    this.box = { x0, y0, w: x1b - x0, h: y1b - y0 };
    const W = Math.round(this.box.w * PX_MM), H = Math.round(this.box.h * PX_MM);
    this.calli.setView([x0, y0, this.box.w, this.box.h], W, H);
    this.ink = this.gpu.device.createTexture({
      size: [W, H], format: 'rgba16float', mipLevelCount: MIPS, label: 'inscription',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    console.log(`inscription: ${this.placed.length} items, block x ${x0.toFixed(1)}–${x1b.toFixed(1)} y ${y0.toFixed(1)}–${y1b.toFixed(1)} mm; title ${times.get(1)![0].toFixed(2)}–${times.get(5)![1].toFixed(2)} s, poem ${T0.toFixed(2)}–${end.toFixed(2)}, date to ${t.toFixed(2)}, seal ${this.sealAt.toFixed(2)}`);
  }

  /** where on the sheet what is written at t lies (its ink's bounds) */
  inkBox(t: number): Box {
    return this.inkBoxes[t < this.swapAt ? 0 : 1];
  }

  /** the writing at t, where the sheet puts it on the screen (onScreen: a box of the sheet → the screen, or null) */
  draw(enc: GPUCommandEncoder, t: number, onScreen: (b: Box) => Box | null): InscriptionDraw | null {
    if (!this.ready || t < Math.min(...this.opening.map((p) => p.times[0])) - 0.1) return null;
    const rect = onScreen(this.box), sealRect = onScreen(this.sealBox);
    if (!rect || !sealRect) return null;
    const set = t < this.swapAt ? this.opening : this.placed;
    if (set !== this.shown) this.calli.setPlaced((this.shown = set));
    this.calli.render(enc, t);
    const tex = this.calli.texture;
    enc.copyTextureToTexture({ texture: tex }, { texture: this.ink }, [tex.width, tex.height]);
    generateMips(this.gpu.device, this.ink, enc);
    // the seal: pressed down over a few hundredths of a second, its 朱砂 spreading a little into the paper after
    const u = t - this.sealAt;
    const sealK = u <= 0 ? 0 : SEAL_RED * Math.min(1, u / 0.06);
    const spread = u <= 0 ? 0 : 0.35 * (1 - Math.exp(-u / 0.25));
    return { ink: this.ink, rect, inkK: INK, seal: this.seal, sealRect, sealK, sealKS: SEAL_KS, spread };
  }
}

// ---------------------------------------------------------------------------
// The seal: 白文 「报春」, two columns read right to left — 報 (㚔 beside 𠬝: 卩 over 又) on the right, 春 in its 说文
// form 萅 (艸 over 屯 over 日) on the left — 小篆 structures squared up the 汉印 / 缪篆 way, each character filling its
// half, a narrow red gutter between. Authored as strokes on the seal's own 0–1 square (x right, y down): straights and
// smooth curves of one even weight (~1/12 of the side), cut away (white on red), the ends a little rounded and the
// corners a little softened, as a knife leaves them. The red runs to the stone's edge, chipped in a couple of places
// and a little uneven; the paper's grain and the uneven pressure are the painting's (painting.wgsl), so they move with
// the paper.

type Pt = [number, number];
/** a smooth bend: from a through the corner c to b, sampled (a quadratic curve) */
const bend = (a: Pt, c: Pt, b: Pt, n = 8): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, s = 1 - t;
    return [s * s * a[0] + 2 * s * t * c[0] + t * t * b[0], s * s * a[1] + 2 * s * t * c[1] + t * t * b[1]];
  });

// 報 (centres x 0.49–0.90; the denser character takes a little more of the stone): 㚔 (x 0.49–0.64), squared as the 汉印 square it (幸) — its 竖 through all, 大 above as a short
// 横 over a long one, its two drops, 屰 below as two long 横; 𠬝 (x 0.725–0.90) — 卩 above (its back, its top,
// its front turned in at the foot) and 又 below, the hand: its 横 running round into the long sweep down-left, the
// short stroke crossing it to the right. A thin red line between the two parts, as in the 汉印.
const BAO: Pt[][] = [
  [[0.565, 0.09], [0.565, 0.91]],
  [[0.52, 0.1], [0.61, 0.1]],
  [[0.49, 0.27], [0.64, 0.27]],
  [[0.488, 0.375], [0.492, 0.465]],
  [[0.642, 0.375], [0.638, 0.465]],
  [[0.49, 0.585], [0.64, 0.585]],
  [[0.49, 0.76], [0.64, 0.76]],
  [[0.725, 0.09], [0.725, 0.49]],
  [[0.725, 0.11], [0.895, 0.11], [0.895, 0.37], [0.835, 0.37]],
  [[0.725, 0.6], ...bend([0.87, 0.6], [0.9, 0.8], [0.73, 0.89])],
  bend([0.77, 0.69], [0.84, 0.77], [0.9, 0.895]),
];
// 萅 (centres x 0.10–0.37): 艸 — the 横 and its two shoots; 屯 — the ground's 横 with the sprout's root (its left end
// dropping), the stem through it bending out to the right; 日 — a box and its middle 横.
const CHUN: Pt[][] = [
  [[0.1, 0.2], [0.37, 0.2]],
  [[0.17, 0.085], [0.17, 0.28]],
  [[0.3, 0.085], [0.3, 0.28]],
  [[0.1, 0.38], [0.37, 0.38]],
  [[0.1, 0.38], [0.1, 0.49]],
  [[0.235, 0.32], ...bend([0.235, 0.47], [0.235, 0.565], [0.37, 0.565])],
  [[0.11, 0.675], [0.36, 0.675], [0.36, 0.895], [0.11, 0.895], [0.11, 0.675]],
  [[0.11, 0.785], [0.36, 0.785]],
];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** the impression as a texture (a: the red), with mips (the painting spreads it by reading a little coarser) */
function sealTexture(d: GPUDevice): GPUTexture {
  const N = SEAL_PX, R = rng(1962);
  const cv = new OffscreenCanvas(N, N);
  const g = cv.getContext('2d')!;
  // (the stone drawn in the middle of the texture, the blank round it: SEAL_PAD)
  g.translate(SEAL_PAD * N, SEAL_PAD * N);
  g.scale(1 - 2 * SEAL_PAD, 1 - 2 * SEAL_PAD);
  const m = 0.015 * N; // the stone's edge from the texture's
  // the stone's face: a square with softened corners, its sides a little uneven
  g.fillStyle = '#fff';
  g.beginPath();
  const edge: Pt[] = [];
  const side = (a: Pt, b: Pt, n: number) => {
    for (let i = 0; i < n; i++) {
      const f = i / n, j = (R() - 0.5) * 0.006 * N;
      const nx = b[1] - a[1], ny = a[0] - b[0], l = Math.hypot(nx, ny);
      edge.push([a[0] + (b[0] - a[0]) * f + (nx / l) * j, a[1] + (b[1] - a[1]) * f + (ny / l) * j]);
    }
  };
  const k = 0.012 * N;
  side([m + k, m], [N - m - k, m], 30);
  side([N - m, m + k], [N - m, N - m - 0.03 * N], 30);
  edge.push([N - m - 0.025 * N, N - m]); // a corner knocked off
  side([N - m - 0.025 * N, N - m], [m + k, N - m], 30);
  side([m, N - m - k], [m, m + k], 30);
  edge.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  // two chips out of the edge (one on the top, one on the left), and a fleck or two of the red that did not take
  const chip = (x: number, y: number, r: number) => {
    g.beginPath();
    for (let i = 0; i <= 9; i++) {
      const a = (i / 9) * 2 * Math.PI, rr = r * (0.7 + 0.5 * R());
      g.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    }
    g.fill();
  };
  chip(0.62 * N, m, 0.032 * N);
  chip(m, 0.3 * N, 0.024 * N);
  chip(0.2 * N, 0.97 * N, 0.008 * N);
  chip(0.5 * N, 0.52 * N, 0.004 * N);
  // the characters cut away: one even weight, the knife's ends and corners softened
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of [...BAO, ...CHUN]) {
    g.lineWidth = SEAL_LINE * N * (0.95 + 0.1 * R());
    g.beginPath();
    s.forEach(([x, y], i) => (i ? g.lineTo(x * N, y * N) : g.moveTo(x * N, y * N)));
    g.stroke();
  }
  const tex = d.createTexture({
    size: [N, N], format: 'rgba8unorm', mipLevelCount: Math.floor(Math.log2(N)) - 2, label: 'seal',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  d.queue.copyExternalImageToTexture({ source: cv }, { texture: tex }, [N, N]);
  generateMips(d, tex);
  return tex;
}
