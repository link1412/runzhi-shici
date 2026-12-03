// Vision lab, pass 1 (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.3): per cell of the solve grid, the still life's stimulus →
// the eye (percept) → the target on the paper → the unmixing (table + LM). Stateless: the same frame time gives
// the same recipes. Out, per cell, 4 × vec4: amounts 0–3, 4–7, (amount 8, ΔE94, candidate sets, chroma gain),
// (percept L* a* b*, rod-hue weight).
#include "vision/unmix.wgsl"
#include "vision/world.wgsl"

@group(0) @binding(0) var<uniform> u: VisU;
@group(0) @binding(1) var<uniform> cst: array<vec4f, CST_N4>;
@group(0) @binding(2) var<storage, read> lutW: array<u32>;
@group(0) @binding(3) var<storage, read_write> rec: array<vec4f>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let sw = u32(u.res.z);
  let sh = u32(u.res.w);
  if (gid.x >= sw || gid.y >= sh) { return; }
  let p = (vec2f(gid.xy) + 0.5) / vec2f(f32(sw), f32(sh)) * WORLD;
  let w = worldAt(p, WORLD.x / f32(sw));
  let pc = perceive(w.st, u.eye);
  let t = targetOf(pc.lab);
  let s = unmixLut(t, u32(u.view.y));
  let k = (gid.y * sw + gid.x) * 4u;
  rec[k] = vec4f(s.s.c[0], s.s.c[1], s.s.c[2], s.s.c[3]);
  rec[k + 1u] = vec4f(s.s.c[4], s.s.c[5], s.s.c[6], s.s.c[7]);
  rec[k + 2u] = vec4f(s.s.c[8], s.s.dE, f32(s.sets), pc.gain);
  rec[k + 3u] = vec4f(pc.lab, pc.rod);
}
