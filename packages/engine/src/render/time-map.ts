// A scene played on the film's timeline through a map of film time to its own (a lab scene, built and judged on
// its own silent timeline, placed in the film: its shots retimed to the recitation).

import type { Gpu } from '../core/gpu';
import type { FrameInfo, Scene } from './scene';

export class TimeMapScene implements Scene {
  constructor(
    readonly id: string,
    private readonly inner: Scene,
    /** film seconds → the scene's own; must not run backward within a clip */
    private readonly map: (t: number) => number,
  ) {}

  init(gpu: Gpu) {
    return this.inner.init(gpu);
  }

  private at(f: FrameInfo): FrameInfo {
    return { ...f, t: this.map(f.t), frameTime: this.map(f.frameTime), filmT: f.filmT ?? f.t };
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    this.inner.update(enc, this.at(f));
  }

  async prepare(t: number, then?: number) {
    await this.inner.prepare?.(this.map(t), then === undefined ? undefined : this.map(then));
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    this.inner.render(enc, this.at(f), target);
  }
}
