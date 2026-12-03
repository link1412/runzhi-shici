// 字幕 (films/busuanzi-yongmei/src/subtitles.ts): the line being read, in Mao's hand (calligraphy.wgsl's channels: ink laid,
// wetness, freshness, coverage; row 0 the texture's top), over what is drawn — premultiplied (one, one − α).
// 墨: soaked in, darker while wet, the paper round fresh ink a shade darker for a moment (湿晕). 蛤粉: on the face, over
// a faint 墨 wash spread round the writing (烘托), so that it reads on the white of the ice and the snow as on the dark.
#include "common/fullscreen.wgsl"

struct U {
  res: vec2f, jitter: vec2f,
  rect: vec4f,                               // the texture on the screen: min, size (mm, y up)
  look: vec4f,                               // 蛤粉 (0: 墨 … 1), the line's weight (let go: → 0), 蛤粉's white
                                             // (linear), unused
  screen: vec4f,                             // the screen's size (mm), unused × 2
};

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var written: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

/** 墨 at full cover (linear, as the painting's darkest strokes come out), and its cover per unit laid */
const INK_RGB = vec3f(0.03, 0.029, 0.032);
const INK_K = 2.6;
/** 蛤粉's cover per unit laid */
const FEN_K = 2.2;
/** the wash under the 蛤粉: its darkness at its fullest, and how far it spreads (mm) */
const WASH = 0.4;
const WASH_MM = 2.2;
/** how much heavier than the scan the strokes are laid (mm): his letter-paper hand at a subtitle's size, its hairlines
 *  lost at the frame's pixels */
const BOLD_MM = 0.45;

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let pixMm = u.screen.x / u.res.x;
  let pix = in.pos.xy + u.jitter;
  let p = vec2f(pix.x, u.res.y - pix.y) * pixMm;
  let wv = (p - u.rect.xy) / u.rect.zw;
  if (u.look.y <= 0.0 || any(wv < vec2f(0.0)) || any(wv > vec2f(1.0))) { return vec4f(0.0); }
  let texMm = u.rect.z / f32(textureDimensions(written).x);
  let uv = vec2f(wv.x, 1.0 - wv.y);
  let lod = max(0.0, log2(pixMm / texMm));
  let c = textureSampleLevel(written, samp, uv, lod);
  let b = textureSampleLevel(written, samp, uv, max(lod, log2(BOLD_MM / texMm))).x;
  let ink = max(max(c.x, 0.0), clamp(1.7 * b - 0.17, 0.0, 1.2));
  let wet = clamp(c.y, 0.0, 1.0);
  // 墨
  let aI = 1.0 - exp(-INK_K * ink * (1.0 + 0.3 * wet));
  let inkA = aI + 0.12 * wet * (1.0 - aI);
  // 蛤粉 over its wash (the coverage spread: four taps of a coarse mip, so the wash's edge is soft, not the mip's
  // blocks)
  let wl = log2(WASH_MM / texMm);
  let o = vec2f(0.5 * WASH_MM) / u.rect.zw;
  let spread = 0.25 * (textureSampleLevel(written, samp, uv + o, wl).w + textureSampleLevel(written, samp, uv - o, wl).w
    + textureSampleLevel(written, samp, uv + vec2f(o.x, -o.y), wl).w + textureSampleLevel(written, samp, uv + vec2f(-o.x, o.y), wl).w);
  let aW = WASH * smoothstep(0.0, 0.35, spread);
  let aF = 1.0 - exp(-FEN_K * ink);
  let fenA = 1.0 - (1.0 - aW) * (1.0 - aF);
  return vec4f(mix(INK_RGB * aI, vec3f(u.look.z * aF), u.look.x), mix(inkA, fenA, u.look.x)) * u.look.y;
}
