// Canvas2D text rendered into a GPU texture (captions, labels, 释文).
// Redrawn only when its key changes.

export class TextLayer {
  private canvas: OffscreenCanvas;
  private g: OffscreenCanvasRenderingContext2D;
  texture: GPUTexture;
  private key = '';

  constructor(
    private device: GPUDevice,
    public width: number,
    public height: number,
  ) {
    this.canvas = new OffscreenCanvas(width, height);
    this.g = this.canvas.getContext('2d')!;
    this.texture = this.make();
  }

  private make() {
    return this.device.createTexture({
      size: [this.width, this.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      label: 'text-layer',
    });
  }

  resize(w: number, h: number) {
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.texture.destroy();
    this.texture = this.make();
    this.key = '';
  }

  draw(key: string, fn: (g: OffscreenCanvasRenderingContext2D, w: number, h: number) => void) {
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    fn(g, this.width, this.height);
    this.device.queue.copyExternalImageToTexture(
      { source: this.canvas },
      { texture: this.texture, premultipliedAlpha: true },
      [this.width, this.height],
    );
  }
}
