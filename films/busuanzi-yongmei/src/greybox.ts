// 卜算子·咏梅: the 3-D greybox animatic. The whole take through the world of world.ts with the camera of
// camera3d.ts, ray-marched (yongmei/greybox.wgsl), to judge viewpoints, depth and pacing against the reading
// before any painted shot exists. The sun and the full moon stand where the film's clock puts them (sky.ts) and
// light the world through an eye that loses colour at night. Weather, Lu You's falling petals, the snow shaken
// off on 俏 and the drop are particles in the world, drawn with the overlay: the HUD, a plan and a section of the
// valley with the camera on them, and a close plan of the plum when the camera is near it.
//
// ?animatic=2d brings back the 2-D animatic. ?hud=0: the picture alone. ?poses=t,x,y,z,yaw,pitch,roll,fov_…: frame i
// (film time i) shows the world at t from that camera, to try compositions side by side.

import type { Gpu } from '@runzhi/engine/core/gpu';
import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import type { Film } from '@runzhi/engine/film/film';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { camOf, filmCamera3d, WIDE, type Cam } from './camera3d';
import { POEM } from './poem';
import { FPS } from './sequence';
import { clockText, skyNow, type SkyNow } from './sky';
import {
  add,
  azAltOf,
  BRIDGE,
  buildLuYou,
  buildPlum,
  dirOf,
  dot,
  faceZ,
  floorY,
  heroPetal,
  len,
  LY_ROOT,
  MAT,
  packTrees,
  PLUM_LEAN,
  PLUM_ROOT,
  scale,
  streamX,
  sub,
  topY,
  wallTop,
  wallX,
  waterY,
  type PlumBuilt,
  type V3,
} from './world';

type G = OffscreenCanvasRenderingContext2D;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const mod = (a: number, b: number) => ((a % b) + b) % b;

const UNIFORM_VEC4 = 22;

export class YongmeiGreybox implements Scene {
  readonly id = 'yongmei-greybox';
  private gpu!: Gpu;
  private pipe!: GPURenderPipeline;
  private layer!: TextLayer;
  private sampler!: GPUSampler;
  private ubuf!: GPUBuffer;
  private dyeBuf!: GPUBuffer;
  private bufs!: { caps: GPUBuffer; discs: GPUBuffer; clus: GPUBuffer };
  private trees!: ReturnType<typeof packTrees>['trees'];
  private plum!: PlumBuilt;
  private lyCentre!: V3;
  private lyFlowers: V3[] = [];
  private cam: ((t: number) => Cam) | null = null;
  private camFilm: Film | null = null;
  /** the take's path, every 0.1 s, for the plan and the section */
  private path: V3[] = [];
  private readonly u = new Float32Array(UNIFORM_VEC4 * 4);
  private readonly opts = (() => {
    const q = new URLSearchParams(location.search);
    const poses = (q.get('poses') ?? '').split('_').filter(Boolean).map((p) => p.split(',').map(Number));
    return { hud: q.get('hud') !== '0', poses };
  })();
  private readonly dye = new Float32Array(84);

  init(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    this.pipe = fullscreenPipeline(d, 'yongmei/greybox.wgsl', HDR_FORMAT);
    this.layer = new TextLayer(d, 1280, 720);
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.plum = buildPlum();
    const ly = buildLuYou();
    this.lyCentre = ly.centre;
    this.lyFlowers = ly.flowers;
    const packed = packTrees([
      { tree: this.plum, cell: 0.45, wood: MAT.wood },
      { tree: ly, cell: 1.0, wood: MAT.lyWood },
    ]);
    this.trees = packed.trees;
    const store = (a: Float32Array, label: string) => {
      const b = d.createBuffer({ size: Math.max(16, a.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label });
      d.queue.writeBuffer(b, 0, a);
      return b;
    };
    this.bufs = { caps: store(packed.caps, 'greybox-caps'), discs: store(packed.discs, 'greybox-discs'), clus: store(packed.clusters, 'greybox-clusters') };
    this.ubuf = d.createBuffer({ size: this.u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'greybox-u' });
    this.dyeBuf = d.createBuffer({ size: this.dye.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'greybox-dye' });
  }

  update() {}

  private skyAt(film: Film, t: number): SkyNow {
    return skyNow(film.p('clock', t, 17));
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const film = f.film;
    const c = (r: string, o = 0) => film.cues.t(r, o);
    const hit = (r: string) => c(`${r}!`, -1 / FPS);
    if (this.camFilm !== film) {
      this.cam = filmCamera3d(c, hit, { plum: this.plum.centre, ly: this.lyCentre }, (t) => this.skyAt(film, t), film.duration);
      this.camFilm = film;
      this.path = [];
      for (let ti = 0; ti <= film.duration; ti += 0.1) this.path.push(this.cam(ti).pos);
    }
    let t = f.t;
    let cam = this.cam!(t);
    const pose = this.opts.poses[Math.round(f.t)];
    if (pose) {
      t = pose[0];
      cam = camOf({ pos: [pose[1], pose[2], pose[3]], yaw: pose[4], pitch: pose[5], roll: pose[6], fov: pose[7] });
    }
    const P = (n: string) => film.p(n, t);
    const sky = this.skyAt(film, t);

    // ---- the eye: exposure follows the light nearly all the way down (the night is a wash over the paper, never
    // black), colour goes between half a lux and 40 lux
    const E = Math.max(sky.globalLux, 1e-5);
    const k = 0.55 / Math.pow(E, 0.97);
    const chroma = smooth(Math.log10(0.6), Math.log10(40), Math.log10(E));
    const rain = P('rain'), clouds = P('clouds'), snowFall = P('snow');
    const overcast = Math.max(rain, clouds, 0.8 * snowFall);
    const greyed = sky.skyRGB.map((v) => v + (1 - v) * 0.5 * overcast) as [number, number, number];
    const glowAmt = 2.2 * smooth(-12, -2, sky.sunAlt) * (1 - smooth(4, 14, sky.sunAlt)) * (1 - overcast);
    const snowCover = smooth(c('雪'), c('迎春[到]'), t);
    const spring = hit('枝[俏]');
    const sAge = t - spring;
    const sag = sAge < 0 ? -0.06 * snowCover : -0.06 * Math.exp(-sAge / 0.4) * Math.cos((2 * Math.PI * sAge) / 0.45);
    const smileAge = t - hit('笑');
    const sway = 0.006 * Math.sin(1.3 * t) + (smileAge > 0 ? 0.05 * Math.exp(-smileAge / 0.8) * Math.sin((2 * Math.PI * smileAge) / 0.9) : 0);
    const days = P('days');

    const sunDir = dirOf(sky.sunAz, sky.sunAlt), moonDir = dirOf(sky.moonAz, sky.moonAlt);
    const tv = Math.tan((cam.fov * Math.PI) / 360);
    const u = this.u;
    const set = (i: number, x: number, y: number, z: number, w: number) => u.set([x, y, z, w], i * 4);
    const set3 = (i: number, v: readonly number[], w: number) => set(i, v[0], v[1], v[2], w);
    set3(0, cam.pos, tv);
    set3(1, cam.f, f.width / f.height);
    set3(2, cam.r, t);
    set3(3, cam.u, (2 * tv) / f.height);
    set3(4, sunDir, sky.sunAlt > -1.2 ? sky.sunLux * k * (1 - overcast) : 0);
    set3(5, moonDir, sky.moonAlt > 0 ? sky.moonLux * k : 0);
    set3(6, sky.sunRGB, sky.sunAlt);
    set3(7, sky.moonRGB, sky.moonAlt);
    set3(8, greyed, chroma);
    const L = sky.skyLux * k;
    // haze: clear air at night and in the morning (visibility ~10 km), thick in the rain and the storm
    set3(9, greyed.map((v) => v * L * 0.8), 1 / 3500 + overcast * (1 / 700));
    set3(10, greyed.map((v) => v * L * 1.3), L);
    set3(11, [1.0 * L * glowAmt, 0.5 * L * glowAmt, 0.26 * L * glowAmt], clouds);
    set(12, P('ice'), snowCover, snowCover * (1 - smooth(spring, spring + 0.25, t)), P('light'));
    set(13, smooth(c('待'), c('烂'), t), sag, sway, 1 - clouds);
    set3(14, this.trees[0].bound, this.trees[0].bound[3]);
    set3(15, this.trees[1].bound, this.trees[1].bound[3]);
    set(16, this.trees[0].first, this.trees[0].count, this.trees[1].first, this.trees[1].count);
    set3(17, PLUM_ROOT, days);
    set3(18, PLUM_LEAN, 0);
    set(19, f.width, f.height, f.jitter[0], f.jitter[1]);
    set3(20, BRIDGE, 0);
    set(21, rain, overcast, P('mist'), P('mistH'));
    const dq = this.gpu.device.queue;
    dq.writeBuffer(this.ubuf, 0, u);
    for (let i = 0; i < 81; i++) this.dye[i] = clamp01(days - i);
    dq.writeBuffer(this.dyeBuf, 0, this.dye);

    this.layer.resize(f.width, f.height);
    this.layer.draw(`${f.t.toFixed(5)}|${t.toFixed(5)}|${f.width}`, (g, w, h) => this.draw(g, w, h, film, t, cam, sky, E));

    const bg = this.gpu.device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubuf } },
        { binding: 1, resource: { buffer: this.bufs.caps } },
        { binding: 2, resource: { buffer: this.bufs.discs } },
        { binding: 3, resource: { buffer: this.bufs.clus } },
        { binding: 4, resource: { buffer: this.dyeBuf } },
        { binding: 5, resource: this.layer.texture.createView() },
        { binding: 6, resource: this.sampler },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
  }

  // ------------------------------------------------------------------------------------------- the overlay

  private draw(g: G, W: number, H: number, film: Film, t: number, cam: Cam, sky: SkyNow, E: number) {
    const c = (r: string, o = 0) => film.cues.t(r, o);
    const hit = (r: string) => c(`${r}!`, -1 / FPS);
    const P = (n: string) => film.p(n, t);
    const s = H / 1080;
    const tv = Math.tan((cam.fov * Math.PI) / 360);
    /** screen position (px), pixels per metre and depth of a world point, or null behind the camera */
    const proj = (p: V3): [number, number, number, number] | null => {
      const q = sub(p, cam.pos);
      const z = dot(q, cam.f);
      if (z < 0.05) return null;
      const ppm = H / 2 / (z * tv);
      return [W / 2 + dot(q, cam.r) * ppm, H / 2 - dot(q, cam.u) * ppm, ppm, z];
    };
    /** world particles that wrap in a box of side B around the camera (fixed in the world, so they parallax) */
    const around = (i: number, B: number, vel: V3, salt: number): V3 => {
      const o: V3 = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const lo = cam.pos[a] - B / 2;
        o[a] = lo + mod(hash(i * 3 + a + salt) * B * 7 + vel[a] * t - lo, B);
      }
      return o;
    };
    const night = 1 - smooth(Math.log10(0.6), Math.log10(40), Math.log10(E));

    // ---- rain: streaks, slanting with the wind
    const rain = P('rain');
    if (rain > 0.01) {
      const vel: V3 = [1.5, -9, -1.2];
      g.strokeStyle = night > 0.5 ? `rgba(150,160,175,${0.3 * rain})` : `rgba(200,205,212,${0.4 * rain})`;
      g.beginPath();
      for (let i = 0; i < 700; i++) {
        const p = around(i, 26, vel, 11);
        const a = proj(p), b = proj(add(p, scale(vel, 0.02)));
        if (!a || !b || a[3] < 2.5) continue;
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
      }
      g.lineWidth = 1.1 * s;
      g.stroke();
    }
    // ---- the gust that carries the year: petals → leaves → autumn → snow, blowing down the valley and up
    const gust = P('gust');
    if (gust > 0.01) {
      const year = P('year');
      for (let i = 0; i < 420; i++) {
        const p = around(i, 50, [1.5, 3, 9], 37);
        const a = proj(p);
        if (!a || a[3] < 1.5) continue;
        const col =
          year < 0.3 ? '244,226,230' : year < 0.6 ? '96,140,80' : year < 0.8 ? (i % 2 ? '190,70,40' : '214,170,50') : '246,248,252';
        const r = Math.min(9 * s, Math.max(0.8 * s, 0.025 * a[2] * (0.6 + 0.4 * Math.sin(t * 9 + i))));
        g.fillStyle = `rgba(${col},${0.85 * gust})`;
        g.fillRect(a[0] - r, a[1] - r * 0.6, 2 * r, 1.2 * r);
      }
    }
    // ---- falling snow
    const snow = P('snow');
    if (snow > 0.01) {
      g.fillStyle = `rgba(246,248,252,${0.85 * snow})`;
      for (let i = 0; i < 900; i++) {
        const p = around(i, 32, [0.5, -1.1, 0.4], 71);
        p[0] += 0.3 * Math.sin(t * 1.3 + i);
        const a = proj(p);
        if (!a || a[3] < 1) continue;
        const r = Math.min(5 * s, Math.max(0.7 * s, 0.012 * a[2]));
        g.fillRect(a[0] - r, a[1] - r, 2 * r, 2 * r);
      }
    }
    // ---- Lu You's petals: off the old tree from 读, into the stream (and away down it) or into the mud
    const r0 = c('读'), r1 = c('词>', 1.5);
    if (t > r0 && t < c('风', 2)) {
      for (let i = 0; i < 60; i++) {
        const tr = r0 + (r1 - r0) * ((i + 0.5 * hash(i + 400)) / 60);
        if (t < tr) continue;
        const a = t - tr;
        const p0 = this.lyFlowers[Math.floor(hash(i) * this.lyFlowers.length)];
        // fall at 0.8 m/s, drifting towards the stream and swaying
        const fallT = Math.max(0.1, (p0[1] - waterY(p0[2]) - 0.2) / 0.8);
        const af = Math.min(a, fallT);
        let p: V3 = [p0[0] + 0.55 * af + 0.25 * Math.sin(af * 3 + i), p0[1] - 0.8 * af, p0[2] + 0.2 * af + 0.2 * Math.cos(af * 2.3 + i)];
        const inStream = Math.abs(p[0] - streamX(p[2])) < 4.5;
        let alpha = 0.9;
        if (a > fallT) {
          const after = a - fallT;
          if (inStream) {
            const z = p[2] + 0.55 * after;
            p = [streamX(z) + (p[0] - streamX(p[2])) * 0.8, waterY(z) + 0.02, z];
          } else {
            p = [p[0], Math.max(floorY(p[0], p[2]), waterY(p[2])) + 0.02, p[2]];
            alpha = 0.9 * (1 - smooth(0, 2.5, after)); // 零落成泥碾作尘
          }
        }
        const q = proj(p);
        if (!q) continue;
        const r = Math.max(0.8 * s, 0.012 * q[2]);
        g.fillStyle = `rgba(242,226,230,${alpha})`;
        g.beginPath();
        g.ellipse(q[0], q[1], r, r * 0.6, i + t * 2, 0, Math.PI * 2);
        g.fill();
      }
      // the one the camera follows (drawn large, and ringed while it falls, so it can be followed in the greybox)
      const q = proj(heroPetal(t, r0, hit('反')));
      if (q) {
        const r = Math.max(2 * s, 0.03 * q[2]);
        g.fillStyle = 'rgba(250,236,240,0.98)';
        g.beginPath();
        g.ellipse(q[0], q[1], r, r * 0.6, t * 2, 0, Math.PI * 2);
        g.fill();
        if (t < hit('反') + 0.5) {
          g.strokeStyle = 'rgba(255,220,80,0.7)';
          g.lineWidth = 1.2 * s;
          g.beginPath();
          g.arc(q[0], q[1], r + 7 * s, 0, Math.PI * 2);
          g.stroke();
        }
      }
    }
    // ---- 俏: the branch springs and throws its snow
    if (t > hit('枝[俏]') && t < hit('枝[俏]') + 3) {
      const a = t - hit('枝[俏]');
      const tau = 0.25;
      const vt: V3 = [0.25, -0.7, 0.3];
      g.fillStyle = `rgba(248,250,252,${0.9 * (1 - smooth(1.5, 3, a))})`;
      for (let i = 0; i < 220; i++) {
        const at = this.plum.calendar[i % this.plum.calendar.length];
        const p0 = add(at, [(hash(i + 7) - 0.5) * 0.5, (hash(i + 8) - 0.2) * 0.25, (hash(i + 9) - 0.5) * 0.5]);
        const v0: V3 = [(hash(i + 10) - 0.5) * 0.8, 0.5 + 0.9 * hash(i + 11), (hash(i + 12) - 0.5) * 0.8];
        const e = tau * (1 - Math.exp(-a / tau));
        const p: V3 = [0, 1, 2].map((k) => p0[k] + vt[k] * a + (v0[k] - vt[k]) * e) as V3;
        const q = proj(p);
        if (!q) continue;
        const r = Math.max(0.6 * s, (0.003 + 0.004 * hash(i + 13)) * q[2]);
        g.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
      }
    }
    // ---- the drop of meltwater from the tip
    const dropT = c('报>', 0.6);
    if (t > dropT && t < dropT + 1.4) {
      const a = t - dropT;
      const q = proj(add(this.plum.tip, [0, -0.012 - 4.9 * a * a, 0]));
      if (q) {
        const r = Math.max(1.5 * s, 0.004 * q[2]);
        g.fillStyle = 'rgba(255,250,235,0.95)';
        g.beginPath();
        g.arc(q[0], q[1], r, 0, Math.PI * 2);
        g.fill();
      }
    }

    // ---- the inscription and the seal
    const insc = film.shots.find((x) => x.id === 'inscription')!;
    if (t >= insc.from) {
      const n = POEM.lines.length;
      const uu = clamp01((t - insc.from) / (insc.to - insc.from));
      g.fillStyle = 'rgba(30,30,32,0.9)';
      g.font = `${30 * s}px "Songti SC", "STSong", serif`;
      for (let i = 0; i < n; i++) {
        const shown = POEM.lines[i].slice(0, Math.floor(clamp01(uu * n - i) * POEM.lines[i].length + 0.0001));
        [...shown].forEach((ch, j) => g.fillText(ch, W * 0.62 - i * 38 * s, H * 0.1 + j * 36 * s));
      }
    }
    const seal = film.shots.find((x) => x.id === 'seal')!;
    if (t >= seal.from) {
      g.fillStyle = `rgba(192,38,34,${smooth(seal.from, seal.from + 0.3, t)})`;
      g.fillRect(W * 0.62 - 8 * 38 * s, H * 0.1 + 7 * 36 * s, 34 * s, 34 * s);
      g.fillStyle = `rgba(0,0,0,${smooth(seal.to - 1.2, seal.to, t)})`;
      g.fillRect(0, 0, W, H);
    }

    if (this.opts.hud) this.hud(g, W, H, film, t, cam, sky, E);
  }

  private hud(g: G, W: number, H: number, film: Film, t: number, cam: Cam, sky: SkyNow, E: number) {
    const s = H / 1080;
    const shot = film.shotAt(t) ?? film.shots[film.shots.length - 1];
    const idx = film.shots.indexOf(shot) + 1;
    const dPlum = len(sub(cam.pos, this.plum.centre));
    const dWide = len(sub(WIDE.pos, this.plum.centre));
    const zoom = (dWide / dPlum) * (Math.tan((WIDE.fov * Math.PI) / 360) / Math.tan((cam.fov * Math.PI) / 360));

    // caption band
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(0, H - 74 * s, W, 74 * s);
    g.fillStyle = 'rgba(240,236,226,0.95)';
    g.font = `${20 * s}px "PingFang SC", sans-serif`;
    g.fillText(`${idx} · ${shot.label}`, 22 * s, H - 46 * s);
    g.fillStyle = 'rgba(220,214,200,0.85)';
    g.font = `${15 * s}px "PingFang SC", sans-serif`;
    g.fillText(shot.caption, 22 * s, H - 18 * s, W - 44 * s);
    // numbers
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(12 * s, 10 * s, 640 * s, 86 * s);
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.font = `${14 * s}px ui-monospace, Menlo, monospace`;
    const lux = E >= 10 ? E.toFixed(0) : E >= 0.1 ? E.toFixed(2) : E.toExponential(1);
    g.fillText(`灰模分镜 · 卜算子·咏梅   ${t.toFixed(2)} s   九九 ${Math.floor(film.p('days', t))}/81`, 22 * s, 30 * s);
    g.fillText(
      `${clockText(sky.clock)}  日 ${sky.sunAlt.toFixed(1)}° 方位 ${sky.sunAz.toFixed(0)}°  月 ${sky.moonAlt.toFixed(1)}° 方位 ${sky.moonAz.toFixed(0)}°  ${lux} lx`,
      22 * s,
      50 * s,
    );
    const [yaw, pitch] = azAltOf(cam.f);
    g.fillText(
      `机位 高 ${cam.pos[1].toFixed(1)} m  距梅 ${dPlum < 100 ? dPlum.toFixed(2) : dPlum.toFixed(0)} m  朝 ${yaw.toFixed(0)}° 俯仰 ${pitch.toFixed(1)}°  视角 ${cam.fov.toFixed(1)}°  ×${zoom.toFixed(zoom < 10 ? 1 : 0)}`,
      22 * s,
      70 * s,
    );
    // how fast the camera moves and turns
    const a = this.cam!(t - 0.05), b = this.cam!(t + 0.05);
    const turn = (Math.acos(Math.min(1, dot(a.f, b.f))) * 180) / Math.PI / 0.1;
    g.fillText(`速度 ${(len(sub(b.pos, a.pos)) / 0.1).toFixed(1)} m/s  转 ${turn.toFixed(1)}°/s`, 22 * s, 90 * s);
    // the line being read
    const last = film.cues.lastOnset(t);
    const lc = last >= 0 ? film.cues.chars[last] : null;
    if (lc && t < film.cues.lines[lc.line].end + 1.2) {
      const shown = film.cues.lines[lc.line].text.slice(0, lc.col + 1);
      g.font = `${44 * s}px "Songti SC", "STSong", serif`;
      g.textAlign = 'right';
      g.fillStyle = 'rgba(200,40,30,0.92)';
      g.fillText(shown, W - 300 * s, 62 * s);
      g.textAlign = 'left';
    }
    this.maps(g, W, H, cam, sky, dPlum);
  }

  /** a plan of the valley (−z up), a section through the fall, and a close plan of the plum when near it */
  private maps(g: G, W: number, H: number, cam: Cam, sky: SkyNow, dPlum: number) {
    const s = H / 1080;
    const aspect = W / H;
    const tv = Math.tan((cam.fov * Math.PI) / 360);
    const hfov = (Math.atan(aspect * tv) * 180) / Math.PI;
    const [yaw, pitch] = azAltOf(cam.f);

    // plan
    const X0 = -420, X1 = 420, Z0 = -700, Z1 = 1150;
    const pw = 190 * s, sc = pw / (X1 - X0), ph = (Z1 - Z0) * sc;
    const ox = W - pw - 20 * s, oy = 96 * s;
    const mx = (x: number) => ox + (x - X0) * sc, mz = (z: number) => oy + (z - Z0) * sc;
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(ox, oy, pw, ph);
    g.save();
    g.beginPath();
    g.rect(ox, oy, pw, ph);
    g.clip();
    // the rock: behind the face, and the walls
    g.fillStyle = 'rgba(150,140,125,0.55)';
    g.beginPath();
    g.moveTo(mx(X0), mz(Z0));
    for (let x = X0; x <= X1; x += 10) g.lineTo(mx(x), mz(Math.min(faceZ(x), Z1)));
    g.lineTo(mx(X1), mz(Z0));
    g.fill();
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(mx(side * X1), mz(0));
      for (let z = 0; z <= Z1; z += 25) g.lineTo(mx(side * wallX(0, z)), mz(z));
      g.lineTo(mx(side * X1), mz(Z1));
      g.fill();
    }
    // the higher range in the south-west
    g.fillStyle = 'rgba(120,110,100,0.5)';
    g.fillRect(mx(X0), mz(Z0), (mx(-150) - mx(X0)), mz(-300) - mz(Z0));
    // the stream
    g.strokeStyle = 'rgba(120,170,230,0.9)';
    g.lineWidth = 1.5 * s;
    g.beginPath();
    for (let z = 10; z <= Z1; z += 10) (z === 10 ? g.moveTo : g.lineTo).call(g, mx(streamX(z)), mz(z));
    g.stroke();
    // the bridge, Lu You's plum, the plum
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(mx(BRIDGE[0] - 8), mz(BRIDGE[2]) - 1.5 * s, 16 * sc, 3 * s);
    g.fillStyle = 'rgba(255,190,200,0.95)';
    g.beginPath();
    g.arc(mx(LY_ROOT[0]), mz(LY_ROOT[2]), 2.5 * s, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(230,40,30,1)';
    g.beginPath();
    g.arc(mx(PLUM_ROOT[0]), mz(PLUM_ROOT[2]), 3 * s, 0, Math.PI * 2);
    g.fill();
    // the take's path
    g.strokeStyle = 'rgba(255,220,80,0.45)';
    g.lineWidth = 1 * s;
    g.beginPath();
    this.path.forEach((p, i) => (i === 0 ? g.moveTo : g.lineTo).call(g, mx(p[0]), mz(p[2])));
    g.stroke();
    // the camera and its view
    const cx = mx(cam.pos[0]), cz = mz(cam.pos[2]);
    const ray = (az: number, l: number) => {
      const d = dirOf(az, 0);
      return [cx + d[0] * l, cz + d[2] * l];
    };
    g.strokeStyle = 'rgba(255,220,80,0.95)';
    g.lineWidth = 1.2 * s;
    g.beginPath();
    for (const a of [yaw - hfov, yaw + hfov]) {
      const [x, z] = ray(a, 70 * s);
      g.moveTo(cx, cz);
      g.lineTo(x, z);
    }
    g.stroke();
    g.fillStyle = 'rgba(255,220,80,1)';
    g.beginPath();
    g.arc(cx, cz, 3.5 * s, 0, Math.PI * 2);
    g.fill();
    g.restore();
    // the sun and the moon on the plan's rim (hollow below the horizon)
    const rim = (az: number, alt: number, col: string, label: string) => {
      const d = dirOf(az, 0);
      const k = Math.min(pw / 2 / Math.max(1e-3, Math.abs(d[0])), ph / 2 / Math.max(1e-3, Math.abs(d[2]))) - 8 * s;
      const x = ox + pw / 2 + d[0] * k, y = oy + ph / 2 + d[2] * k;
      g.beginPath();
      g.arc(x, y, 6 * s, 0, Math.PI * 2);
      if (alt > 0) {
        g.fillStyle = col;
        g.fill();
      } else {
        g.strokeStyle = col;
        g.lineWidth = 1.2 * s;
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.font = `${11 * s}px "PingFang SC", sans-serif`;
      g.fillText(label, x + 8 * s, y + 4 * s);
    };
    rim(sky.sunAz, sky.sunAlt, 'rgba(255,170,60,0.95)', '日');
    rim(sky.moonAz, sky.moonAlt, 'rgba(220,230,255,0.95)', '月');
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.font = `${11 * s}px "PingFang SC", sans-serif`;
    g.fillText('平面 (上为 290° 西北偏西)', ox, oy - 6 * s);

    // section through the fall (x = 0): z across, y up
    const sh = 110 * s, sy0 = oy + ph + 26 * s, Y0 = -30, Y1 = 760;
    const syc = sh / (Y1 - Y0);
    const sx = (z: number) => ox + (z - Z0) * (pw / (Z1 - Z0)), sy = (y: number) => sy0 + sh - (y - Y0) * syc;
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(ox, sy0, pw, sh);
    g.fillStyle = 'rgba(150,140,125,0.6)';
    g.beginPath();
    g.moveTo(sx(Z0), sy(Y0));
    for (let z = Z0; z <= Z1; z += 10) g.lineTo(sx(z), sy(z < faceZ(0) ? topY(0, z) : floorY(0, z)));
    g.lineTo(sx(Z1), sy(Y0));
    g.fill();
    g.strokeStyle = 'rgba(150,140,125,0.6)';
    g.setLineDash([3 * s, 3 * s]);
    g.beginPath();
    for (let z = 0; z <= Z1; z += 25) (z === 0 ? g.moveTo : g.lineTo).call(g, sx(z), sy(wallTop(z)));
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = 'rgba(255,220,80,0.45)';
    g.lineWidth = 1 * s;
    g.beginPath();
    this.path.forEach((p, i) => (i === 0 ? g.moveTo : g.lineTo).call(g, sx(p[2]), sy(p[1])));
    g.stroke();
    const ccx = sx(cam.pos[2]), ccy = sy(cam.pos[1]);
    g.strokeStyle = 'rgba(255,220,80,0.95)';
    g.beginPath();
    // the view's vertical extent, drawn in the section's own (unequal) scale
    for (const a of [pitch - cam.fov / 2, pitch + cam.fov / 2]) {
      const fwd = Math.cos((yaw - 290) * (Math.PI / 180)) >= 0 ? -1 : 1;
      const l = 60 * s;
      g.moveTo(ccx, ccy);
      g.lineTo(ccx + fwd * Math.cos((a * Math.PI) / 180) * l, ccy - Math.sin((a * Math.PI) / 180) * l * (syc / (pw / (Z1 - Z0))));
    }
    g.stroke();
    g.fillStyle = 'rgba(255,220,80,1)';
    g.beginPath();
    g.arc(ccx, ccy, 3.5 * s, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(230,40,30,1)';
    g.beginPath();
    g.arc(sx(PLUM_ROOT[2]), sy(PLUM_ROOT[1]), 3 * s, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText('剖面 (过瀑布, 竖向放大)', ox, sy0 - 6 * s);

    // close plan of the plum (−z up), when the camera is near it
    if (dPlum < 40) {
      const R = Math.max(1.6, dPlum * 1.3);
      const iw = 190 * s, ix = ox - iw - 14 * s, iy = oy;
      const isc = iw / (2 * R);
      const pc = this.plum.centre;
      const qx = (x: number) => ix + iw / 2 + (x - pc[0]) * isc, qz = (z: number) => iy + iw / 2 + (z - pc[2]) * isc;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(ix, iy, iw, iw);
      g.save();
      g.beginPath();
      g.rect(ix, iy, iw, iw);
      g.clip();
      g.fillStyle = 'rgba(150,140,125,0.55)';
      g.beginPath();
      g.moveTo(qx(pc[0] - R), qz(pc[2] - R));
      for (let x = pc[0] - R; x <= pc[0] + R; x += R / 30) g.lineTo(qx(x), qz(faceZ(x)));
      g.lineTo(qx(pc[0] + R), qz(pc[2] - R));
      g.fill();
      g.strokeStyle = 'rgba(40,30,25,1)';
      g.lineCap = 'round';
      for (const cp of this.plum.caps) {
        g.lineWidth = Math.max(1, (cp.ra + cp.rb) * isc);
        g.beginPath();
        g.moveTo(qx(cp.a[0]), qz(cp.a[2]));
        g.lineTo(qx(cp.b[0]), qz(cp.b[2]));
        g.stroke();
      }
      g.fillStyle = 'rgba(230,60,50,0.9)';
      for (const p of this.plum.calendar) g.fillRect(qx(p[0]) - 1.5 * s, qz(p[2]) - 1.5 * s, 3 * s, 3 * s);
      const px = qx(cam.pos[0]), pz = qz(cam.pos[2]);
      g.strokeStyle = 'rgba(255,220,80,0.95)';
      g.lineWidth = 1.2 * s;
      g.beginPath();
      for (const a of [yaw - hfov, yaw + hfov]) {
        const d = dirOf(a, 0);
        g.moveTo(px, pz);
        g.lineTo(px + d[0] * iw, pz + d[2] * iw);
      }
      g.stroke();
      g.fillStyle = 'rgba(255,220,80,1)';
      g.beginPath();
      g.arc(px, pz, 3.5 * s, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillText(`梅 · 近处平面 (±${R.toFixed(1)} m)`, ix, iy - 6 * s);
    }
  }
}
