// Output transform: exposure, display encode, TPDF dither to the target bit depth.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"
#include "common/noise.wgsl"

struct P {
  exposure: f32,
  levels: f32,   // 255 for 8-bit targets, 1023 for 10-bit
  frame: f32,
  _pad: f32,
};
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<uniform> p: P;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  var c = max(textureLoad(src, px, 0).rgb * p.exposure, vec3f(0.0));
  // soft shoulder above 0.85 (display-referred scene: paper white stays put,
  // glints and over-bright light roll off instead of clipping)
  let k = 0.85;
  c = select(c, k + (1.0 - k) * (1.0 - exp(-(c - k) / (1.0 - k))), c > vec3f(k));
  var e = linear_to_srgb(min(c, vec3f(1.0)));
  let o = vec2f(p.frame * 7.123, p.frame * 3.917);
  let r1 = ign(in.pos.xy + o);
  let r2 = ign(in.pos.xy * vec2f(1.0, -1.0) + o.yx + vec2f(113.0, 71.0));
  e += (r1 + r2 - 1.0) / p.levels;
  return vec4f(clamp(e, vec3f(0.0), vec3f(1.0)), 1.0);
}
