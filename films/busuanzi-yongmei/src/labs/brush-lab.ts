// Brush lab (?lab=brush): the brush alone (films/busuanzi-yongmei/docs/brush/DESIGN.md §11, B1). Each shot runs one scripted
// stroke (packages/engine/src/brush/scenarios.ts) through the tuft solver and shows it three ways: the brush over the paper
// seen from above at a slant, with everything it has touched so far; the tuft in its own vertical plane; and
// the sheet from above with the handle's path (red) and the tip's (blue). No ink yet: the trace is the bare
// footprint.
//
// Deterministic: the solver steps at a fixed dt from the shot's start, whatever the frame rate, and re-runs
// from there on a backward seek. &brush=yanghao picks another brush.

import { fullscreenPipeline } from '@runzhi/engine/core/shaders';
import type { Gpu } from '@runzhi/engine/core/gpu';
import { BRUSHES, Tuft, type BrushSpec, type HandlePose } from '@runzhi/engine/brush/brush';
import { add, cross, dot, lerp3, madd, normalize, scale, sub, type V3 } from '@runzhi/engine/brush/math3';
import { SCENARIOS, type Scenario } from '@runzhi/engine/brush/scenarios';
import { HDR_FORMAT } from '@runzhi/engine/render/renderer';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';

/** lead-in before the hand moves, and the hold after it stops */
const LEAD = 0.4, HOLD = 1.2;
const DT = 1e-3;

export const BRUSH_LAB_SHOTS = (() => {
  let t = 0;
  return SCENARIOS.map((s) => {
    const shot = { id: `brush-${s.id}`, label: s.label, caption: s.caption, from: t, to: t + LEAD + s.T + HOLD };
    t = shot.to;
    return shot;
  });
})();

/** the trace's sheet window, mm, and its resolution */
const SHEET = { x0: -30, y0: -30, w: 140, h: 70, ppm: 8 };

type G = OffscreenCanvasRenderingContext2D;

export class BrushLabScene implements Scene {
  readonly id = 'brush-lab';
  private gpu!: Gpu;
  private pipe!: GPURenderPipeline;
  private layer!: TextLayer;
  private sampler!: GPUSampler;
  private spec: BrushSpec = BRUSHES[new URLSearchParams(location.search).get('brush') ?? 'baiyun'] ?? BRUSHES.baiyun;
  // the running stroke
  private sc: Scenario = SCENARIOS[0];
  private tuft: Tuft | null = null;
  private simT = 0;
  private trace = new OffscreenCanvas(SHEET.w * SHEET.ppm, SHEET.h * SHEET.ppm);
  private tg = this.trace.getContext('2d')!;
  private hand: [number, number][] = [];
  private tip: [number, number, number][] = [];
  private iters: number[] = [];
  private msPerStep = 0;
  private widest = 0;

  init(gpu: Gpu) {
    this.gpu = gpu;
    this.pipe = fullscreenPipeline(gpu.device, 'yongmei/animatic2d.wgsl', HDR_FORMAT);
    this.layer = new TextLayer(gpu.device, 1280, 720);
    this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  private shotAt(t: number) {
    for (let i = 0; i < BRUSH_LAB_SHOTS.length; i++) if (t < BRUSH_LAB_SHOTS[i].to || i === BRUSH_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  private pose(t: number): HandlePose {
    return this.sc.pose(Math.min(this.sc.T, Math.max(0, t)), this.spec);
  }

  private restart(sc: Scenario) {
    this.sc = sc;
    this.tuft = new Tuft(this.spec, this.pose(0));
    this.simT = 0;
    this.tg.clearRect(0, 0, this.trace.width, this.trace.height);
    this.hand = [];
    this.tip = [];
    this.iters = [];
    this.widest = 0;
  }

  update(_enc: GPUCommandEncoder, f: FrameInfo) {
    const i = this.shotAt(f.t), sc = SCENARIOS[i];
    const local = f.t - BRUSH_LAB_SHOTS[i].from - LEAD;
    const target = Math.min(sc.T, Math.max(0, local));
    if (!this.tuft || sc !== this.sc || target < this.simT - 1e-9) this.restart(sc);
    const tuft = this.tuft!;
    const t0 = performance.now();
    let n = 0;
    const g = this.tg, k = SHEET.ppm;
    g.fillStyle = 'rgb(22,20,18)';
    while (this.simT + DT <= target + 1e-9) {
      this.simT += DT;
      const p = this.pose(this.simT);
      tuft.step(p, DT);
      n++;
      this.iters.push(tuft.stats.iters);
      // the footprint into the trace: quads between consecutive chords, all wound the same way
      const fp = tuft.footprint(3);
      g.beginPath();
      for (let j = 0; j + 1 < fp.length; j++) {
        const a = fp[j], b = fp[j + 1];
        let q: [number, number][] = [a.a, a.b, b.b, b.a];
        let area = 0;
        for (let m = 0; m < 4; m++) area += q[m][0] * q[(m + 1) % 4][1] - q[(m + 1) % 4][0] * q[m][1];
        if (area < 0) q = q.reverse();
        q.forEach(([x, y], m) => (m ? g.lineTo : g.moveTo).call(g, (x - SHEET.x0) * k, (y - SHEET.y0) * k));
        g.closePath();
        this.widest = Math.max(this.widest, Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]));
      }
      g.fill();
      if (n % 4 === 0) {
        this.hand.push([p.x, p.y]);
        const q = tuft.nodes[tuft.n];
        this.tip.push([q[0], q[1], q[2]]);
      }
    }
    if (this.iters.length > 400) this.iters.splice(0, this.iters.length - 400);
    if (n > 0) this.msPerStep = (performance.now() - t0) / n;
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    this.layer.resize(f.width, f.height);
    this.layer.draw(`${f.t.toFixed(5)}|${f.width}`, (g, w, h) => this.draw(g as G, w, h));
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

  // ---- drawing

  private draw(g: G, W: number, H: number) {
    const tuft = this.tuft;
    g.fillStyle = '#e9e4da';
    g.fillRect(0, 0, W, H);
    if (!tuft) return;
    const u = W / 1280; // layout unit
    const L = { x: 16 * u, y: 56 * u, w: 780 * u, h: 640 * u };
    const R1 = { x: 812 * u, y: 56 * u, w: 452 * u, h: 300 * u };
    const R2 = { x: 812 * u, y: 372 * u, w: 452 * u, h: 324 * u };
    this.drawOblique(g, L, tuft);
    this.drawSide(g, R1, tuft);
    this.drawTop(g, R2, tuft);
    // titles and numbers
    g.fillStyle = '#2b2622';
    g.font = `${22 * u}px "Songti SC", "STSong", serif`;
    g.textBaseline = 'top';
    g.fillText(`画笔 · ${this.sc.label}`, 16 * u, 14 * u);
    g.font = `${14 * u}px "Songti SC", "STSong", serif`;
    g.fillStyle = '#5a524a';
    g.fillText(this.sc.caption, 140 * u, 20 * u);
    const its = this.iters.length ? this.iters.reduce((a, b) => a + b, 0) / this.iters.length : 0;
    const p = tuft.pose, q = tuft.nodes[tuft.n];
    const lag = Math.hypot(q[0] - p.x, q[1] - p.y);
    g.font = `${12 * u}px Menlo, monospace`;
    g.textAlign = 'right';
    g.fillText(
      `${this.spec.name}  t=${this.simT.toFixed(3)}s  按 ${(this.sc.pose(0, this.spec).z - p.z).toFixed(1)}mm  着纸 ${tuft.stats.touching}  最宽 ${this.widest.toFixed(1)}mm  锋距 ${lag.toFixed(1)}mm  迭代 ${its.toFixed(1)}  ${this.msPerStep.toFixed(2)}ms/步`,
      W - 16 * u,
      22 * u,
    );
    g.textAlign = 'left';
  }

  private panel(g: G, r: { x: number; y: number; w: number; h: number }, title: string) {
    g.save();
    g.fillStyle = '#f4f0e8';
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = '#cfc6b8';
    g.lineWidth = 1;
    g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    g.fillStyle = '#8a8076';
    g.font = `${(12 * r.w) / 452}px "Songti SC", serif`;
    g.textBaseline = 'top';
    g.fillText(title, r.x + 8, r.y + 6);
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
  }

  /** the brush and the sheet, orthographic, from the front right and above */
  private drawOblique(g: G, r: { x: number; y: number; w: number; h: number }, tuft: Tuft) {
    this.panel(g, r, '斜视');
    const az = 0.55, el = 0.5;
    const e: V3 = [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
    const right = normalize(cross(e, [0, 0, 1]));
    const up = cross(right, e);
    // look at the middle of the stroke's sheet window, a little above the paper
    const c: V3 = [32, 4, 10];
    const s = r.w / 125;
    const P = (p: V3): [number, number] => {
      const d = sub(p, c);
      return [r.x + r.w / 2 + dot(d, right) * s, r.y + r.h * 0.56 - dot(d, up) * s];
    };
    // the sheet, its grid, the trace
    const corner = (x: number, y: number) => P([x, y, 0]);
    g.fillStyle = '#fbf8f1';
    g.beginPath();
    [corner(SHEET.x0, SHEET.y0), corner(SHEET.x0 + SHEET.w, SHEET.y0), corner(SHEET.x0 + SHEET.w, SHEET.y0 + SHEET.h), corner(SHEET.x0, SHEET.y0 + SHEET.h)].forEach(
      ([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)),
    );
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(120,110,100,0.18)';
    g.lineWidth = 1;
    for (let x = SHEET.x0; x <= SHEET.x0 + SHEET.w; x += 10) {
      const [a, b] = [corner(x, SHEET.y0), corner(x, SHEET.y0 + SHEET.h)];
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
    }
    for (let y = SHEET.y0; y <= SHEET.y0 + SHEET.h; y += 10) {
      const [a, b] = [corner(SHEET.x0, y), corner(SHEET.x0 + SHEET.w, y)];
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
    }
    const o = corner(SHEET.x0, SHEET.y0), ax = corner(SHEET.x0 + 1, SHEET.y0), ay = corner(SHEET.x0, SHEET.y0 + 1);
    g.save();
    const k = 1 / SHEET.ppm;
    g.setTransform((ax[0] - o[0]) * k, (ax[1] - o[1]) * k, (ay[0] - o[0]) * k, (ay[1] - o[1]) * k, o[0], o[1]);
    g.drawImage(this.trace, 0, 0);
    g.restore();
    // the tuft's shadow (straight down), then the tuft and the handle as shaded quads, far to near
    const quads = this.brushQuads(tuft);
    g.fillStyle = 'rgba(60,50,40,0.06)';
    for (const q of quads) {
      if (q.handle) continue;
      g.beginPath();
      q.pts.forEach((p, i) => {
        const [x, y] = P([p[0], p[1], 0]);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.fill();
    }
    const light = normalize([-0.4, 0.5, 0.75]);
    quads.sort((a, b) => dot(a.mid, e) - dot(b.mid, e));
    for (const q of quads) {
      const nrm = normalize(cross(sub(q.pts[1], q.pts[0]), sub(q.pts[3], q.pts[0])));
      const lam = Math.abs(dot(nrm, light));
      const sh = 0.35 + 0.65 * lam;
      const [cr, cg, cb] = q.handle ? q.color : q.wet ? [52, 46, 42] : [92, 80, 66];
      g.fillStyle = `rgb(${Math.round(cr * sh)},${Math.round(cg * sh)},${Math.round(cb * sh)})`;
      g.beginPath();
      q.pts.forEach((p, i) => {
        const [x, y] = P([p[0], p[1], Math.max(0, p[2])]);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  /** the tuft's surface (rings between the sections, three per segment) and the handle, as quads */
  private brushQuads(tuft: Tuft) {
    const out: { pts: V3[]; mid: V3; handle?: boolean; wet?: boolean; color: [number, number, number] }[] = [];
    const R = 14, per = 3;
    const rings: V3[][] = [];
    const wet: boolean[] = [];
    for (let k = 0; k < tuft.n; k++) {
      for (let j = 0; j < per; j++) {
        const u = j / per;
        rings.push(this.ring(tuft, k, u, R));
        wet.push(tuft.force[k] > 0 || tuft.force[k + 1] > 0);
      }
    }
    // close at the tip
    const tip = tuft.nodes[tuft.n];
    rings.push(Array.from({ length: R }, () => tip));
    wet.push(true);
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let m = 0; m < R; m++) {
        const a = rings[i][m], b = rings[i][(m + 1) % R], c = rings[i + 1][(m + 1) % R], d = rings[i + 1][m];
        out.push({ pts: [a, b, c, d], mid: scale(add(add(a, b), add(c, d)), 0.25), wet: wet[i], color: [0, 0, 0] });
      }
    }
    // the handle: a ferrule (horn) then the bamboo, 90 mm up its axis
    const ax = tuft.handleAxis(), base = tuft.nodes[0];
    const e1 = normalize(tuft.handleVec([1, 0, 0])), e2 = normalize(tuft.handleVec([0, 1, 0]));
    const band = (z0: number, z1: number, rad: number, color: [number, number, number]) => {
      const ring = (z: number) => Array.from({ length: R }, (_, m) => {
        const th = (2 * Math.PI * m) / R;
        return add(madd(base, ax, z), add(scale(e1, rad * Math.cos(th)), scale(e2, rad * Math.sin(th))));
      });
      const a = ring(z0), b = ring(z1);
      for (let m = 0; m < R; m++) {
        const pts = [a[m], a[(m + 1) % R], b[(m + 1) % R], b[m]];
        out.push({ pts, mid: scale(add(add(pts[0], pts[1]), add(pts[2], pts[3])), 0.25), handle: true, color });
      }
    };
    band(0, 9, this.spec.radius * 1.12, [40, 34, 30]);
    band(9, 90, this.spec.radius * 1.05, [168, 140, 92]);
    return out;
  }

  /** a section ring at fraction u along segment k (as the footprint interpolates them) */
  private ring(tuft: Tuft, k: number, u: number, R: number): V3[] {
    const s0 = tuft.sections[k], s1 = tuft.sections[k + 1];
    const p = lerp3(tuft.nodes[k], tuft.nodes[k + 1], u);
    const tz = normalize(sub(tuft.nodes[k + 1], tuft.nodes[k]));
    let lat = lerp3(s0.lat, s1.lat, u);
    lat = normalize(madd(lat, tz, -dot(lat, tz)));
    const perp = cross(tz, lat);
    const am = s0.am + (s1.am - s0.am) * u, ap = s0.ap + (s1.ap - s0.ap) * u, c = s0.c + (s1.c - s0.c) * u;
    return Array.from({ length: R }, (_, m) => {
      const th = (2 * Math.PI * m) / R, v = Math.cos(th);
      return add(p, add(scale(lat, (v >= 0 ? ap : am) * v), scale(perp, c * Math.sin(th))));
    });
  }

  /** the tuft in its own vertical plane (u along the root → tip direction on the sheet) */
  private drawSide(g: G, r: { x: number; y: number; w: number; h: number }, tuft: Tuft) {
    this.panel(g, r, '侧视(笔锋所在竖直面)');
    const root = tuft.nodes[0], tip = tuft.nodes[tuft.n];
    let dx = tip[0] - root[0], dy = tip[1] - root[1];
    const hl = Math.hypot(dx, dy);
    if (hl < 1e-6) [dx, dy] = [1, 0];
    else [dx, dy] = [dx / hl, dy / hl];
    const s = r.h / 46;
    const ox = r.x + r.w * 0.3, oz = r.y + r.h - 18;
    const P = (p: V3): [number, number] => [ox + ((p[0] - root[0]) * dx + (p[1] - root[1]) * dy) * s, oz - p[2] * s];
    // paper
    g.fillStyle = '#fbf8f1';
    g.fillRect(r.x, oz, r.w, r.h);
    g.strokeStyle = '#9c9286';
    g.beginPath();
    g.moveTo(r.x, oz);
    g.lineTo(r.x + r.w, oz);
    g.stroke();
    // the outline: each node's section edge above and below the spine, in this plane
    const top: [number, number][] = [], bot: [number, number][] = [];
    for (let i = 0; i <= tuft.n; i++) {
      const sec = tuft.sections[i];
      const pz = sec.perp;
      // the perp axis seen in this plane, scaled by the half-thickness
      const off: V3 = scale(pz, sec.c);
      const a = add(tuft.nodes[i], off), b = sub(tuft.nodes[i], off);
      const [ua, ub] = [P(a), P(b)];
      top.push(ua[1] < ub[1] ? ua : ub);
      bot.push(ua[1] < ub[1] ? ub : ua);
    }
    g.fillStyle = 'rgba(70,60,50,0.85)';
    g.beginPath();
    top.forEach(([x, y], i) => (i ? g.lineTo(x, Math.min(y, oz)) : g.moveTo(x, Math.min(y, oz))));
    for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], Math.min(bot[i][1], oz));
    g.closePath();
    g.fill();
    g.strokeStyle = '#e9e1d2';
    g.lineWidth = 1;
    g.beginPath();
    tuft.nodes.forEach((p, i) => {
      const [x, y] = P(p);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.stroke();
    // contact forces as ticks under the touching nodes
    g.strokeStyle = '#b8402e';
    tuft.nodes.forEach((p, i) => {
      if (!(tuft.force[i] > 0)) return;
      const [x] = P(p);
      g.beginPath();
      g.moveTo(x, oz + 2);
      g.lineTo(x, oz + 2 + Math.min(14, 400 * tuft.force[i]));
      g.stroke();
    });
    // the handle
    const ax = tuft.handleAxis();
    const [hx, hy] = P(root), [tx, ty] = P(madd(root, ax, 30));
    g.strokeStyle = '#a88c5c';
    g.lineWidth = this.spec.radius * 2 * s;
    g.beginPath();
    g.moveTo(hx, hy);
    g.lineTo(tx, ty);
    g.stroke();
    g.lineWidth = 1;
    g.restore();
  }

  /** the sheet from above: the trace, the paths, the tuft's outline now */
  private drawTop(g: G, r: { x: number; y: number; w: number; h: number }, tuft: Tuft) {
    this.panel(g, r, '俯视(红:笔杆 · 蓝:笔尖)');
    const s = Math.min(r.w / SHEET.w, (r.h - 20) / SHEET.h);
    const ox = r.x + (r.w - SHEET.w * s) / 2, oy = r.y + 20;
    const P = (x: number, y: number): [number, number] => [ox + (x - SHEET.x0) * s, oy + (y - SHEET.y0) * s];
    g.fillStyle = '#fbf8f1';
    g.fillRect(ox, oy, SHEET.w * s, SHEET.h * s);
    g.strokeStyle = 'rgba(120,110,100,0.15)';
    for (let x = SHEET.x0; x <= SHEET.x0 + SHEET.w; x += 10) {
      g.beginPath();
      g.moveTo(...P(x, SHEET.y0));
      g.lineTo(...P(x, SHEET.y0 + SHEET.h));
      g.stroke();
    }
    for (let y = SHEET.y0; y <= SHEET.y0 + SHEET.h; y += 10) {
      g.beginPath();
      g.moveTo(...P(SHEET.x0, y));
      g.lineTo(...P(SHEET.x0 + SHEET.w, y));
      g.stroke();
    }
    g.drawImage(this.trace, ox, oy, SHEET.w * s, SHEET.h * s);
    // the tuft's outline from above (all its rings)
    g.strokeStyle = 'rgba(90,80,70,0.35)';
    for (let k = 0; k < tuft.n; k++) {
      const ring = this.ring(tuft, k, 0, 14);
      g.beginPath();
      ring.forEach((p, i) => (i ? g.lineTo(...P(p[0], p[1])) : g.moveTo(...P(p[0], p[1]))));
      g.closePath();
      g.stroke();
    }
    const path = (pts: [number, number][], color: string) => {
      g.strokeStyle = color;
      g.lineWidth = 1.2;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
      g.stroke();
      g.lineWidth = 1;
    };
    path(this.hand, 'rgba(200,40,30,0.85)');
    // the tip's path, only where it is on the paper
    g.strokeStyle = 'rgba(40,90,220,0.85)';
    g.beginPath();
    let on = false;
    for (const [x, y, z] of this.tip) {
      if (z > 0.3) {
        on = false;
        continue;
      }
      if (on) g.lineTo(...P(x, y));
      else g.moveTo(...P(x, y));
      on = true;
    }
    g.stroke();
    const p = tuft.pose;
    g.fillStyle = '#c8281e';
    g.beginPath();
    g.arc(...P(p.x, p.y), 3, 0, 2 * Math.PI);
    g.fill();
    g.restore();
  }
}
