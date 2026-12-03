// 2x2 box downsample for mip generation (float formats).
#include "common/fullscreen.wgsl"

@group(0) @binding(0) var src: texture_2d<f32>;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let p = vec2i(in.pos.xy) * 2;
  let s = vec2i(textureDimensions(src)) - 1;
  let a = textureLoad(src, min(p, s), 0);
  let b = textureLoad(src, min(p + vec2i(1, 0), s), 0);
  let c = textureLoad(src, min(p + vec2i(0, 1), s), 0);
  let d = textureLoad(src, min(p + vec2i(1, 1), s), 0);
  return 0.25 * (a + b + c + d);
}
