// Finalize the fiber splats into the two paper maps used everywhere:
//   paperA (rgba16float): r = mass (layers of fiber), g = height (mm),
//                         b = pinning threshold noise (ink sim), a = top mass (fibers near the surface)
//   paperB (rgba16float): r,g = orientation tensor (cos2θ, sin2θ) normalized by mass,
//                         b = anisotropy (0..1), a = fiber rims (refraction edges, top fibers)
#include "common/noise.wgsl"

struct Post {
  domain: vec2f, tex: vec2f,
  roiMin: vec2f, roiSize: vec2f,
  seed: f32, wrap: f32, _p0: f32, _p1: f32,
};
@group(0) @binding(0) var<uniform> P: Post;
@group(0) @binding(1) var splat0: texture_2d<f32>;
@group(0) @binding(2) var splat1: texture_2d<f32>;
@group(0) @binding(3) var outA: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var outB: texture_storage_2d<rgba16float, write>;

fn addr(q: vec2i, sz: vec2i) -> vec2i {
  if (P.wrap > 0.5) { return (q % sz + sz) % sz; }
  return clamp(q, vec2i(0), sz - 1);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = vec2i(P.tex);
  let ip = vec2i(id.xy);
  if (ip.x >= sz.x || ip.y >= sz.y) { return; }
  let s = textureLoad(splat0, ip, 0);
  let e = textureLoad(splat1, ip, 0);
  // small blur on the tensor so anisotropy is a neighborhood property
  var tens = vec2f(0.0);
  var mass = 0.0;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let v = textureLoad(splat0, addr(ip + vec2i(dx, dy), sz), 0);
      let wgt = exp(-f32(dx * dx + dy * dy) / 4.0);
      tens += v.ba * wgt;
      mass += v.r * wgt;
    }
  }
  let dir = tens / max(mass, 1e-4);
  let aniso = clamp(length(dir), 0.0, 1.0);

  // pinning thresholds: correlated with fibers but with their own grain
  let pin = clamp(0.2 + 0.35 * s.r + 0.3 * u01(pcg2(vec2u(id.xy) ^ vec2u(u32(P.seed)))), 0.0, 1.0);

  textureStore(outA, ip, vec4f(s.r, s.g, pin, e.g));
  textureStore(outB, ip, vec4f(dir, aniso, e.r));
}
