// The bodies of the film's cards (yongmei/painting.wgsl; films/busuanzi-yongmei/src/stage.ts): what a card's painted things fill —
// the cliff's rock and ice, a bank of mist — as masks drawn on the CPU from the paintings' own shapes and packed into
// one rg8 texture: r the body; g a rim of it that may come and go (the night's light along the skyline). A card's body
// hides what lies behind the card even where the card is bare paper (the ice left white, the mist).

import type { Box } from './plan';

/** where a mask lies in the atlas (uv min, size) and the sheet's box it covers (mm) */
export interface BodyRect {
  uv: [number, number, number, number];
  box: Box;
}

export class BodyAtlas {
  readonly texture: GPUTexture;
  private x = 1;
  private y = 1;
  private row = 0;

  constructor(
    private device: GPUDevice,
    readonly W = 4096,
    readonly H = 2048,
  ) {
    this.texture = device.createTexture({
      size: [W, H], format: 'rg8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'bodies',
    });
  }

  /** a mask over `box` (sheet mm, y up) at `res` mm a texel: f(x, y) → [body, rim], each 0 … 1 */
  add(box: Box, res: number, f: (x: number, y: number) => [number, number]): BodyRect {
    const w = Math.ceil(box.w / res), h = Math.ceil(box.h / res);
    if (w + 2 > this.W || h + 2 > this.H) throw new Error(`bodies: a mask of ${w}×${h} is larger than the atlas`);
    if (this.x + w + 1 > this.W) {
      this.x = 1;
      this.y += this.row + 2;
      this.row = 0;
    }
    if (this.y + h + 1 > this.H) throw new Error('bodies: the atlas is full');
    const data = new Uint8Array(2 * w * h);
    for (let j = 0; j < h; j++) {
      // (row 0 at the box's foot: painting.wgsl reads masks as it reads the sims' fields, v up the sheet)
      const y = box.y0 + (j + 0.5) * (box.h / h);
      for (let i = 0; i < w; i++) {
        const [b, r] = f(box.x0 + (i + 0.5) * (box.w / w), y);
        data[2 * (j * w + i)] = Math.round(255 * Math.min(Math.max(b, 0), 1));
        data[2 * (j * w + i) + 1] = Math.round(255 * Math.min(Math.max(r, 0), 1));
      }
    }
    this.device.queue.writeTexture({ texture: this.texture, origin: [this.x, this.y] }, data, { bytesPerRow: 2 * w }, [w, h]);
    const out: BodyRect = { uv: [this.x / this.W, this.y / this.H, w / this.W, h / this.H], box };
    this.x += w + 2;
    this.row = Math.max(this.row, h);
    return out;
  }
}
