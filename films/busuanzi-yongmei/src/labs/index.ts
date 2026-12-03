// 卜算子·咏梅's labs (?lab=<name>): each scene alone on a silent timeline, for building and judging pieces of
// the film (the brush, the plum, the petals, the style frames, the things that fly, the 3-D world, the colour
// pipeline). (?lab=calli, T09's writing alone, is 浪淘沙's — its atlas, its ten lines — and comes with that film.) Loaded on demand by the studio (apps/studio/src/main.ts).

import '../shaders';
import type { LabDef } from '@runzhi/engine/film/film';

export const LABS: Record<string, LabDef> = {
  brush: async () => {
    const m = await import('./brush-lab');
    return { scene: new m.BrushLabScene(), shots: m.BRUSH_LAB_SHOTS };
  },
  brushink: async () => {
    const m = await import('./brush-ink-lab');
    return { scene: new m.BrushInkLabScene(), shots: m.INK_LAB_SHOTS };
  },
  vision: async () => {
    const m = await import('./vision-lab');
    return { scene: new m.VisionLabScene(), shots: m.VISION_LAB_SHOTS };
  },
  plum: async () => {
    const m = await import('./plum-lab');
    return { scene: new m.PlumLabScene(), shots: m.PLUM_LAB_SHOTS };
  },
  petal: async () => {
    const m = await import('./petal-lab');
    return { scene: new m.PetalLabScene(), shots: m.PETAL_LAB_SHOTS };
  },
  frame: async () => {
    const m = await import('./frame-lab');
    return { scene: new m.FrameLabScene(), shots: m.FRAME_LAB_SHOTS };
  },
  flights: async () => {
    const m = await import('./flights-lab');
    return { scene: new m.FlightsLabScene(), shots: m.FLIGHTS_LAB_SHOTS };
  },
  // the film's world in three dimensions, painted
  shan: async () => {
    const m = await import('./shan-lab');
    return { scene: new m.ShanLabScene(), shots: m.SHAN_LAB_SHOTS };
  },
};
