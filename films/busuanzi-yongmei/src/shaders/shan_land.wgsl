// 山: the land's height written into a field (films/busuanzi-yongmei/src/shan.ts) — the whole range coarse, the ground round the
// cliff fine; the march reads them (shan.wgsl landAt) and adds the finest relief itself where it is near.
#include "yongmei/shan_common.wgsl"

struct U {
  rect: vec4f,   // the field's corner (x, z) and its size (m)
  dims: vec4f,   // texels across, down; octaves of relief; the first row of this strip (a strip a submission)
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var outH: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = vec2u(gid.x, gid.y + u32(u.dims.w));
  if (f32(id.x) >= u.dims.x || f32(id.y) >= u.dims.y) { return; }
  let p = u.rect.xy + (vec2f(id) + 0.5) / u.dims.xy * u.rect.zw;
  textureStore(outH, id, vec4f(landH(p, i32(u.dims.z)), 0.0, 0.0, 0.0));
}
