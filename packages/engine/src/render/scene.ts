// The contract every scene implements.

import type { Gpu } from '../core/gpu';
import type { Film } from '../film/film';

export type QualityName = 'preview' | 'final';

export interface Quality {
  name: QualityName;
  /** Simulation resolution multiplier (1 = nominal). */
  sim: number;
  /** Sample-count multiplier for stochastic effects. */
  samples: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  preview: { name: 'preview', sim: 0.5, samples: 0.5 },
  final: { name: 'final', sim: 1, samples: 1 },
};

export interface FrameInfo {
  /** Film time of this (sub)frame, seconds. */
  t: number;
  /** Nominal frame time; use for stepped ("on twos") animation so motion blur sub-frames agree. */
  frameTime: number;
  fps: number;
  width: number;
  height: number;
  /** Sub-pixel jitter in pixels, for accumulated anti-aliasing. */
  jitter: [number, number];
  /** Point on the unit disk for thin-lens depth of field ([0,0] = pinhole, real-time). */
  lens: [number, number];
  quality: Quality;
  film: Film;
  /** Monotonic counter of rendered (sub)frames; never use it for content, only for noise decorrelation. */
  counter: number;
  /** The film's own time when a scene plays through a TimeMapScene (t is then its own clock); else unset. */
  filmT?: number;
}

export interface Scene {
  readonly id: string;
  init(gpu: Gpu): Promise<void> | void;
  /**
   * Advance deterministic simulation state to time f.t. Must give the same
   * state for the same t no matter how it was reached (reset + re-simulate on
   * backward seeks).
   */
  update(enc: GPUCommandEncoder, f: FrameInfo): void;
  /**
   * Before the frame at time t (the scene's own clock; exports only): get state that would take long to simulate
   * ready — load it from a cache, or simulate it once and store it. update must not depend on it having run. In a
   * video, `then` is the next frame's time: a state that has moved on by then would be simulated anyway (from where
   * a cache cannot give), so only one that holds is worth loading.
   */
  prepare?(t: number, then?: number): Promise<void>;
  /** Draw into `target` (rgba16float, linear, display-referred reflectance). */
  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView): void;
  /**
   * Before an exported frame: bring what the scene keeps on the CPU of its GPU state (an overlay's
   * numbers) up to f.t, so the frame shows it as of f.t. Optional; the live loop never waits for it.
   */
  settle?(f: FrameInfo): Promise<void>;
}
