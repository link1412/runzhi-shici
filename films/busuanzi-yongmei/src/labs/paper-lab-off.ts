// The paper lab shader's bindings that the labs photographing a plain sheet with it (?lab=brushink, ?lab=plum)
// leave off: 浪淘沙's sea paints, 入画's cards, the 题画诗 and the storm's sky (scenes/paper_lab.wgsl bindings 18–28),
// bound to blanks and zero uniforms so each is off. (U itself is 108 floats + the spray: bloomBox and dawn at 100–107
// stay 0 — no dawn wash, no metal.)

const cache = new WeakMap<GPUDevice, GPUBindGroupEntry[]>();

export const PAPER_LAB_U_FLOATS = 108;

export function paperLabOff(d: GPUDevice): GPUBindGroupEntry[] {
  let e = cache.get(d);
  if (e) return e;
  const tex = (layers: number, label: string) =>
    d.createTexture({ size: [4, 4, layers], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label });
  const zero = (floats: number, label: string) =>
    d.createBuffer({ size: floats * 4, usage: GPUBufferUsage.UNIFORM, label });
  const blank = tex(1, 'paper-lab-off').createView();
  const arr = tex(1, 'paper-lab-off-cards').createView({ dimension: '2d-array' });
  e = [
    ...[18, 19, 20, 21].map((binding) => ({ binding, resource: blank })),
    { binding: 22, resource: { buffer: zero(52, 'paper-lab-off-cards') } },
    { binding: 23, resource: arr },
    { binding: 24, resource: blank },
    { binding: 25, resource: { buffer: zero(8, 'paper-lab-off-calli') } },
    { binding: 26, resource: blank },
    { binding: 27, resource: { buffer: zero(28, 'paper-lab-off-sky') } },
    { binding: 28, resource: blank },
  ];
  cache.set(d, e);
  return e;
}
