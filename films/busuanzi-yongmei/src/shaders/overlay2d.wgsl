// A Canvas2D layer over the frame (lab overlays: numbers, outlines). The layer is premultiplied sRGB; this
// brings it into linear light, still premultiplied, for blending (one, one − α).
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"

@group(0) @binding(0) var layerTex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let c = textureSampleLevel(layerTex, samp, in.uv, 0.0);
  if (c.a <= 1e-4) { return vec4f(0.0); }
  return vec4f(srgb_to_linear(c.rgb / c.a) * c.a, c.a);
}
