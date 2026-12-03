// 卜算子·咏梅 2-D animatic: the frame is drawn with Canvas2D (films/busuanzi-yongmei/src/animatic.ts); this brings it into
// linear light for the renderer.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"

@group(0) @binding(0) var frameTex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let c = textureSampleLevel(frameTex, samp, in.uv, 0.0);
  return vec4f(srgb_to_linear(c.rgb), 1.0);
}
