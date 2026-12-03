// Texture-space light transport for the fiber mat, step 1: direct light.
//
// Per paper texel: irradiance from the key light on the fiber relief (facet
// normal × soft heightfield shadow) and an ambient-occlusion term for the fill.
// Light then diffuses sideways inside the sheet (paper_light.ts blurs this at
// two radii), which is what makes paper look soft and luminous instead of like
// plaster: fibers in shadow still glow with light that entered next to them.
#include "common/noise.wgsl"

struct LU {
  roiMin: vec2f, roiSize: vec2f,
  tex: vec2f, hScale: f32, hCap: f32,
  L: vec3f, soft: f32,
};
@group(0) @binding(0) var<uniform> U: LU;
@group(0) @binding(1) var paperA: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var outE: texture_storage_2d<rgba16float, write>;

fn surf(uv: vec2f, lod: f32) -> f32 {
  let h = textureSampleLevel(paperA, samp, uv, lod).g * U.hScale;
  return U.hCap * (1.0 - exp(-h / U.hCap));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let ip = vec2i(id.xy);
  if (ip.x >= i32(U.tex.x) || ip.y >= i32(U.tex.y)) { return; }
  let duv = 1.0 / U.tex;
  let uv = (vec2f(ip) + 0.5) * duv;
  let mmPerUv = U.roiSize;
  let texMm = U.roiSize.x / U.tex.x;

  let z = surf(uv, 0.0);
  let hx = surf(uv + vec2f(duv.x, 0.0), 0.0) - surf(uv - vec2f(duv.x, 0.0), 0.0);
  let hy = surf(uv + vec2f(0.0, duv.y), 0.0) - surf(uv - vec2f(0.0, duv.y), 0.0);
  let n = normalize(vec3f(-hx / (2.0 * texMm), -hy / (2.0 * texMm), 1.0));

  // soft shadow: march toward the light until the ray clears the tallest fiber
  var vis = 1.0;
  let L = normalize(U.L);
  if (L.z <= 0.0) {
    vis = 0.0;
  } else {
    let run = (U.hCap - z) / L.z;
    if (run > 0.0) {
      let steps = i32(clamp(ceil(run * length(L.xy) / texMm), 1.0, 64.0));
      let jit = ign(vec2f(ip));
      for (var i = 1; i <= steps; i++) {
        let d = run * (f32(i) - 1.0 + jit) / f32(steps);
        let q = vec3f(0.0, 0.0, z) + L * d;
        let quv = uv + q.xy / mmPerUv;
        let occ = surf(quv, 0.0) - q.z;
        vis = min(vis, clamp(0.5 - occ / max(d * U.soft, texMm * 0.5), 0.0, 1.0));
      }
    }
  }
  vis = vis * vis * (3.0 - 2.0 * vis);
  let direct = max(dot(n, L), 0.0) * vis;

  // ambient occlusion: how far this point sits below its ~50 µm neighbourhood
  let zb = surf(uv, 3.0);
  let ao = clamp(1.0 - 1.8 * max(zb - z, 0.0) / U.hCap, 0.25, 1.0);
  textureStore(outE, ip, vec4f(direct, ao, 0.0, 0.0));
}
