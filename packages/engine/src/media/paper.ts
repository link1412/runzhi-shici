// Procedural xuan paper (宣纸).
//
// A sheet is generated once: hundreds of thousands of curved fibers (bark,
// straw, fines) are splatted into float maps at the requested texel size, then
// finalized into two textures that both the renderer (appearance, relief) and
// the ink simulation (permeability, pinning, anisotropy) read. Same maps for
// both, so ink always follows the fibers you can see.
//
// The fiber layout is a periodic tile (`widthMm × heightMm`). A region of
// interest (`roi`) renders any window of that same layout at any resolution,
// so a macro close-up and a wider view show the very same fibers.

import { Uniforms, type Gpu } from '../core/gpu';
import { generateMips, mipCount } from '../core/mips';
import { shaderModule } from '../core/shaders';

export interface PaperSpec {
  /** tile size, millimetres (the layout repeats with this period) */
  widthMm: number;
  heightMm: number;
  /** texture resolution */
  texW: number;
  texH: number;
  seed: number;
  /** window of the layout to render, mm (default: the whole tile, seamless) */
  roi?: { x: number; y: number; w: number; h: number };
  /** fibers per mm² (≈ 260 gives a ~5-layer mat, the grammage of a 单宣) */
  density?: number;
  laidSpacingMm?: number;
  chainSpacingMm?: number;
  laidStrength?: number;
  /** floc (fiber clouds) size, mm */
  flocMm?: number;
  /** 0 = uniform sheet, 1 = strongly clouded (handmade 生宣) */
  flocStrength?: number;
}

const SEGS = 24;
const SEG_BYTES = 48;

export class Paper {
  readonly a: GPUTexture;
  readonly b: GPUTexture;
  readonly spec: Required<PaperSpec>;

  constructor(
    private gpu: Gpu,
    spec: PaperSpec,
  ) {
    const s = {
      density: 260, laidSpacingMm: 1.35, chainSpacingMm: 24, laidStrength: 1, flocMm: 2.4, flocStrength: 0.8,
      roi: { x: 0, y: 0, w: spec.widthMm, h: spec.heightMm },
      ...spec,
    };
    // spacings must divide the tile for the line mask to be periodic
    s.laidSpacingMm = s.heightMm / Math.max(1, Math.round(s.heightMm / s.laidSpacingMm));
    s.chainSpacingMm = s.widthMm / Math.max(1, Math.round(s.widthMm / s.chainSpacingMm));
    this.spec = s;
    const usage =
      GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT;
    const { texW, texH } = s;
    const mipLevelCount = mipCount(texW, texH);
    this.a = gpu.device.createTexture({ size: [texW, texH], format: 'rgba16float', usage, mipLevelCount, label: 'paperA' });
    this.b = gpu.device.createTexture({ size: [texW, texH], format: 'rgba16float', usage, mipLevelCount, label: 'paperB' });
  }

  /** texels per millimetre */
  get scale() {
    return this.spec.texW / this.spec.roi.w;
  }

  /** true when the textures cover exactly one tile (sample with repeat addressing) */
  get seamless() {
    const { roi, widthMm, heightMm } = this.spec;
    return roi.x === 0 && roi.y === 0 && roi.w === widthMm && roi.h === heightMm;
  }

  generate() {
    const d = this.gpu.device;
    const s = this.spec;
    const count = Math.round(s.widthMm * s.heightMm * s.density);
    const segBuf = d.createBuffer({ size: count * SEGS * SEG_BYTES, usage: GPUBufferUsage.STORAGE, label: 'fiber-segs' });
    const floc: [number, number] = [Math.max(1, Math.round(s.widthMm / s.flocMm)), Math.max(1, Math.round(s.heightMm / s.flocMm))];

    const g = new Uniforms(d, 16, 'paper-gen');
    g.set(0, s.widthMm, s.heightMm, s.texW, s.texH)
      .set(4, s.roi.x, s.roi.y, s.roi.w, s.roi.h)
      .set(8, floc[0], floc[1])
      .setU32(10, s.seed)
      .setU32(11, count)
      .set(12, s.laidSpacingMm, s.chainSpacingMm, s.laidStrength, s.flocStrength)
      .upload();

    const mod = shaderModule(d, 'media/paper_fibers.wgsl');
    const genPipe = d.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint: 'gen' }, label: 'paper-gen' });
    const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
    const splatPipe = d.createRenderPipeline({
      layout: 'auto',
      label: 'paper-splat',
      vertex: { module: mod, entryPoint: 'vs_seg' },
      fragment: {
        module: mod,
        entryPoint: 'fs_seg',
        targets: [
          { format: 'rgba32float', blend: { color: add, alpha: add } },
          { format: 'rgba32float', blend: { color: add, alpha: add } },
        ],
      },
      primitive: { topology: 'triangle-list' },
    });
    const mkSplat = (label: string) =>
      d.createTexture({ size: [s.texW, s.texH], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label });
    const splat = mkSplat('paper-splat0');
    const splat1 = mkSplat('paper-splat1');

    const enc = d.createCommandEncoder({ label: 'paper' });
    {
      const pass = enc.beginComputePass();
      pass.setPipeline(genPipe);
      pass.setBindGroup(0, d.createBindGroup({
        layout: genPipe.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: g.buffer } }, { binding: 1, resource: { buffer: segBuf } }],
      }));
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
    }
    {
      const pass = enc.beginRenderPass({
        colorAttachments: [
          { view: splat.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
          { view: splat1.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
        ],
      });
      pass.setPipeline(splatPipe);
      pass.setBindGroup(0, d.createBindGroup({
        layout: splatPipe.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: g.buffer } }, { binding: 2, resource: { buffer: segBuf } }],
      }));
      pass.draw(6, count * SEGS * 9); // 3×3 tile copies for seamless wrap
      pass.end();
    }
    {
      const post = d.createComputePipeline({ layout: 'auto', compute: { module: shaderModule(d, 'media/paper_post.wgsl'), entryPoint: 'main' }, label: 'paper-post' });
      const pu = new Uniforms(d, 12, 'paper-post');
      pu.set(0, s.widthMm, s.heightMm, s.texW, s.texH)
        .set(4, s.roi.x, s.roi.y, s.roi.w, s.roi.h)
        .set(8, s.seed, this.seamless ? 1 : 0)
        .upload();
      const pass = enc.beginComputePass();
      pass.setPipeline(post);
      pass.setBindGroup(0, d.createBindGroup({
        layout: post.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: pu.buffer } },
          { binding: 1, resource: splat.createView() },
          { binding: 2, resource: splat1.createView() },
          { binding: 3, resource: this.a.createView({ baseMipLevel: 0, mipLevelCount: 1 }) },
          { binding: 4, resource: this.b.createView({ baseMipLevel: 0, mipLevelCount: 1 }) },
        ],
      }));
      pass.dispatchWorkgroups(Math.ceil(s.texW / 16), Math.ceil(s.texH / 16));
      pass.end();
    }
    generateMips(d, this.a, enc);
    generateMips(d, this.b, enc);
    d.queue.submit([enc.finish()]);
    return d.queue.onSubmittedWorkDone().then(() => {
      segBuf.destroy();
      splat.destroy();
      splat1.destroy();
    });
  }
}
