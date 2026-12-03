// Crossfade: out = mix(a, b, opacity); or b over a by its own alpha too (straight): out = mix(a, b, opacity · b.a).
#include "common/fullscreen.wgsl"

@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var b: texture_2d<f32>;
@group(0) @binding(2) var<uniform> u: vec4f;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  let B = textureLoad(b, px, 0);
  return mix(textureLoad(a, px, 0), B, u.x * select(1.0, B.a, u.y > 0.5));
}
