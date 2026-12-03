// WebGPU device bring-up and small resource helpers.

export interface Gpu {
  adapter: GPUAdapter;
  device: GPUDevice;
  queue: GPUQueue;
  features: ReadonlySet<string>;
  canvasFormat: GPUTextureFormat;
  timestamps: boolean;
  f16: boolean;
  float32Filterable: boolean;
  float32Blendable: boolean;
  info: string;
}

const WANTED = [
  'timestamp-query',
  'shader-f16',
  'float32-filterable',
  'float32-blendable',
  'rg11b10ufloat-renderable',
  'bgra8unorm-storage',
  'subgroups',
] as const;

const LIMITS = [
  'maxBufferSize',
  'maxStorageBufferBindingSize',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupsPerDimension',
  'maxStorageBuffersPerShaderStage',
  'maxStorageTexturesPerShaderStage',
  'maxSampledTexturesPerShaderStage',
  'maxTextureDimension2D',
  'maxColorAttachmentBytesPerSample',
  'maxBindGroups',
  'maxUniformBufferBindingSize',
] as const;

export async function initGpu(onError: (msg: string) => void): Promise<Gpu> {
  if (!('gpu' in navigator)) throw new Error('此浏览器不支持 WebGPU');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('无法获取 WebGPU 适配器');

  const requiredFeatures = WANTED.filter((f) => adapter.features.has(f)) as GPUFeatureName[];
  const requiredLimits: Record<string, number> = {};
  for (const k of LIMITS) {
    const v = (adapter.limits as unknown as Record<string, number>)[k];
    if (typeof v === 'number') requiredLimits[k] = v;
  }
  const device = await adapter.requestDevice({ requiredFeatures, requiredLimits, label: 'film' });
  device.lost.then((info) => onError(`GPU device lost: ${info.reason} ${info.message}`));
  device.addEventListener('uncapturederror', (e) => onError(`GPU: ${(e as GPUUncapturedErrorEvent).error.message}`));

  const feats = new Set<string>(requiredFeatures);
  const ai = adapter.info;
  return {
    adapter,
    device,
    queue: device.queue,
    features: feats,
    canvasFormat: navigator.gpu.getPreferredCanvasFormat(),
    timestamps: feats.has('timestamp-query'),
    f16: feats.has('shader-f16'),
    float32Filterable: feats.has('float32-filterable'),
    float32Blendable: feats.has('float32-blendable'),
    info: `${ai?.vendor ?? ''} ${ai?.architecture ?? ''} ${ai?.description ?? ''}`.trim(),
  };
}

// ---------------------------------------------------------------------------
// Texture pool: scenes and passes borrow transient render targets per frame.

interface PoolKey { w: number; h: number; format: GPUTextureFormat; usage: number; }
const keyStr = (k: PoolKey) => `${k.w}x${k.h}:${k.format}:${k.usage}`;

export class TexturePool {
  private free = new Map<string, GPUTexture[]>();
  private used: { key: string; tex: GPUTexture }[] = [];
  constructor(private device: GPUDevice) {}

  acquire(w: number, h: number, format: GPUTextureFormat, usage: number, label = 'pooled'): GPUTexture {
    const key = keyStr({ w, h, format, usage });
    const list = this.free.get(key);
    const tex = list?.pop() ?? this.device.createTexture({ size: [w, h], format, usage, label });
    this.used.push({ key, tex });
    return tex;
  }

  /** Return all textures acquired this frame to the pool. Call after queue.submit. */
  releaseAll() {
    for (const { key, tex } of this.used) {
      let l = this.free.get(key);
      if (!l) this.free.set(key, (l = []));
      l.push(tex);
    }
    this.used.length = 0;
  }

  /** Drop everything (e.g. after a resize). */
  clear() {
    for (const l of this.free.values()) for (const t of l) t.destroy();
    this.free.clear();
  }
}

export const RT_USAGE =
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC;
export const STORAGE_USAGE =
  GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;

// ---------------------------------------------------------------------------
// Uniform blocks: a Float32Array mirror of a WGSL struct made only of
// f32 / vec2f / vec4f fields packed in declaration order (std140-like rules
// are respected because every vec4 starts on a 16-byte boundary).

export class Uniforms {
  readonly buffer: GPUBuffer;
  readonly data: Float32Array;
  readonly u32: Uint32Array;
  constructor(private device: GPUDevice, floats: number, label = 'uniforms') {
    const n = Math.ceil(floats / 4) * 4;
    this.data = new Float32Array(n);
    this.u32 = new Uint32Array(this.data.buffer);
    this.buffer = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label });
  }
  set(offset: number, ...v: number[]) {
    for (let i = 0; i < v.length; i++) this.data[offset + i] = v[i];
    return this;
  }
  setU32(offset: number, v: number) {
    this.u32[offset] = v >>> 0;
    return this;
  }
  upload() {
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
  }
}

export function storageBuffer(device: GPUDevice, bytes: number, label: string, extra = 0) {
  return device.createBuffer({
    size: Math.max(16, Math.ceil(bytes / 16) * 16),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | extra,
    label,
  });
}

/** Linear-filtering clamp sampler, the default for full-screen passes. */
export function linearSampler(device: GPUDevice, mode: GPUAddressMode = 'clamp-to-edge') {
  return device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: mode, addressModeV: mode });
}
