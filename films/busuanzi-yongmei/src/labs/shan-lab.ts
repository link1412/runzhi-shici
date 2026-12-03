// 山 (?lab=shan; films/busuanzi-yongmei/src/shan.ts): the film's world in three dimensions, painted, on a silent timeline — the
// shots the 3-D world is for, each a slow move so the brush's marks are seen to stay on the rock:
//   map     the land from straight above (its fields: the range, the ground round the cliff)
//   cliff   百丈冰: the whole cliff under the moon, from the hanging framing (REF), craning up a little
//   climb   up the face beside the fall, close: the pillars going by
//   top     the cliff's top where the plum stands, close, the moon beyond
//   storm   in the gorge before the cliff, the storm's cloud opening on it
//   rise    from the valley's floor up the gorge to the cliff (the film's rise)
//   range   万山: far back and high over the sea of cloud at sunrise, a long lens, the cliff a small peak among them
//   light   the range in the bare light (no painting), to judge the land itself
//   view    the film's pull-back's end: about the cliff's top, its face in the sea of cloud, the range behind
//   &clean  no captions

import type { Gpu } from '@runzhi/engine/core/gpu';
import { ease } from '@runzhi/engine/core/curves';
import { dirOf, Shan, type ShanLook } from '../shan';
import { eyeOf, FOV0, K, REF, type Eye } from '../stage';
import { PaintingPass, PaintKit } from '@runzhi/engine/paint/frame/live';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';

const Q = new URLSearchParams(location.search);
type V3 = [number, number, number];

interface LabShot {
  id: string;
  label: string;
  caption: string;
  dur: number;
}
const SHOTS: LabShot[] = [
  { id: 'map', label: '地图', caption: '从正上方看地:整片山脉(粗)与崖周围(细)', dur: 1 },
  { id: 'cliff', label: '百丈冰', caption: '月下全崖,挂轴的取景,慢慢升', dur: 4 },
  { id: 'climb', label: '攀', caption: '贴着崖面沿冰瀑升:石柱从身边过去', dur: 4 },
  { id: 'top', label: '崖顶', caption: '崖顶梅所在的地方,近看,月在远处', dur: 3 },
  { id: 'storm', label: '暴云', caption: '峡谷里,崖前的暴云打开', dur: 4 },
  { id: 'rise', label: '升', caption: '从谷底沿峡谷升到全崖', dur: 4 },
  { id: 'range', label: '万山', caption: '远而高,长焦:日出时的云海与群山,崖是其中一座小峰', dur: 4 },
  { id: 'light', label: '素光', caption: '同一片山,只有光(不画),看地形本身', dur: 2 },
  { id: 'view', label: '万山·片', caption: '片里拉回的终点:与崖顶齐高,崖面在云海里,群山在后', dur: 4 },
];
export const SHAN_LAB_SHOTS = (() => {
  let t = 0;
  return SHOTS.map((s) => {
    const shot = { id: `shan-${s.id}`, label: s.label, caption: s.caption, from: t, to: t + s.dur };
    t = shot.to;
    return shot;
  });
})();

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const mixEye = (a: Eye, b: Eye, u: number): Eye => ({
  x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u),
  fov: 2 * Math.atan(Math.exp(lerp(Math.log(Math.tan(a.fov / 2)), Math.log(Math.tan(b.fov / 2)), u))),
  ax: lerp(a.ax, b.ax, u), ay: lerp(a.ay, b.ay, u),
});
/** the eye at (x, y, z) looking at the point (tx, ty, tz) by its lens's shift (it never turns), field of view fov */
const lookAt = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = FOV0): Eye => ({
  x, y, z, fov, ax: (tx - x) / (z - tz), ay: (ty - y) / (z - tz),
});

/** the moon as the 百丈冰 hangs it (bingya MOON, seen from REF), and the light it gives (higher, for the rock's tops) */
const MOON_DIR: V3 = (() => {
  const v = [0.378, 0.213, -1], n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
})();
/** (the light the painter gives the night: from the right and a little before the face — the right edge of each
 *  pillar lit, the face itself in shade — where the moon in the sky is behind the cliff) */
const MOON_KEY = dirOf(100, 28);
/** (the night's mist at the foot, dense: it takes the cliff's foot into white, as the paintings leave it) */
const FOG: [number, number, number, number] = [0.02, -5, 40, 0];
const NIGHT: ShanLook = {
  key: MOON_KEY, keyI: 0.9, night: 1, ownSky: true, snow: 1, moon: MOON_DIR, moonR: 0.012, fog: FOG, vanish: 1300,
};

export class ShanLabScene implements Scene {
  readonly id = 'shan-lab';
  private kit!: PaintKit;
  private painting!: PaintingPass;
  private shan!: Shan;
  private layer!: TextLayer;

  async init(gpu: Gpu) {
    this.kit = await PaintKit.load(gpu);
    this.painting = new PaintingPass(this.kit);
    this.shan = await Shan.create(gpu);
    this.layer = new TextLayer(gpu.device, 1280, 720);
  }

  update() {}

  private shotAt(t: number) {
    for (let i = 0; i < SHAN_LAB_SHOTS.length; i++) if (t < SHAN_LAB_SHOTS[i].to || i === SHAN_LAB_SHOTS.length - 1) return i;
    return 0;
  }

  /** a shot's eye and look at its own time lt (u: its share of the shot, eased) */
  private shot(i: number, lt: number): { eye: Eye; look: ShanLook } {
    const id = SHOTS[i].id, u = ease.inOutSine(Math.min(1, lt / SHOTS[i].dur));
    if (id === 'map') return { eye: REF, look: { ...NIGHT, ownSky: false, fog: undefined, dbg: 2, key: dirOf(-30, 40), night: 0, vanish: 1e7 } };
    if (id === 'cliff') {
      const a = eyeOf({ x: 0, y: K * 70, h: K * 180, z: 0, fov: FOV0 }), b = eyeOf({ x: 0, y: K * 78, h: K * 176, z: 0, fov: FOV0, oy: 40 });
      return { eye: mixEye(a, b, u), look: { ...NIGHT, fog: [FOG[0], FOG[1], FOG[2], 30 * lt] } };
    }
    if (id === 'climb') {
      // (beside the fall, 150 m out from the face, rising from near its foot to over half way, looking a little up)
      const a = lookAt(-75, 40, 150, -30, 90, 0, (50 * Math.PI) / 180), b = lookAt(-60, 250, 135, -25, 300, 0, (50 * Math.PI) / 180);
      return { eye: mixEye(a, b, u), look: { ...NIGHT, fog: [FOG[0], FOG[1], FOG[2], 30 * lt] } };
    }
    if (id === 'top') {
      const a = lookAt(10, 360, 90, 40, 352, 0, (40 * Math.PI) / 180), b = lookAt(20, 358, 60, 40, 352, 0, (40 * Math.PI) / 180);
      return { eye: mixEye(a, b, u), look: { ...NIGHT } };
    }
    if (id === 'storm') {
      const a = lookAt(0, 150, 900, 0, 200, 0), b = lookAt(0, 190, 820, 0, 200, 0);
      return { eye: mixEye(a, b, u), look: { ...NIGHT, storm: [1, 0.15 + 0.75 * u, 0, 40 * lt], snow: 1 } };
    }
    if (id === 'rise') {
      const a = lookAt(30, 25, 1100, 0, 120, 0, (40 * Math.PI) / 180), b = eyeOf({ x: 0, y: K * 75, h: K * 180, z: 0, fov: FOV0 });
      return { eye: mixEye(a, b, u), look: { ...NIGHT, fog: [FOG[0], FOG[1], FOG[2], 40 * lt] } };
    }
    // the range at sunrise: the sun behind the camera (the cliff faces 110°, the sun rises at 117°) and low — given
    // a little from the left, for the forms; the earth's shadow sinking down the peaks. A long lens: the rows stacked
    // (万山红遍, as 李可染 stacks it: high and far back, a long lens — the rows of the range packed up the frame to
    // near its top, the cloud lying between them, the cliff in the lower middle)
    // (the film's pull-back's end, 万山: 10 km out and 1.4 km up, a 12° lens — the cliff at the foot of the frame, the
    // rows stacked over it to the snow giants; 'view': nearer, 16°)
    const fov = ((id === 'view' ? 16 : 12) * Math.PI) / 180;
    const a = id === 'view' ? lookAt(0, 1150, 7500, 0, 750, -4000, fov) : lookAt(0, 1400, 10000, 0, 950, -4000, fov);
    const b = id === 'view' ? lookAt(-60, 1130, 7300, 0, 750, -4000, fov) : lookAt(-120, 1380, 9700, 0, 950, -4000, fov);
    const sun = dirOf(-135, 8);
    const look: ShanLook = {
      key: sun, keyI: 1, night: 0, ownSky: true, snow: 1, shadowTop: lerp(1500, 300, u), shadowSoft: 140, firstLight: 1,
      sea: [Number(Q.get('sea') ?? 110), 0, 110, 1], haze: 12000, marks: [6, 1, 1, 1], dawn: 1, snowLine: Number(Q.get('sl') ?? 1800),
      // (her red: in the shot's second half, from the plum on the cliff's top out over the range)
      red: [41.7, 0, 30000 * Math.max(0, 2 * u - 1) ** 1.6, u > 0.5 ? 1 : 0],
    };
    if (id === 'light') look.dbg = 1;
    return { eye: mixEye(a, b, id === 'light' ? 0 : u), look };
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const i = this.shotAt(f.t), lt = f.t - SHAN_LAB_SHOTS[i].from;
    const shot = this.shot(i, lt);
    // (a framing to try: &eye=x,y,z,tx,ty,tz,fov° — the eye at x, y, z looking at tx, ty, tz; &red=r — her red gone r m;
    // &st=m — the earth's shadow's top; &haze=m)
    const ov = Q.get('eye')?.split(',').map(Number);
    const eye = ov && ov.length >= 7 ? lookAt(ov[0], ov[1], ov[2], ov[3], ov[4], ov[5], (ov[6] * Math.PI) / 180) : shot.eye;
    const look = { ...shot.look };
    if (Q.has('red')) look.red = [41.7, 0, Number(Q.get('red')), 1];
    if (Q.has('st')) look.shadowTop = Number(Q.get('st'));
    if (Q.has('haze')) look.haze = Number(Q.get('haze'));
    const world = this.shan.draw(enc, f, eye, look);
    const view = { cx: 160, cy: 90, field: 320, roll: eye.roll ?? 0 };
    this.painting.draw(enc, target, f, view, [], { night: look.night, exposure: 1.3 }, undefined, undefined, null, world);
    if (Q.has('clean')) return;
    this.layer.resize(f.width, f.height);
    const s = SHOTS[i];
    this.layer.draw(`${s.id}|${f.t.toFixed(2)}|${f.width}`, (g0, W, H) => {
      const g = g0 as OffscreenCanvasRenderingContext2D, k = H / 1080;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(0, H - 44 * k, W, 44 * k);
      g.fillStyle = 'rgba(240,236,226,0.92)';
      g.font = `${19 * k}px "PingFang SC", sans-serif`;
      g.textBaseline = 'middle';
      g.fillText(`${f.t.toFixed(2)}s  ${s.label}  ${s.caption}`, 18 * k, H - 22 * k);
      g.textAlign = 'right';
      g.fillText(`eye ${eye.x.toFixed(0)}, ${eye.y.toFixed(0)}, ${eye.z.toFixed(0)} m`, W - 18 * k, H - 22 * k);
      g.textAlign = 'left';
    });
    this.painting.drawLayer(enc, target, this.layer);
  }
}
