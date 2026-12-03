// Average accumulated sub-frames into a float texture.
#include "common/fullscreen.wgsl"

@group(0) @binding(0) var<storage, read> acc: array<vec4f>;
@group(0) @binding(1) var<uniform> u: vec4f; // x = width, y = 1/count

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let px = vec2u(in.pos.xy);
  let i = px.y * u32(u.x) + px.x;
  return acc[i] * u.y;
}
