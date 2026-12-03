// Texture-space light transport through a paper sheet (see media/paper_light.wgsl).
//
// E   : direct key irradiance on the fiber relief (r) and ambient occlusion (g), full res
// E1  : E diffused with σ ≈ 30 µm (half res)  — light spreading within a fiber layer
// E2  : E diffused with σ ≈ 120 µm (1/8 res)  — light spreading through the whole sheet
// Recomputed only when the light or the paper changes.

import { Uniforms, type Gpu } from '../core/gpu';
import { generateMips, mipCount } from '../core/mips';
import { shaderModule } from '../core/shaders';
import type { V3 } from '../render/lens';
import type { Paper } from './paper';

export interface PaperLightSpec {
  L: V3;
  /** penumbra growth per mm of occluder distance (area light + in-fiber scattering) */
  soft: number;
  hScale: number;
  hCap: number;
}

export class PaperLight {
  readonly E: GPUTexture;
  readonly E1: GPUTexture;
  readonly E2: GPUTexture;
  private tmp1: GPUTexture;
  private tmp2: GPUTexture;
  private key = '';
  private lightPipe: GPUComputePipeline;
  private blurPipe: GPUComputePipeline;
  private lu: Uniforms;
  private bu: Uniforms[] = [];
  private sampler: GPUSampler;

  constructor(
    private gpu: Gpu,
    readonly paper: Paper,
  ) {
    const d = gpu.device;
    const { texW, texH } = paper.spec;
    const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;
    const mk = (w: number, h: number, label: string, mips = 1) =>
      d.createTexture({ size: [Math.max(1, w), Math.max(1, h)], format: 'rgba16float', usage, mipLevelCount: mips, label });
    this.E = mk(texW, texH, 'paperE', mipCount(texW, texH));
    this.E1 = mk(texW >> 1, texH >> 1, 'paperE1');
    this.tmp1 = mk(texW >> 1, texH >> 1, 'paperE1tmp');
    this.E2 = mk(texW >> 3, texH >> 3, 'paperE2');
    this.tmp2 = mk(texW >> 3, texH >> 3, 'paperE2tmp');
    this.lightPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shaderModule(d, 'media/paper_light.wgsl'), entryPoint: 'main' }, label: 'paper-light' });
    this.blurPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shaderModule(d, 'util/blur.wgsl'), entryPoint: 'main' }, label: 'blur' });
    this.lu = new Uniforms(d, 12, 'paper-light');
    for (let i = 0; i < 4; i++) this.bu.push(new Uniforms(d, 4, 'blur'));
    this.sampler = d.createSampler({
      addressModeU: paper.seamless ? 'repeat' : 'clamp-to-edge',
      addressModeV: paper.seamless ? 'repeat' : 'clamp-to-edge',
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
    });
  }

  /** Encode the transport passes if the light changed since last time. */
  update(enc: GPUCommandEncoder, s: PaperLightSpec) {
    const key = JSON.stringify(s);
    if (key === this.key) return;
    this.key = key;
    const d = this.gpu.device;
    const p = this.paper.spec;
    this.lu.set(0, p.roi.x, p.roi.y, p.roi.w, p.roi.h).set(4, p.texW, p.texH, s.hScale, s.hCap).set(8, ...s.L, s.soft).upload();
    {
      const pass = enc.beginComputePass({ label: 'paper-light' });
      pass.setPipeline(this.lightPipe);
      pass.setBindGroup(0, d.createBindGroup({
        layout: this.lightPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.lu.buffer } },
          { binding: 1, resource: this.paper.a.createView() },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: this.E.createView({ baseMipLevel: 0, mipLevelCount: 1 }) },
        ],
      }));
      pass.dispatchWorkgroups(Math.ceil(p.texW / 16), Math.ceil(p.texH / 16));
      pass.end();
    }
    generateMips(d, this.E, enc);
    const texMm = p.roi.w / p.texW;
    const wrap = this.paper.seamless ? 1 : 0;
    // σ in texels of the level being blurred
    this.blur(enc, this.E.createView({ baseMipLevel: 1, mipLevelCount: 1 }), this.tmp1, this.E1, 0.030 / (texMm * 2), wrap, 0);
    this.blur(enc, this.E.createView({ baseMipLevel: 3, mipLevelCount: 1 }), this.tmp2, this.E2, 0.120 / (texMm * 8), wrap, 2);
  }

  private blur(enc: GPUCommandEncoder, src: GPUTextureView, tmp: GPUTexture, dst: GPUTexture, sigma: number, wrap: number, ui: number) {
    const d = this.gpu.device;
    const passes: [GPUTextureView, GPUTexture, [number, number]][] = [
      [src, tmp, [1, 0]],
      [tmp.createView(), dst, [0, 1]],
    ];
    passes.forEach(([from, to, dir], k) => {
      const u = this.bu[ui + k];
      u.set(0, dir[0], dir[1], Math.max(0.5, sigma), wrap).upload();
      const pass = enc.beginComputePass({ label: 'blur' });
      pass.setPipeline(this.blurPipe);
      pass.setBindGroup(0, d.createBindGroup({
        layout: this.blurPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: u.buffer } },
          { binding: 1, resource: from },
          { binding: 2, resource: to.createView() },
        ],
      }));
      pass.dispatchWorkgroups(Math.ceil(to.width / 16), Math.ceil(to.height / 16));
      pass.end();
    });
  }
}
