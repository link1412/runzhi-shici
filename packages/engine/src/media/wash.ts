// Washes (渲染) as a source of the ink sim (host side of media/wash.wgsl): passes of a broad soft brush, each a map
// over the sim's cells of how wet the brush leaves the paper, when it gets there, and the ink in its water — made
// ahead of time (packages/engine/src/paint/frame/swath.ts). Each step, the passes whose brush is still moving give water toward
// their saturation where they are over the sheet; the sim spreads it, bleeds its edge into the dry paper and dries
// it to water marks. Deterministic as the sim is: a function of the step.

import { storageBuffer, Uniforms, type Gpu } from '../core/gpu';
import { shaderModule } from '../core/shaders';
import type { InkBuffers, InkSim, InkSource } from './ink';

/** one pass of the wash brush: per cell (rows from the sim's min y) saturation (0: untouched), arrival (s), coarse
 *  and fine ink per unit water — and when it starts and ends (s; for the step's dispatch) */
export interface WashPass {
  map: Float32Array;
  t0: number;
  t1: number;
  /** how long the brush stays over a cell (s), and how fast its water goes in meanwhile (1/s) */
  dur?: number;
  rate?: number;
  /** a pour: the map's saturation is water let go per cell (in capacities) over `dur`, whatever is there already
   *  (ink dropped into a wet wash); default: the paper is brought up to it */
  pour?: boolean;
}

export class WashSource implements InkSource {
  private sim: InkSim | null = null;
  private pipe: GPUComputePipeline;
  private maps: GPUBuffer[];
  private us: Uniforms[];
  private groups: GPUBindGroup[][] = [];

  constructor(
    private gpu: Gpu,
    readonly passes: WashPass[],
  ) {
    const d = gpu.device;
    this.pipe = d.createComputePipeline({ layout: 'auto', compute: { module: shaderModule(d, 'media/wash.wgsl'), entryPoint: 'give' }, label: 'wash:give' });
    this.maps = passes.map((p, i) => {
      const b = storageBuffer(d, p.map.byteLength, `wash-${i}`);
      d.queue.writeBuffer(b, 0, p.map.buffer, p.map.byteOffset, p.map.byteLength);
      return b;
    });
    this.us = passes.map((_, i) => new Uniforms(d, 8, `wash-u${i}`));
  }

  attach(sim: InkSim, bufs: [InkBuffers, InkBuffers]) {
    this.sim = sim;
    const d = this.gpu.device;
    this.passes.forEach((p, i) => {
      if (p.map.length !== sim.N * 4) throw new Error(`WashSource: pass ${i} is not the sim's size`);
      this.us[i].setU32(0, sim.W).setU32(1, sim.H).setU32(2, p.pour ? 1 : 0).set(4, sim.opts.params.dt, p.rate ?? 6, p.dur ?? 0.35, 0).upload();
    });
    this.groups = bufs.map((b) =>
      this.passes.map((_, i) =>
        d.createBindGroup({
          layout: this.pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.us[i].buffer } },
            { binding: 1, resource: { buffer: b.surf } },
            { binding: 2, resource: { buffer: b.macro } },
            { binding: 3, resource: { buffer: b.stat } },
            { binding: 4, resource: { buffer: b.clock } },
            { binding: 5, resource: { buffer: this.maps[i] } },
          ],
        }),
      ),
    );
  }

  encode(pass: GPUComputePassEncoder, step: number, parity: number) {
    const sim = this.sim;
    if (!sim) return;
    const t = step * sim.opts.params.dt;
    this.passes.forEach((p, i) => {
      if (t < p.t0 || t >= p.t1 + (p.dur ?? 0.35)) return;
      pass.setPipeline(this.pipe);
      pass.setBindGroup(0, this.groups[parity][i]);
      pass.dispatchWorkgroups(Math.ceil(sim.W / 16), Math.ceil(sim.H / 16));
    });
  }

  reset() {}
}
