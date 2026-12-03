// WGSL source registry with #include support and compile-error reporting.
//
// Every file under the engine's packages/engine/src/shaders/ is bundled as raw text; a film adds its own
// with registerShaders('yongmei/', …) (films/<film>/src/shaders.ts). A shader can pull in
// another with a line of the form:   #include "common/math.wgsl"
// (names are relative to the engine's packages/engine/src/shaders/, or the film's prefix). Each file is included once.

const files = import.meta.glob('../shaders/**/*.wgsl', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

const registry = new Map<string, string>();
for (const [k, v] of Object.entries(files)) registry.set(k.replace(/^\.\.\/shaders\//, ''), v);

/** Adds a film's shaders, as globbed raw from the film's own shaders/ folder (films/<film>/src/shaders.ts),
 *  each named prefix + its path under shaders/ (e.g. 'yongmei/greybox.wgsl'). */
export function registerShaders(prefix: string, globbed: Record<string, string>): void {
  for (const [k, v] of Object.entries(globbed)) {
    const name = prefix + k.replace(/^.*?\/shaders\//, '');
    if (registry.has(name) && registry.get(name) !== v) throw new Error(`shader ${name} registered twice`);
    registry.set(name, v);
  }
}

export type Defines = Record<string, string | number | boolean>;

export function shaderSource(name: string, defines: Defines = {}): string {
  const seen = new Set<string>();
  const expand = (n: string): string => {
    if (seen.has(n)) return '';
    seen.add(n);
    const src = registry.get(n);
    if (src === undefined) throw new Error(`shader not found: ${n}`);
    return src.replace(/^[ \t]*#include\s+"([^"]+)"[ \t]*$/gm, (_m, inc: string) => `// --- ${inc}\n${expand(inc)}`);
  };
  const header = Object.entries(defines)
    .map(([k, v]) => `const ${k} = ${typeof v === 'boolean' ? (v ? 'true' : 'false') : v};`)
    .join('\n');
  return `${header}\n${expand(name)}`;
}

const moduleCache = new Map<string, GPUShaderModule>();

export function shaderModule(device: GPUDevice, name: string, defines: Defines = {}): GPUShaderModule {
  const key = `${name}|${JSON.stringify(defines)}`;
  const cached = moduleCache.get(key);
  if (cached) return cached;
  const code = shaderSource(name, defines);
  const mod = device.createShaderModule({ code, label: name });
  mod.getCompilationInfo().then((info) => {
    const lines = code.split('\n');
    for (const m of info.messages) {
      if (m.type === 'info') continue;
      const ctx = lines.slice(Math.max(0, m.lineNum - 3), m.lineNum + 1).join('\n');
      const msg = `[${m.type}] ${name}:${m.lineNum}:${m.linePos} ${m.message}\n${ctx}`;
      if (m.type === 'error') console.error(msg);
      else console.warn(msg);
      (globalThis as unknown as { __filmLog?: (l: string, s: string) => void }).__filmLog?.(m.type, msg);
    }
  });
  moduleCache.set(key, mod);
  return mod;
}

/** A full-screen-triangle render pipeline from a WGSL module exporting vs_main / fs_main. */
export function fullscreenPipeline(
  device: GPUDevice,
  name: string,
  format: GPUTextureFormat,
  defines: Defines = {},
  blend?: GPUBlendState,
  layout: GPUPipelineLayout | 'auto' = 'auto',
  /** the fragment stage's pipeline-overridable constants (WGSL `override`), if any */
  constants?: Record<string, number>,
): GPURenderPipeline {
  const module = shaderModule(device, name, defines);
  return device.createRenderPipeline({
    label: name,
    layout,
    vertex: { module, entryPoint: 'vs_main' },
    fragment: { module, entryPoint: 'fs_main', targets: [{ format, blend }], ...(constants ? { constants } : {}) },
    primitive: { topology: 'triangle-list' },
  });
}

export function computePipeline(device: GPUDevice, name: string, entryPoint = 'main', defines: Defines = {}): GPUComputePipeline {
  const module = shaderModule(device, name, defines);
  return device.createComputePipeline({ label: `${name}:${entryPoint}`, layout: 'auto', compute: { module, entryPoint } });
}
