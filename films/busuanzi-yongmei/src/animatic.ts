// 卜算子·咏梅: the 2-D animatic. The hanging scroll seen through the moving frame of the one-take camera
// (camera.ts), drawn as a schematic to judge pacing against the reading before any painted shot exists:
// the cliff and its waterfall (water → ice → water), the broken bridge and Lu You's plum at its foot with
// its 81 falling petals, the plum on the top with the 81 petals of the 消寒图, the moon, the light running
// down the cliff and the flowers opening where it arrives. Everything reads the film's clocks
// (sequence.ts params and events), as the painted shots will.

import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import type { Gpu } from '@runzhi/engine/core/gpu';
import type { Film } from '@runzhi/engine/film/film';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { BRIDGE, cameraPath, type Framing } from './camera';
import { POEM } from './poem';

type G = OffscreenCanvasRenderingContext2D;
type RGB = [number, number, number];

const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const mix = (a: RGB, b: RGB, u: number): RGB => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// sky gradient (top, horizon) at sky = 0 dusk · 1 night · 2 sunrise · 3 morning. The film is ink on paper:
// night is a wash of ink and 花青 over the paper, never black, so the ink-dark dyed petals still read on it
const SKY: [RGB, RGB][] = [
  [[164, 162, 156], [206, 194, 174]],
  [[92, 102, 118], [118, 128, 142]],
  [[138, 148, 164], [238, 214, 180]],
  [[222, 224, 222], [240, 234, 222]],
];
const INK: RGB = [28, 28, 30];
const PAPER: RGB = [236, 230, 216];
const RED: RGB = [192, 38, 34];
// flower pigments: 胭脂 朱砂 藤黄 白粉 石青 (and 石绿 for the new leaves)
const FLOWER: RGB[] = [[176, 32, 64], [214, 64, 40], [232, 184, 40], [246, 242, 236], [64, 112, 176], [84, 150, 96]];

/** where each of the plum's 81 petals sits (16 flowers × 5 + the bud's one), in plum space (cliff heights) */
const PETALS: { x: number; y: number; r: number }[] = (() => {
  const out: { x: number; y: number; r: number }[] = [];
  for (let f = 0; f < 16; f++) {
    const u = f / 15;
    // flowers along the branch that leans out of the crack over the valley, plus a few on a twig
    const bx = 0.002 + u * 0.016 + (f % 3 === 1 ? 0.0012 : 0);
    const by = -0.0035 * u + 0.0022 * Math.sin(u * 7.0) + (f % 3 === 1 ? -0.0016 : f % 3 === 2 ? 0.0012 : 0);
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2 + f * 0.7;
      out.push({ x: bx + Math.cos(a) * 0.00055, y: by + Math.sin(a) * 0.00055, r: 0.00042 });
    }
  }
  out.push({ x: 0.0185, y: -0.0062, r: 0.00034 });
  return out;
})();

export class YongmeiAnimatic implements Scene {
  readonly id = 'yongmei-animatic';
  private gpu!: Gpu;
  private pipe!: GPURenderPipeline;
  private layer!: TextLayer;
  private sampler!: GPUSampler;
  private cam: ((t: number) => Framing) | null = null;
  private camFilm: Film | null = null;

  init(gpu: Gpu) {
    this.gpu = gpu;
    this.pipe = fullscreenPipeline(gpu.device, 'yongmei/animatic2d.wgsl', HDR_FORMAT);
    this.layer = new TextLayer(gpu.device, 1280, 720);
    this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  update() {}

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const film = f.film;
    if (this.camFilm !== film) {
      this.cam = cameraPath((r, o) => film.cues.t(r, o));
      this.camFilm = film;
    }
    const t = f.t;
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${t.toFixed(5)}|${f.width}`, (g, w, h) => this.draw(g, w, h, film, t));

    const bg = this.gpu.device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.layer.texture.createView() },
        { binding: 1, resource: this.sampler },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
  }

  private draw(g: G, W: number, H: number, film: Film, t: number) {
    const c = (r: string, o = 0) => film.cues.t(r, o);
    const P = (n: string) => film.p(n, t);
    const age = (id: string) => {
      const e = film.ev(id, t);
      return e.length ? e[e.length - 1].age : -1;
    };
    const cam = this.cam!(t);
    const k = H / cam.h; // pixels per cliff height
    const zoom = 1.32 / cam.h;
    const sx = (x: number) => W / 2 + (x - cam.x) * k;
    const sy = (y: number) => H / 2 + (y - cam.y) * k;
    const s = H / 1080; // UI scale

    const sky = P('sky');
    const si = Math.min(2, Math.floor(sky));
    const su = sky - si;
    const top = mix(SKY[si][0], SKY[si + 1][0], su), hor = mix(SKY[si][1], SKY[si + 1][1], su);
    // how far into the night wash the world is (dusk is already a little in it)
    const dark = sky < 1 ? 0.3 + 0.7 * sky : sky < 2 ? 1 - 0.8 * (sky - 1) : 0.2 - 0.2 * (sky - 2);
    const shade = (col: RGB, m = 1): RGB => mix([col[0] * m, col[1] * m, col[2] * m], [col[0] * 0.55 * m + 30, col[1] * 0.55 * m + 36, col[2] * 0.55 * m + 52], dark);

    // ---- sky (screen space, but the horizon sits at the cliff top)
    const grad = g.createLinearGradient(0, 0, 0, Math.max(1, sy(0.15)));
    grad.addColorStop(0, css(top));
    grad.addColorStop(1, css(hor));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // ---- moon: high in the south, setting behind the cliff top. In the wide shots a small disc in the sky;
    // in the close shots on the plum the long lens makes it a big disc behind the branch
    const moonU = P('moon');
    if (sky > 0.6 && t >= c('已') - 0.3) {
      const a = smooth(0.6, 1.0, sky) * (1 - P('clouds') * 0.85) * (1 - smooth(0.96, 1.0, moonU));
      const far = smooth(4, 12, zoom);
      const wx = sx(-0.5 + 0.56 * moonU), wy = sy(-0.17 + 0.16 * moonU * moonU), wr = Math.max(2, 0.03 * k);
      const fx = W * (0.3 + 0.4 * moonU), fy = H * (0.22 + 0.5 * moonU * moonU), fr = 0.17 * H;
      g.fillStyle = css(PAPER, a);
      g.beginPath();
      g.arc(wx + (fx - wx) * far, wy + (fy - wy) * far, wr + (fr - wr) * far, 0, Math.PI * 2);
      g.fill();
    }
    // the sun rises behind the camera: warm light from the east (left)
    if (sky > 1.6) {
      const a = smooth(1.6, 2.2, sky) * 0.35;
      const gr = g.createLinearGradient(0, 0, W * 0.6, 0);
      gr.addColorStop(0, `rgba(255,214,160,${a})`);
      gr.addColorStop(1, 'rgba(255,214,160,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    }
    // clouds
    const cl = P('clouds');
    if (cl > 0.01) {
      g.fillStyle = css(shade([120, 124, 130], 0.8), 0.55 * cl);
      for (let i = 0; i < 7; i++) {
        const y = -0.25 + i * 0.035, x = -1.2 + hash(i) * 0.6 + (t - c('迎春[到]>')) * 0.02 * (i % 2 ? 1 : -1);
        g.fillRect(sx(x), sy(y), 1.9 * k, 0.035 * k);
      }
    }

    // ---- the valley's sides
    for (const side of [-1, 1]) {
      g.fillStyle = css(shade([132, 130, 124]));
      g.beginPath();
      g.moveTo(sx(side * 0.3), sy(0.25));
      for (let i = 0; i <= 12; i++) {
        const u = i / 12;
        g.lineTo(sx(side * (0.3 + u * 0.95)), sy(0.25 + 0.3 * u + 0.05 * Math.sin(u * 9 + side)));
      }
      g.lineTo(sx(side * 1.4), sy(1.2));
      g.lineTo(sx(side * 0.3), sy(1.2));
      g.fill();
    }

    // ---- the cliff
    g.fillStyle = css(shade([62, 62, 64]));
    g.beginPath();
    g.moveTo(sx(-0.3), sy(1.02));
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      g.lineTo(sx(-0.3 + 0.03 * Math.sin(u * 13) + 0.02 * hash(i)), sy(1.02 - u * 1.02));
    }
    g.lineTo(sx(0.3), sy(0.0));
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      g.lineTo(sx(0.3 + 0.03 * Math.sin(u * 11 + 1) + 0.02 * hash(i + 40)), sy(u * 1.02));
    }
    g.fill();

    // ---- sunlight on the cliff: everything above the light edge is lit
    const light = P('light');
    if (light > -0.04) {
      const ly = sy(light);
      const gr = g.createLinearGradient(0, ly - 0.03 * k, 0, ly + 0.01 * k);
      gr.addColorStop(0, 'rgba(255,226,180,0.30)');
      gr.addColorStop(1, 'rgba(255,226,180,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, ly + 0.01 * k);
    }

    // ---- the waterfall: water → ice (飞雪迎春到) → water again where the light has reached
    const ice = P('ice');
    for (let i = 0; i < 40; i++) {
      const y0 = 0.01 + (i / 40) * 0.99, y1 = y0 + 0.99 / 40;
      const thaw = light > y0 ? smooth(0, 0.8, (light - y0) * 3) : 0;
      const ic = ice * (1 - thaw);
      const water = shade([170, 188, 198]), iceC = mix(PAPER, [214, 226, 236], 0.4 * dark);
      g.fillStyle = css(mix(water, iceC, ic));
      const wob = (1 - ic) * 0.006 * Math.sin(i * 1.7 - t * 9);
      g.fillRect(sx(-0.045 + wob), sy(y0), 0.09 * k, (y1 - y0) * k + 1);
      if (ic < 0.5) {
        // falling streaks
        g.fillStyle = css([255, 255, 255], 0.35 * (1 - ic * 2));
        const ph = (t * 1.6 + hash(i)) % 1;
        g.fillRect(sx(-0.03 + 0.06 * hash(i + 3)), sy(y0 + ph * (y1 - y0)), 0.004 * k, 0.012 * k);
      } else {
        g.fillStyle = css(mix([196, 214, 226], [150, 170, 190], dark), 0.7);
        g.fillRect(sx(-0.04 + 0.08 * hash(i + 7)), sy(y0), 0.003 * k, (y1 - y0) * k + 1);
      }
    }

    // ---- the stream and the broken bridge at the foot; Lu You's old plum
    g.fillStyle = css(shade([160, 170, 174]));
    g.fillRect(sx(-1.4), sy(1.0), 2.8 * k, 0.08 * k);
    g.fillStyle = css(shade([96, 94, 90]));
    g.fillRect(sx(-0.2), sy(0.965), 0.05 * k, 0.04 * k);
    g.fillRect(sx(-0.1), sy(0.965), 0.05 * k, 0.04 * k);
    g.fillRect(sx(-0.2), sy(0.957), 0.06 * k, 0.01 * k);
    g.fillRect(sx(-0.08), sy(0.957), 0.03 * k, 0.01 * k);
    // the old plum: a crooked trunk by the bridge
    g.strokeStyle = css(shade(INK, 1));
    g.lineWidth = Math.max(1, 0.006 * k);
    g.beginPath();
    g.moveTo(sx(-0.26), sy(0.998));
    g.quadraticCurveTo(sx(-0.29), sy(0.96), sx(-0.25), sy(0.93));
    g.quadraticCurveTo(sx(-0.22), sy(0.91), sx(-0.2), sy(0.915));
    g.stroke();

    // its 81 petals fall between the title and 反: into the stream, then downstream
    const fall0 = c('卜', -0.5), fall1 = c('反!');
    for (let i = 0; i < 81; i++) {
      const tr = fall0 + (fall1 - fall0) * (i / 80) + (hash(i) - 0.5) * 0.25;
      const a = t - tr;
      let x = -0.23 + 0.03 * (hash(i + 9) - 0.5), y = 0.918 + 0.01 * hash(i + 5);
      let fade = 1;
      if (a > 0) {
        const fallT = 1.6 + hash(i + 2) * 0.8;
        const u = Math.min(1, a / fallT);
        y = y + (1.003 + 0.02 * hash(i + 4) - y) * u * u;
        x += 0.012 * Math.sin(a * 5 + i) + 0.01 * u;
        // then downstream with the current, out of the frame
        if (a > fallT) x += (a - fallT) * (0.035 + 0.02 * hash(i + 6));
        fade = 1 - smooth(fallT + 3, fallT + 6, a);
      }
      if (fade <= 0) continue;
      g.fillStyle = css(mix(PAPER, [210, 212, 214], dark), 0.95 * fade);
      g.beginPath();
      g.arc(sx(x), sy(y), Math.max(1, 0.0028 * k), 0, Math.PI * 2);
      g.fill();
    }

    // ---- the flowers that open where the light arrives (待到山花烂漫时)
    if (light > 0.02) {
      const sway = age('smile') >= 0 ? Math.sin(age('smile') * 6) * Math.exp(-age('smile') * 1.2) * 0.004 : 0;
      for (let i = 0; i < 600; i++) {
        const side = hash(i) < 0.5 ? -1 : 1;
        const fy = 0.08 + 0.95 * hash(i + 1);
        const fx = side * (0.27 + 0.6 * hash(i + 2) * (0.4 + fy));
        const open = smooth(0, 0.06, light - fy);
        if (open <= 0) continue;
        g.fillStyle = css(FLOWER[(hash(i + 3) * FLOWER.length) | 0], 0.9 * open);
        g.beginPath();
        g.arc(sx(fx + sway * (1 - fy)), sy(fy), Math.max(1, 0.006 * k * open), 0, Math.PI * 2);
        g.fill();
      }
    }

    // ---- the plum on the top: a branch out of the crack over the valley; the 消寒图's 81 petals
    const spring = age('spring');
    const bend = spring >= 0 ? Math.sin(spring * 18) * Math.exp(-spring * 4) * 0.12 : 0;
    const px = 0, py = 0;
    const cos = Math.cos(bend), sin = Math.sin(bend);
    const pl = (x: number, y: number): [number, number] => [sx(px + x * cos - y * sin), sy(py + x * sin + y * cos)];
    g.strokeStyle = css(shade(INK, 1));
    g.lineWidth = Math.max(1, 0.0011 * k);
    g.beginPath();
    g.moveTo(...pl(-0.004, 0.003));
    g.quadraticCurveTo(...pl(0.006, -0.001), ...pl(0.019, -0.006));
    g.stroke();
    const days = P('days');
    const red = age('sunrise') >= 0 ? smooth(0, 0.6, age('sunrise')) : 0; // the cones wake fast
    PETALS.forEach((p, i) => {
      const dyed = clamp01(days - i);
      const [x, y] = pl(p.x, p.y);
      const r = Math.max(0.6, p.r * k);
      const dyedC = mix(INK, RED, red);
      g.fillStyle = css(mix(mix(PAPER, [214, 218, 224], dark), dyedC, dyed));
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css(shade(INK, 1), 0.8);
      g.lineWidth = Math.max(0.5, r * 0.15);
      g.stroke();
    });
    // the drop of meltwater
    const drop = age('drop');
    if (drop >= 0 && drop < 1.2) {
      const [x, y] = pl(0.012, -0.002);
      g.fillStyle = 'rgba(255,250,235,0.95)';
      g.beginPath();
      g.arc(x, y + 0.5 * 9.8 * drop * drop * 0.0025 * k, Math.max(1.5, 0.0004 * k), 0, Math.PI * 2);
      g.fill();
    }

    // ---- weather (screen space)
    const rain = P('rain');
    if (rain > 0.01) {
      g.strokeStyle = css(sky < 0.5 ? [60, 64, 70] : [180, 190, 200], 0.35 * rain);
      g.lineWidth = 1.2 * s;
      g.beginPath();
      for (let i = 0; i < 180; i++) {
        const x = (hash(i) * 1.3 - 0.15 + t * 0.35) % 1.15;
        const y = (hash(i + 500) + t * 1.9) % 1.1;
        g.moveTo(x * W, y * H);
        g.lineTo(x * W - 0.012 * W, y * H + 0.05 * H);
      }
      g.stroke();
    }
    const gust = P('gust');
    if (gust > 0.01) {
      const year = P('year');
      const col: RGB = year < 0.3 ? [244, 226, 228] : year < 0.6 ? [96, 140, 80] : year < 0.8 ? (Math.floor(t * 7) % 2 ? [190, 70, 40] : [214, 170, 50]) : [246, 248, 252];
      for (let i = 0; i < 160; i++) {
        const ph = (hash(i) + t * (0.35 + 0.3 * hash(i + 1))) % 1;
        const x = (hash(i + 2) + ph * 0.8) % 1.1, y = 1.05 - ph * 1.2 + 0.08 * Math.sin(t * 3 + i);
        g.fillStyle = css(col, 0.85 * gust);
        g.fillRect(x * W, y * H, (year < 0.8 ? 7 : 4) * s, (year < 0.8 ? 4 : 4) * s);
      }
    }
    const snow = P('snow');
    if (snow > 0.01) {
      g.fillStyle = `rgba(246,248,252,${0.8 * snow})`;
      for (let i = 0; i < 220; i++) {
        const x = (hash(i + 900) + 0.03 * Math.sin(t + i)) % 1;
        const y = (hash(i + 1300) + t * (0.12 + 0.08 * hash(i))) % 1;
        g.fillRect(x * W, y * H, 3 * s, 3 * s);
      }
    }

    // ---- the inscription and the seal
    const insc = film.shots.find((x) => x.id === 'inscription')!;
    if (t >= insc.from) {
      const n = POEM.lines.length;
      const u = clamp01((t - insc.from) / (insc.to - insc.from));
      g.fillStyle = css(sky > 2.5 ? [30, 30, 32] : [230, 230, 220], 0.9);
      g.font = `${30 * s}px "Songti SC", "STSong", serif`;
      for (let i = 0; i < n; i++) {
        const shown = POEM.lines[i].slice(0, Math.floor(clamp01(u * n - i) * POEM.lines[i].length + 0.0001));
        [...shown].forEach((ch, j) => g.fillText(ch, W * 0.9 - i * 38 * s, H * 0.12 + j * 36 * s));
      }
    }
    const seal = film.shots.find((x) => x.id === 'seal')!;
    if (t >= seal.from) {
      const a = smooth(seal.from, seal.from + 0.3, t);
      g.fillStyle = css(RED, a);
      g.fillRect(W * 0.9 - 8 * 38 * s, H * 0.12 + 7 * 36 * s, 34 * s, 34 * s);
      const black = smooth(seal.to - 1.2, seal.to, t);
      g.fillStyle = `rgba(0,0,0,${black})`;
      g.fillRect(0, 0, W, H);
    }

    // ---- HUD: shot, caption, the line being read, the days, the scroll with the camera's frame
    const shot = film.shotAt(t) ?? film.shots[film.shots.length - 1];
    const idx = film.shots.indexOf(shot) + 1;
    g.fillStyle = 'rgba(0,0,0,0.78)';
    g.fillRect(0, H - 74 * s, W, 74 * s);
    g.fillStyle = 'rgba(240,236,226,0.95)';
    g.font = `${20 * s}px "PingFang SC", sans-serif`;
    g.fillText(`${idx} · ${shot.label}`, 22 * s, H - 46 * s);
    g.fillStyle = 'rgba(220,214,200,0.85)';
    g.font = `${15 * s}px "PingFang SC", sans-serif`;
    g.fillText(shot.caption, 22 * s, H - 18 * s, W - 44 * s);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = `${13 * s}px ui-monospace, Menlo, monospace`;
    g.fillText(`动态分镜 · 卜算子·咏梅   ${t.toFixed(2)} s   九九 ${Math.floor(film.p('days', t))}/81   ×${zoom.toFixed(1)}`, 22 * s, 28 * s);
    const last = film.cues.lastOnset(t);
    const lc = last >= 0 ? film.cues.chars[last] : null;
    if (lc && t < film.cues.lines[lc.line].end + 1.2) {
      const shown = film.cues.lines[lc.line].text.slice(0, lc.col + 1);
      g.font = `${44 * s}px "Songti SC", "STSong", serif`;
      g.textAlign = 'right';
      g.fillStyle = 'rgba(200,40,30,0.92)';
      g.fillText(shown, W - 64 * s, 70 * s);
      g.textAlign = 'left';
    }
    // mini-map: the scroll (−0.6 … 1.1 in y) on the right edge, the camera's frame on it
    const mx = W - 34 * s, mh = H - 200 * s, m0 = 100 * s;
    const my = (y: number) => m0 + ((y + 0.6) / 1.7) * mh;
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(mx, m0, 14 * s, mh);
    g.strokeStyle = 'rgba(255,90,60,0.95)';
    g.lineWidth = 2 * s;
    g.strokeRect(mx - 3 * s, my(cam.y - cam.h / 2), 20 * s, Math.max(2 * s, (cam.h / 1.7) * mh));
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(mx - 6 * s, my(0) - 1, 26 * s, 2);
    g.fillRect(mx - 6 * s, my(BRIDGE.y) - 1, 26 * s, 2);
  }
}
