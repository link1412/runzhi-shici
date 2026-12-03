// Vision lab, pass 2 (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.3): spatial regularisation of the recipes — a joint bilateral
// filter over the solve grid, weighted by distance and by how far apart the percepts are (ΔE), so a region's
// recipe settles while edges between materials stay sharp.
#include "vision/eye.wgsl"
#include "vision/world.wgsl"

@group(0) @binding(0) var<uniform> u: VisU;
@group(0) @binding(1) var<storage, read> rec: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> rec2: array<vec4f>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let sw = i32(u.res.z);
  let sh = i32(u.res.w);
  let x = i32(gid.x);
  let y = i32(gid.y);
  if (x >= sw || y >= sh) { return; }
  let k = u32(y * sw + x) * 4u;
  let c = rec[k + 3u].xyz;
  rec2[k + 2u] = rec[k + 2u];
  rec2[k + 3u] = rec[k + 3u];
  if (u.disp.y < 0.5) {
    rec2[k] = rec[k];
    rec2[k + 1u] = rec[k + 1u];
    return;
  }
  let sr = u.disp.z;
  let ss = u.disp.w;
  let R = i32(ceil(2.0 * ss));
  var a0 = vec4f(0.0);
  var a1 = vec4f(0.0);
  var a2 = 0.0;
  var W = 0.0;
  for (var dy = -R; dy <= R; dy++) {
    for (var dx = -R; dx <= R; dx++) {
      let xx = clamp(x + dx, 0, sw - 1);
      let yy = clamp(y + dy, 0, sh - 1);
      let kk = u32(yy * sw + xx) * 4u;
      let d = rec[kk + 3u].xyz - c;
      let w = exp(-f32(dx * dx + dy * dy) / (2.0 * ss * ss) - dot(d, d) / (2.0 * sr * sr));
      a0 += w * rec[kk];
      a1 += w * rec[kk + 1u];
      a2 += w * rec[kk + 2u].x;
      W += w;
    }
  }
  rec2[k] = a0 / W;
  rec2[k + 1u] = a1 / W;
  rec2[k + 2u].x = a2 / W;
}
