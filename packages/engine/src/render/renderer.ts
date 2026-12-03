// Frame assembly: update simulations, render visible clips, composite, present.

import { RT_USAGE, TexturePool, Uniforms, type Gpu } from '../core/gpu';
import { computePipeline, fullscreenPipeline } from '../core/shaders';
import type { Film } from '../film/film';
import type { FrameInfo, Scene } from './scene';

export const HDR_FORMAT: GPUTextureFormat = 'rgba16float';

export class Renderer {
  readonly pool: TexturePool;
  private blendPipe!: GPURenderPipeline;
  private presentPipes = new Map<GPUTextureFormat, GPURenderPipeline>();
  private accumPipe!: GPUComputePipeline;
  private resolvePipe!: GPURenderPipeline;
  private presentU: Uniforms;
  private blendU: Uniforms[] = [];
  private accumU: Uniforms;
  private resolveU: Uniforms;
  private accBuf: GPUBuffer | null = null;
  private accSize = 0;

  constructor(
    readonly gpu: Gpu,
    readonly film: Film,
  ) {
    this.pool = new TexturePool(gpu.device);
    this.presentU = new Uniforms(gpu.device, 4, 'present');
    this.accumU = new Uniforms(gpu.device, 4, 'accum');
    this.resolveU = new Uniforms(gpu.device, 4, 'resolve');
  }

  get scenes(): Scene[] {
    return [...new Set(this.film.clips.map((c) => c.scene))];
  }

  async init() {
    const d = this.gpu.device;
    this.blendPipe = fullscreenPipeline(d, 'post/blend.wgsl', HDR_FORMAT);
    this.accumPipe = computePipeline(d, 'post/accum.wgsl');
    this.resolvePipe = fullscreenPipeline(d, 'post/resolve.wgsl', 'rgba32float');
    for (const s of this.scenes) await s.init(this.gpu);
  }

  private presentPipe(format: GPUTextureFormat) {
    let p = this.presentPipes.get(format);
    if (!p) {
      p = fullscreenPipeline(this.gpu.device, 'post/present.wgsl', format);
      this.presentPipes.set(format, p);
    }
    return p;
  }

  /** Let the scenes simulating at film time t get ready for its frame (Scene.prepare; `then`: a video's next). */
  async prepare(t: number, then?: number) {
    const seen = new Set<Scene>();
    for (const c of this.film.simulating(t)) {
      if (seen.has(c.scene)) continue;
      seen.add(c.scene);
      await c.scene.prepare?.(t, then);
    }
  }

  /** Before an exported frame: let the scenes simulating at f.t catch up what they read back (Scene.settle). */
  async settle(f: FrameInfo) {
    const seen = new Set<Scene>();
    for (const c of this.film.simulating(f.t)) {
      if (seen.has(c.scene) || !c.scene.settle) continue;
      seen.add(c.scene);
      await c.scene.settle(f);
    }
  }

  /** Render the film at f.t into a pooled HDR texture (valid until pool.releaseAll()). */
  renderHDR(enc: GPUCommandEncoder, f: FrameInfo): GPUTexture {
    const seen = new Set<Scene>();
    for (const c of this.film.simulating(f.t)) {
      if (seen.has(c.scene)) continue;
      seen.add(c.scene);
      c.scene.update(enc, f);
    }
    const vis = this.film.visible(f.t);
    let acc: GPUTexture | null = null;
    let bi = 0;
    for (const { clip, opacity } of vis) {
      if (opacity <= 0) continue;
      const tex = this.pool.acquire(f.width, f.height, HDR_FORMAT, RT_USAGE, `clip:${clip.id}`);
      clip.scene.render(enc, f, tex.createView());
      if (!acc && opacity >= 1 && !clip.over) acc = tex;
      else acc = this.blend(enc, acc ?? this.black(enc, f), tex, opacity, bi++, clip.over);
    }
    return acc ?? this.black(enc, f);
  }

  private black(enc: GPUCommandEncoder, f: FrameInfo) {
    const tex = this.pool.acquire(f.width, f.height, HDR_FORMAT, RT_USAGE, 'black');
    enc.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] }).end();
    return tex;
  }

  private blend(enc: GPUCommandEncoder, a: GPUTexture, b: GPUTexture, opacity: number, i: number, over = false) {
    const d = this.gpu.device;
    while (this.blendU.length <= i) this.blendU.push(new Uniforms(d, 4, 'blend'));
    const u = this.blendU[i];
    u.set(0, opacity, over ? 1 : 0).upload();
    const out = this.pool.acquire(a.width, a.height, HDR_FORMAT, RT_USAGE, 'blend');
    const bg = d.createBindGroup({
      layout: this.blendPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: a.createView() },
        { binding: 1, resource: b.createView() },
        { binding: 2, resource: { buffer: u.buffer } },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: out.createView(), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.blendPipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    return out;
  }

  /** Encode HDR → display values (+dither) into `view` of `format`. */
  present(enc: GPUCommandEncoder, hdr: GPUTexture, view: GPUTextureView, format: GPUTextureFormat, frame: number, exposure = 1) {
    const levels = format === 'rgb10a2unorm' ? 1023 : 255;
    this.presentU.set(0, exposure, levels, frame % 4096, 0).upload();
    const pipe = this.presentPipe(format);
    const bg = this.gpu.device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: hdr.createView() },
        { binding: 1, resource: { buffer: this.presentU.buffer } },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(pipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
  }

  // --- sub-frame accumulation (offline) -----------------------------------

  private ensureAcc(w: number, h: number) {
    const bytes = w * h * 16;
    if (this.accBuf && this.accSize === bytes) return this.accBuf;
    this.accBuf?.destroy();
    this.accBuf = this.gpu.device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE, label: 'accum' });
    this.accSize = bytes;
    return this.accBuf;
  }

  /** Add `hdr` into the accumulation buffer. One call per submitted encoder (uniforms are rewritten each call). */
  accumulate(enc: GPUCommandEncoder, hdr: GPUTexture, first: boolean) {
    const w = hdr.width, h = hdr.height;
    const buf = this.ensureAcc(w, h);
    const u = this.accumU;
    u.setU32(0, w).setU32(1, h).setU32(2, first ? 1 : 0).upload();
    const bg = this.gpu.device.createBindGroup({
      layout: this.accumPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: hdr.createView() },
        { binding: 1, resource: { buffer: buf } },
        { binding: 2, resource: { buffer: u.buffer } },
      ],
    });
    const pass = enc.beginComputePass();
    pass.setPipeline(this.accumPipe);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(w / 16), Math.ceil(h / 16));
    pass.end();
  }

  resolve(enc: GPUCommandEncoder, w: number, h: number, count: number): GPUTexture {
    const out = this.pool.acquire(w, h, 'rgba32float', RT_USAGE, 'resolved');
    this.resolveU.set(0, w, 1 / count).upload();
    const bg = this.gpu.device.createBindGroup({
      layout: this.resolvePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ensureAcc(w, h) } },
        { binding: 1, resource: { buffer: this.resolveU.buffer } },
      ],
    });
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: out.createView(), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.resolvePipe);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    return out;
  }
}
