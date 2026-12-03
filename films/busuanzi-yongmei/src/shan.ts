// 山: the film's world in three dimensions, painted (films/busuanzi-yongmei/src/shaders/shan*.wgsl). The land — the cliff (百丈冰)
// with its fall, the gorge, the range of peaks round it to the horizon — is ray-marched for each pixel through the
// film's camera (stage.ts Eye: the same rays the cards are laid on, so they and it agree), and what each ray meets
// is painted as a painter would build it up: a wash in levels for its form, the brush's marks on the surface for its
// texture (皴, fixed where they lie, so nothing crawls as the camera moves), snow and ice left white, the mist and
// the cloud taking the ink away, the outline where a nearer form stands against a farther. The layer it makes is
// pigment, not colour: the painting (painting.wgsl) lays it into the paper among the cards by depth, through the
// same KM optics as the rest.
//
// The land's height is made once into two fields (the whole range coarse, the ground round the cliff fine), a strip
// a submission (a long GPU command starves the mini's window server: live.ts CHUNK_CELLS).

import { Uniforms, type Gpu } from '@runzhi/engine/core/gpu';
import { computePipeline } from '@runzhi/engine/core/shaders';
import type { FrameInfo } from '@runzhi/engine/render/scene';
import { SCREEN, type Eye } from './stage';

type V3 = [number, number, number];
type V4 = [number, number, number, number];

/** the fields (m): the ground round the cliff, and the range (its relief no finer than ~100 m: a peak's outline
 *  is the painter's, clean; the brush gives the rest) — out toward the range's view past the near masses that frame
 *  it (shan_common.wgsl NEAR_AT, to 6 km before the cliff; the field's edge sinks the land over its last 4 %) */
const NEAR = { x: -1600, z: -2400, w: 3200, h: 3200, n: 2048, oct: 9 };
const RANGE = { x: -24000, z: -44000, w: 48000, h: 52000, n: 6144, oct: 5 };
/** rows of a field made in one submission */
const STRIP = 256;

/** how the world is seen at a moment */
export interface ShanLook {
  /** toward the light (the moon by night, the sun by day), its strength (0 … 1) */
  key: V3;
  keyI: number;
  /** dawn (0 … 1: the world's own sky at dawn); the earth's shadow's top (m: lit above it; absent, none), its
   *  softness (m); the first light's warmth on what it reaches (0 … 1: 赭石 and 胭脂, 日照金山) */
  dawn?: number;
  shadowTop?: number;
  shadowSoft?: number;
  firstLight?: number;
  /** night (0 … 1); the world paints its own sky (the lab) or leaves it to the cards; snow cover (0 … 1) and the
   *  snow line on the range (m) */
  night: number;
  ownSky?: boolean;
  snow?: number;
  snowLine?: number;
  /** toward the moon and its disc's radius (rad), for the world's own sky */
  moon?: V3;
  moonR?: number;
  /** the valley's mist: density at its floor (1/m), its floor (m), scale height (m), drift (m) */
  fog?: V4;
  /** the cloud sea: its top (m), density (1/m), billows' size (m), how much (0 … 1) */
  sea?: V4;
  /** the storm's cloud: how much (0 … 1), how far it has opened (0 … 1), lightning (0 … 1), drift (m) */
  storm?: V4;
  /** the fall frozen (0 water … 1 ice) */
  ice?: number;
  /** the haze: how far off a thing is a third as dark (m) */
  haze?: number;
  /** where the land goes into the night (m: from there, over half as far again, it fades out and the sky's cards show
   *  where it was — the cliff alone against the sky, as the 百丈冰 painting has it); absent, never. Over how far it
   *  fades (m; absent, 0.6 × vanish) */
  vanish?: number;
  vanishSoft?: number;
  /** where that is measured from (m; absent, the eye) */
  vanishFrom?: V3;
  /** her red over the range: where from (x, z), how far it has gone (m), how much; and how far it has climbed the
   *  slopes from the cloud (0 … 1) */
  red?: V4;
  redClimb?: number;
  /** the range seen over the sea painted as a painter's mountains going back (0 … 1: 三远 — the middle rows grey,
   *  the far pale 花青, each by its height over the cloud and its big form) */
  yuan?: number;
  /** over the cloud sea, the horizon left to the paper: how much (0 … 1), up to how far over the level (rad) */
  horizon?: [number, number];
  /** the brush: a dab's cell on the screen (px at 960 wide); gains on the dabs' ink, the cloud's, the washes' */
  marks?: V4;
  /** the outline's width (px at 960 wide) and ink */
  line?: [number, number];
  /** a cold light down the ice fall: the height of its band's middle (m), its half-width (m), how much (0 … 1); how
   *  deep the fall's shade under it (0 … 1: above the band it is lit) */
  glint?: [number, number, number, number];
  /** debug: 1 the bare light, 2 the land from above */
  dbg?: number;
  /** debug, for timing: parts of the painting left out — a mask: 1 the air, 2 the shadows, 4 the occlusion, 8 the
   *  brush's dabs, 16 the light's own normals (the fine one for all), 32 all of it after the march, 64 the washes'
   *  levels (the tone laid smooth), 128 the snow, 256 the ice hung on the face */
  skip?: number;
}


export class Shan {
  private readonly shadeP: GPUComputePipeline;
  private readonly lineP: GPUComputePipeline;
  private readonly u: Uniforms;
  private readonly ul: Uniforms;
  private bufs: { w: number; h: number; ga: GPUTexture; gb: GPUTexture; gd: GPUTexture; out: GPUTexture } | null = null;

  private constructor(
    private readonly gpu: Gpu,
    readonly near: GPUTexture,
    readonly range: GPUTexture,
  ) {
    const d = gpu.device;
    this.shadeP = computePipeline(d, 'yongmei/shan.wgsl');
    this.lineP = computePipeline(d, 'yongmei/shan_line.wgsl');
    this.u = new Uniforms(d, 4 * 19, 'shan');
    this.ul = new Uniforms(d, 8, 'shan-line');
  }

  /** the world, its land made */
  static async create(gpu: Gpu): Promise<Shan> {
    const d = gpu.device;
    const field = (n: number, label: string) =>
      d.createTexture({ size: [n, n], format: 'r32float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, label });
    const near = field(NEAR.n, 'shan-near'), range = field(RANGE.n, 'shan-range');
    const pipe = computePipeline(d, 'yongmei/shan_land.wgsl');
    const u = new Uniforms(d, 8, 'shan-land');
    for (const [F, tex] of [[NEAR, near], [RANGE, range]] as const) {
      for (let row = 0; row < F.n; row += STRIP) {
        u.set(0, F.x, F.z, F.w, F.h).set(4, F.n, F.n, F.oct, row).upload();
        const enc = d.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0, d.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: u.buffer } }, { binding: 1, resource: tex.createView() }],
        }));
        pass.dispatchWorkgroups(Math.ceil(F.n / 8), Math.ceil(Math.min(STRIP, F.n - row) / 8));
        pass.end();
        d.queue.submit([enc.finish()]);
        await d.queue.onSubmittedWorkDone();
      }
    }
    return new Shan(gpu, near, range);
  }

  private buffers(w: number, h: number) {
    if (this.bufs && this.bufs.w === w && this.bufs.h === h) return this.bufs;
    if (this.bufs) for (const t of [this.bufs.ga, this.bufs.gb, this.bufs.gd, this.bufs.out]) t.destroy();
    const d = this.gpu.device, use = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
    const tex = (format: GPUTextureFormat, label: string) => d.createTexture({ size: [w, h], format, usage: use, label });
    this.bufs = {
      w, h, ga: tex('rgba16float', 'shan-ga'), gb: tex('rgba16float', 'shan-gb'), gd: tex('rg32float', 'shan-gd'),
      out: tex('rgba32uint', 'shan-out'),
    };
    return this.bufs;
  }

  /** the world as eye e sees it at frame f, painted: its layer at the frame's size, as the painting takes it
   *  (painting.wgsl's world: its pigments, how much of what lies behind it it hides, how far it is) */
  draw(enc: GPUCommandEncoder, f: FrameInfo, e: Eye, k: ShanLook): GPUTexture {
    const W = f.width, H = f.height, B = this.buffers(W, H), d = this.gpu.device;
    const px = W / 960;
    const mk = k.marks ?? [4.5, 1, 1, 1];
    const moon = k.moon ?? [0, 0, -1];
    this.u
      .set(0, W, H, f.jitter[0], f.jitter[1])
      .set(4, e.x, e.y, e.z, Math.tan(e.fov / 2))
      .set(8, e.ax, e.ay, e.roll ?? 0, f.t)
      .set(12, ...k.key, k.keyI)
      .set(16, k.dawn ?? 0, k.shadowTop ?? -1e5, k.shadowSoft ?? 30, k.firstLight ?? 0)
      .set(20, k.night, k.ownSky ? 1 : 0, k.snowLine ?? 650, k.snow ?? 0)
      .set(24, ...moon, k.moonR ?? 0)
      .set(28, ...(k.fog ?? [0, 0, 1, 0]))
      .set(32, ...(k.sea ?? [0, 0, 1, 0]))
      .set(36, ...(k.storm ?? [0, 0, 0, 0]))
      .set(40, k.ice ?? 1, k.haze ?? 9000, k.vanish ?? 1e7, k.vanishSoft ?? 0.6 * (k.vanish ?? 1e7))
      .set(44, ...(k.red ?? [0, 0, 0, 0]))
      .set(48, mk[0] * px, mk[1], mk[2], mk[3])
      .set(52, NEAR.x, NEAR.z, NEAR.w, NEAR.h)
      .set(56, RANGE.x, RANGE.z, RANGE.w, RANGE.h)
      .set(60, k.dbg ?? 0, k.skip ?? 0, 0, 0)
      .set(64, ...(k.vanishFrom ?? [0, 0, 0]), k.vanishFrom ? 1 : 0)
      .set(68, ...(k.glint ?? [0, 1, 0, 0]))
      .set(72, ...(k.horizon ?? [0, 0.05]), k.redClimb ?? 0, k.yuan ?? 0)
      .upload();
    const [lw, li] = k.line ?? [2.2, 0.35];
    this.ul.set(0, W, H, lw * px, li).upload();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.shadeP);
    pass.setBindGroup(0, d.createBindGroup({
      layout: this.shadeP.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.u.buffer } },
        { binding: 1, resource: this.near.createView() },
        { binding: 2, resource: this.range.createView() },
        { binding: 3, resource: B.ga.createView() },
        { binding: 4, resource: B.gb.createView() },
        { binding: 5, resource: B.gd.createView() },
      ],
    }));
    pass.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
    pass.setPipeline(this.lineP);
    pass.setBindGroup(0, d.createBindGroup({
      layout: this.lineP.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ul.buffer } },
        { binding: 1, resource: B.ga.createView() },
        { binding: 2, resource: B.gb.createView() },
        { binding: 3, resource: B.gd.createView() },
        { binding: 4, resource: B.out.createView() },
      ],
    }));
    pass.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
    pass.end();
    return B.out;
  }
}

/** a direction from its azimuth (deg, from −z toward +x: 0 straight into the picture) and elevation (deg) */
export function dirOf(az: number, el: number): V3 {
  const a = (az * Math.PI) / 180, b = (el * Math.PI) / 180;
  return [Math.cos(b) * Math.sin(a), Math.sin(b), -Math.cos(b) * Math.cos(a)];
}

/** the screen's sheet, for the lab's notes */
export const SHEET = SCREEN;
