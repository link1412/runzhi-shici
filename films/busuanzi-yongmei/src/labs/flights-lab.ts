// The things that fly (?lab=flights; films/busuanzi-yongmei/docs/paint/flights.md): the film's snow and petals (films/busuanzi-yongmei/src/flights.ts)
// over a test board — a painting in one level of 墨 (a dark mass on the left, a trunk, water below a line, the rest
// paper) laid on cards of the film's stage (films/busuanzi-yongmei/src/stage.ts) — on a silent timeline:
//   tiles   every tile of the atlas as a mark, facing the camera, over the dark and over the paper
//   ink     snow over the dark and over the paper: 蛤粉 shows only where it crosses ink (以墨衬雪)
//   gust    a gust: the flakes drawn out into dry streaks (飞白), gathering back into dots as it dies
//   freeze  the snow stops (the streaks gather over 0.3 s) and starts again as a wave from a point in it
//   push    a 400× push through the frozen snow onto a small card (the board at 1/400) laid before the board
//   petal   a petal flutters down and hovers a finger over the water, its reflection in broken strokes; the wind
//           takes it (placeholder flight: flight.ts, the falling-plate model, is task Y05's)
//   red     red petals tumbling across the dark and the paper: full, crescent, a line edge-on
//   far     the camera drawing back from the board: the snow's octaves, drops of 弹粉 going below a pixel
//   &clean  no captions

import type { Gpu } from '@runzhi/engine/core/gpu';
import { ease } from '@runzhi/engine/core/curves';
import { Flights, petalMark, snowClock, type FlightScene, type Mark, type Snow, type V3 } from '../flights';
import { Card, eyeOf, eyePath, FOV0, K, REF, SCREEN, type Eye } from '../stage';
import { LiveLevel, PaintingPass, PaintKit, settleLevels, type Placed } from '@runzhi/engine/paint/frame/live';
import type { LevelPlan } from '@runzhi/engine/paint/frame/plan';
import { fbm, field } from '@runzhi/engine/paint/frame/swath';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';

const Q = new URLSearchParams(location.search);
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface LabShot {
  id: string;
  label: string;
  caption: string;
  dur: number;
}
const SHOTS: LabShot[] = [
  { id: 'tiles', label: '图集', caption: '弹粉图集的每一块(点、溅、洇、白瓣、红瓣各八),在墨上与纸上', dur: 3 },
  { id: 'ink', label: '以墨衬雪', caption: '雪是蛤粉:在墨上看得见,在白纸上看不见', dur: 6 },
  { id: 'gust', label: '阵风', caption: '风来时雪拉成干笔的丝(飞白,丝取自《春消息图》的笔毛起伏),风停收成点', dur: 6 },
  { id: 'freeze', label: '冰·停与复', caption: '雪停住(丝在 0.3 s 里收成点);再从一点一圈圈恢复', dur: 7 },
  { id: 'push', label: '穿过悬停的雪', caption: '推近 400 倍,雪按尺度分层:每秒只有几片从身边过去', dur: 7 },
  { id: 'petal', label: '一瓣与倒影', caption: '花瓣扑动着落下,悬在水上一指;倒影是几道断续的淡墨横笔;风把它托起(占位的飞行)', dur: 9 },
  { id: 'red', label: '红瓣', caption: '胭脂撞粉的红瓣翻滚:整瓣、月牙、侧过来是一条线', dur: 5 },
  { id: 'far', label: '远近', caption: '镜头后退:近的洇、远的小而实、更远融进雾;小于一个像素按能量变淡', dur: 6 },
  { id: 'hero', label: '白瓣', caption: '白瓣的大小与转动:正面 14–110 px(按 960 宽);40 px 绕长轴转 0–88°、在平面里转;墨上', dur: 3 },
];
export const FLIGHTS_LAB_SHOTS = (() => {
  let t = 0;
  return SHOTS.map((s) => {
    const shot = { id: `flights-${s.id}`, label: s.label, caption: s.caption, from: t, to: t + s.dur };
    t = shot.to;
    return shot;
  });
})();

/** the board: one level of 墨 over a 320 × 180 mm sheet (the stage's screen sheet) — a dark mass on the left with a
 *  ragged edge, a trunk on the right, a band of water below a line, paper elsewhere */
function boardLevel(): LevelPlan {
  const ink = (x: number, y: number): [number, number] => {
    const edge = 118 + 22 * fbm(x / 40, y / 30, 31, 3) - 0.18 * y;
    const mass = 1 - smooth(edge - 10, edge + 6, x);
    const trunk = (1 - smooth(5, 7.5, Math.abs(x - 252 - 6 * Math.sin(y / 40)))) * smooth(52, 62, y);
    const water = smooth(28, 34, y) * (1 - smooth(52, 56, y)) * smooth(130, 150, x);
    const line = (1 - smooth(0.6, 1.6, Math.abs(y - 55))) * smooth(125, 145, x);
    const tone = Math.max(1.6 * mass * (0.75 + 0.5 * fbm(x / 9, y / 9, 33, 3)), 1.5 * trunk, 0.32 * water + 0.6 * line);
    return [0.55 * tone, 0.45 * tone];
  };
  return {
    id: 'board', box: { x0: 0, y0: 0, w: 320, h: 180 }, cell: 0.5, start: 0, strokes: [], dry: { start: 1.5, ramp: 2 }, end: 6,
    washes: [{ id: 'board', t0: 0, lay: (m, g) => field(m, g, { sat: (x, y) => (ink(x, y)[0] > 0.01 ? 0.85 : 0), ink, t: (x) => 0.05 + x / 600 }) }],
  };
}

// ---- the winds (one function each: flights.ts keeps a table per function)
const CALM = (): V3 => [0.01, -0.045, 0];
/** a gust from the left at 1.5 s of the clock, strongest at 2.2 s, gone by 4.5 s */
const GUST = (tau: number): V3 => {
  const g = smooth(1.3, 2.0, tau) * (1 - smooth(2.6, 4.5, tau));
  return [0.01 + 0.42 * g, -0.045 + 0.06 * g, 0];
};

/** the small world of the petal shots: the board on a card at z = 0, 1/490 of the cliff's scale, its waterline (55
 *  mm) at y = 0.6 m; the camera framing 0.3 m of it */
const WATER_Y = 0.6;
const water = new Card(0, [205, 55], [160, 15 + WATER_Y / K], 0.3 / (K * 60));
const PETAL_EYE = eyeOf({ x: -0.02, y: WATER_Y - 0.055, h: 0.16, z: 0, fov: FOV0, oy: 0.13 });
// the red shot keeps the wider view (its petals fall from 0.2 m over the water, across the dark's edge)
const RED_EYE = eyeOf({ x: 0, y: WATER_Y - 0.04, h: 0.3, z: 0, fov: FOV0, oy: 0.24 });
const edgeCard = new Card(0, [128, 104], [160, 15 + WATER_Y / K], 0.3 / (K * 60));

type Pose = { p: V3; v: V3; n: V3; a: V3 };

/** a stand-in for flight.ts: the plate rocking like a pendulum as it glides side to side down to a finger over the
 *  water (0–3.2 s), hovering there with a breath of rise and turn (–6 s), then carried up and away by the wind */
function flutter(t: number): Pose {
  const pos = (t: number): { p: V3; th: number; pitch: number; yaw: number } => {
    const fall = smooth(0, 3.2, t), lift = Math.max(0, t - 6);
    const w = 3.1;
    const x = -0.05 + 0.03 * fall + 0.022 * Math.sin(w * t) * (1 - fall * 0.85) + 0.25 * lift * lift + 0.05 * lift;
    const y = WATER_Y + 0.02 + 0.11 * (1 - fall) + 0.0015 * Math.sin(1.7 * t) * smooth(2.8, 3.6, t) + 0.12 * lift * lift;
    const z = 0.12 + 0.03 * (1 - fall) + 0.2 * lift * lift;
    const th = 0.85 * Math.cos(w * t) * (1 - 0.8 * smooth(2.6, 3.4, t)) + 0.12 * Math.sin(2.1 * t) + 2.5 * lift * lift;
    return { p: [x, y, z], th, pitch: 0.55 + 0.45 * smooth(2.8, 3.6, t), yaw: 0.35 * Math.sin(0.4 * t) };
  };
  const q = pos(t), q0 = pos(t - 0.01);
  return { p: q.p, v: [(q.p[0] - q0.p[0]) / 0.01, (q.p[1] - q0.p[1]) / 0.01, (q.p[2] - q0.p[2]) / 0.01], ...frame(q.th, q.pitch, q.yaw) };
}

/** a plate's normal and length axis: rocked by th in the picture's plane from lying flat, pitched toward the camera,
 *  turned about the vertical */
function frame(th: number, pitch: number, yaw: number): { n: V3; a: V3 } {
  const rot = (v: V3): V3 => {
    const [x, y, z] = v;
    const y1 = y * Math.cos(pitch) - z * Math.sin(pitch), z1 = y * Math.sin(pitch) + z * Math.cos(pitch);
    return [x * Math.cos(yaw) + z1 * Math.sin(yaw), y1, -x * Math.sin(yaw) + z1 * Math.cos(yaw)];
  };
  return { n: rot([Math.sin(th), Math.cos(th), 0]), a: rot([Math.cos(th), -Math.sin(th), 0]) };
}

/** red petals tumbling (end over end while drifting) down across the edge of the dark */
function tumbling(t: number, k: number): Pose {
  const pos = (t: number) => {
    const ph = 1.3 * k, x0 = -0.11 + 0.055 * k;
    const p: V3 = [x0 + 0.03 * t + 0.01 * Math.sin(1.4 * t + ph), WATER_Y + 0.2 - 0.07 * (t - 0.3 * k) - 0.004 * Math.sin(2 * t + ph), 0.08 + 0.02 * k];
    return { p, th: (4.2 + 0.7 * k) * t + ph };
  };
  const q = pos(t), q0 = pos(t - 0.01);
  return { p: q.p, v: [(q.p[0] - q0.p[0]) / 0.01, (q.p[1] - q0.p[1]) / 0.01, (q.p[2] - q0.p[2]) / 0.01], ...frame(q.th, 0.35, 0.5 + 0.3 * k) };
}

export class FlightsLabScene implements Scene {
  readonly id = 'flights-lab';
  private gpu!: Gpu;
  private kit!: PaintKit;
  private painting!: PaintingPass;
  private flights!: Flights;
  private layer!: TextLayer;
  private board!: LiveLevel;
  private cliff = new Card(0);
  private tiny = new Card(8, [160, 90], [100, 122], 1 / 400);
  private push = eyePath(
    { x: REF.x, y: REF.y, h: K * 180, z: 0, fov: FOV0 },
    [{ t0: 1, t1: 4.6, to: this.tiny.aim(160, 90, 180), target: { x: this.tiny.world([160, 90])[0], y: this.tiny.world([160, 90])[1] }, ease: ease.inOutCubic }],
  );
  private back = eyePath(
    this.cliff.aim(110, 100, 8),
    [{ t0: 0.3, t1: 5.5, to: this.cliff.aim(160, 90, 180), ease: ease.inOutSine }],
  );

  async init(gpu: Gpu) {
    this.gpu = gpu;
    this.kit = await PaintKit.load(gpu);
    this.painting = new PaintingPass(this.kit);
    this.flights = await Flights.create(this.kit);
    this.layer = new TextLayer(gpu.device, 1280, 720);
    this.board = new LiveLevel(this.kit, boardLevel());
  }

  private shotAt(t: number) {
    for (let i = 0; i < FLIGHTS_LAB_SHOTS.length; i++) if (t < FLIGHTS_LAB_SHOTS[i].to || i === FLIGHTS_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  update(enc: GPUCommandEncoder) {
    this.board.update(enc, 1e3);
  }

  async settle() {
    await settleLevels(this.gpu, [[this.board, 1e3]]);
  }

  /** a shot's camera, what lies on the screen, and what flies */
  private shot(i: number, lt: number): { eye: Eye; placed: Placed[]; scene: FlightScene; note: string } {
    const id = SHOTS[i].id;
    const lay = (c: Card, e: Eye, extra: Partial<Placed> = {}): Placed | null => {
      const r = c.onScreen(e, this.board.plan.box);
      return r ? { level: this.board, rect: r, ...extra } : null;
    };
    const snowOf = (o: Partial<Snow>): Snow => ({ amount: 1, clock: (t) => t, wind: CALM, ...o });
    if (id === 'tiles') {
      // five rows (点 溅 洇 白瓣 红瓣) of eight, 400 m before the camera, each about 14 mm of the screen's sheet
      const eye = REF, D = 400, Fmm = SCREEN.h / 2 / Math.tan(eye.fov / 2);
      const fams = ['dot', 'drop', 'blot', 'petal', 'red'] as const;
      const marks: Mark[] = fams.flatMap((family, r) =>
        Array.from({ length: 8 }, (_, c): Mark => {
          const q = [(20 + 40 * c - SCREEN.w / 2) / Fmm, (156 - 32 * r - SCREEN.h / 2) / Fmm];
          return { p: [eye.x + D * (eye.ax + q[0]), eye.y + D * (eye.ay + q[1]), eye.z - D], size: (14 / Fmm) * D, family, seed: c };
        }),
      );
      return { eye, placed: [lay(this.cliff, eye)!], scene: { focus: D / 0.6, marks }, note: '' };
    }
    if (id === 'hero') {
      // white petals (the film's hero) at the sizes the film shows them (px at 960 wide: screen mm × 3), 400 m out
      const eye = REF, D = 400, Fmm = SCREEN.h / 2 / Math.tan(eye.fov / 2);
      const at = (x: number, y: number, px: number, n: V3, a: V3, seed: number): Mark => {
        const q = [(x - SCREEN.w / 2) / Fmm, (y - SCREEN.h / 2) / Fmm];
        return { p: [eye.x + D * (eye.ax + q[0]), eye.y + D * (eye.ay + q[1]), eye.z - D], size: (px / 3 / Fmm) * D, family: 'petal', seed, n, a };
      };
      const up: V3 = [0, 1, 0], face: V3 = [0, 0, 1];
      const marks: Mark[] = [
        // face-on, small to large, on the paper
        ...[14, 18, 24, 32, 48, 76, 110].map((px, k) => at(132 + [0, 9, 20, 34, 52, 78, 118][k], 150, px, face, up, k)),
        // 40 px turning about its length (to edge-on), then in its plane
        ...[0, 30, 55, 70, 80, 88].map((deg, k) => {
          const r = (deg * Math.PI) / 180;
          return at(140 + 28 * k, 100, 40, [Math.sin(r), 0, Math.cos(r)], up, k + 2);
        }),
        ...[20, 60, 110, 160, 220, 300].map((deg, k) => {
          const r = (deg * Math.PI) / 180;
          return at(140 + 28 * k, 55, 40, face, [Math.sin(r), Math.cos(r), 0], k + 4);
        }),
        // on the dark
        ...[16, 24, 40, 76].map((px, k) => at(30 + 22 * k, 150 - 30 * k, px, face, up, k + 1)),
      ];
      return { eye, placed: [lay(this.cliff, eye)!], scene: { focus: D / 0.6, marks }, note: '' };
    }
    if (id === 'ink' || id === 'gust' || id === 'freeze') {
      const eye = REF;
      let snow: Snow;
      if (id === 'ink') snow = snowOf({ clock: (t) => t + 20 - SHOTS_FROM[i] });
      else if (id === 'gust') snow = snowOf({ clock: (t) => t - SHOTS_FROM[i], wind: GUST });
      else {
        const c = snowClock({ freeze: 1.5, restart: 4.2 });
        const D = 0.4 * eye.z;
        snow = snowOf({ clock: (t) => 10 + c.clock(t - SHOTS_FROM[i]), wave: { at: [eye.x + eye.ax * D, eye.y + eye.ay * D - 30, eye.z - D], from: 10 + c.from, speed: 0.45 * eye.z } });
      }
      return { eye, placed: [lay(this.cliff, eye)!], scene: { focus: eye.z, snow }, note: `focus ${eye.z.toFixed(0)} m` };
    }
    if (id === 'push') {
      const eye = this.push(lt);
      const tr = this.tiny.onScreen(eye, this.board.plan.box);
      const placed: Placed[] = [];
      if (tr) placed.push({ level: this.board, rect: tr, sheet: tr, shape: 0.95 + 1.05 * smooth(0.98, 1.1, tr.h / SCREEN.h), feather: 0.02 * tr.h });
      const far = lay(this.cliff, eye, tr ? { inset: { rect: tr, k: 1, shape: 0.95 + 1.05 * smooth(0.98, 1.1, tr.h / SCREEN.h) }, feather: 0.02 * tr.h } : {});
      if (far) placed.push(far);
      const focus = eye.z - this.tiny.z;
      return { eye, placed, scene: { focus, snow: snowOf({ clock: () => 7.3 }) }, note: `×${(this.tiny.mag(eye) / this.tiny.mag(REF)).toFixed(0)}  focus ${focus.toFixed(2)} m` };
    }
    if (id === 'petal') {
      const eye = PETAL_EYE, pose = flutter(lt);
      const focus = eye.z - pose.p[2];
      const mark = petalMark(pose, { seed: 2, reflect: { y: WATER_Y, k: 1 - smooth(6.2, 6.8, lt) } });
      return { eye, placed: [lay(water, eye)!], scene: { focus, marks: [mark] }, note: `petal ${(pose.p[1] - WATER_Y).toFixed(3)} m over the water` };
    }
    if (id === 'red') {
      const eye = RED_EYE;
      const marks: Mark[] = [0, 1, 2, 3, 4].map((k) => petalMark(tumbling(lt, k), { seed: k, red: true }));
      return { eye, placed: [lay(edgeCard, eye)!], scene: { focus: eye.z - 0.1, marks }, note: '' };
    }
    // far: drawing back from 8 mm of the board to all of it (31 → 699 m); six drops of 弹粉, 0.4 m, standing 2 … 24 m
    // before the dark — near and soft (洇) at first, then small and crisp, then below a pixel
    const eye = this.back(lt);
    const marks: Mark[] = [2, 5, 9, 14, 19, 24].map((z, k) => {
      const [x, y] = this.cliff.world([104 + 2.2 * k, 104 - 1.5 * k]);
      return { p: [x, y, z] as V3, size: 0.4, family: 'drop' as const, seed: k };
    });
    return { eye, placed: [lay(this.cliff, eye)!], scene: { focus: eye.z, snow: snowOf({ clock: (t) => t }), marks }, note: `focus ${eye.z.toFixed(0)} m` };
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const i = this.shotAt(f.t), lt = Math.max(0, f.frameTime - FLIGHTS_LAB_SHOTS[i].from);
    const s = this.shot(i, lt);
    const view = { cx: SCREEN.w / 2, cy: SCREEN.h / 2, field: SCREEN.w };
    const fl = this.flights.draw(enc, f, view, s.eye, s.scene);
    this.painting.draw(enc, target, f, view, s.placed.filter(Boolean), { exposure: 1.3 }, undefined, fl);
    if (Q.has('clean')) return;
    this.layer.resize(f.width, f.height);
    const sh = FLIGHTS_LAB_SHOTS[i];
    this.layer.draw(`${sh.id}|${lt.toFixed(3)}|${f.width}`, (g, W) => {
      const c = g as OffscreenCanvasRenderingContext2D, u = W / 1280;
      c.fillStyle = 'rgba(40,34,30,0.85)';
      c.font = `${20 * u}px "Songti SC", "STSong", serif`;
      c.textBaseline = 'top';
      c.fillText(`飞 · ${sh.label}`, 16 * u, 12 * u);
      c.font = `${13 * u}px "Songti SC", "STSong", serif`;
      c.fillText(sh.caption, 16 * u, 40 * u);
      c.font = `${11 * u}px Menlo, monospace`;
      c.textAlign = 'right';
      c.fillText(`t=${lt.toFixed(2)}s  ${s.note}`, W - 16 * u, 16 * u);
      c.textAlign = 'left';
    });
    this.painting.drawLayer(enc, target, this.layer);
  }
}

const SHOTS_FROM = FLIGHTS_LAB_SHOTS.map((s) => s.from);
