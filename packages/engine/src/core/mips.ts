// Mip-chain generation for float textures (box filter, render-pass based).

import { fullscreenPipeline } from './shaders';

const pipes = new Map<string, GPURenderPipeline>();

export function mipCount(w: number, h: number) {
  return Math.floor(Math.log2(Math.max(w, h))) + 1;
}

export function generateMips(device: GPUDevice, tex: GPUTexture, enc?: GPUCommandEncoder) {
  let pipe = pipes.get(tex.format);
  if (!pipe) {
    pipe = fullscreenPipeline(device, 'util/downsample.wgsl', tex.format);
    pipes.set(tex.format, pipe);
  }
  const own = !enc;
  const e = enc ?? device.createCommandEncoder({ label: 'mips' });
  for (let level = 1; level < tex.mipLevelCount; level++) {
    const src = tex.createView({ baseMipLevel: level - 1, mipLevelCount: 1 });
    const dst = tex.createView({ baseMipLevel: level, mipLevelCount: 1 });
    const pass = e.beginRenderPass({ colorAttachments: [{ view: dst, loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: src }] }));
    pass.draw(3);
    pass.end();
  }
  if (own) device.queue.submit([e.finish()]);
}
