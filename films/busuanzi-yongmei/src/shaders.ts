// The film's own WGSL (./shaders/), registered with the engine as 'yongmei/<file>' (engine: core/shaders.ts).
// Imported first by index.ts and labs/index.ts, before anything builds a pipeline.

import { registerShaders } from '@runzhi/engine/core/shaders';

registerShaders(
  'yongmei/',
  import.meta.glob('./shaders/**/*.wgsl', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
);
