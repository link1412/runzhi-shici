// 题画诗: Mao's own hand writing the poem into the scene's blank space (packages/engine/src/media/calligraphy.ts).
//
// Not a brush simulation: the ink is the manuscript's own (its density, 飞白, threads between strokes); what is
// reconstructed is when the brush laid it (tools/calligraphy: the writing order, each path's pace, per texel the
// time it was passed, 0..1 of the glyph's window). One instanced quad per glyph, blended by max into the sheet
// rectangle's texture; row 0 is the rectangle's top (largest y, the sheet's y running up), as the sea's ink.
//
// Out (rgba16float):
//   x  ink laid so far: the true density × how far the brush has passed (rises over RISE s as it goes by)
//   y  wetness: 1 where the brush has just been, dying away over WET s; on the ink and in a thin 湿晕 round it,
//      where the water reaches the paper first — fresh ink is darker and glossier, wet paper a little darker
//   z  freshness at the brush tip: the bead of ink just laid, shining for GLEAM s (× the ink, for a faint gleam)
//   w  coverage: where ink has been laid, 0..1 regardless of how pale (飞白 and the faint threads included)

struct U {
  /** the texture's rectangle on the sheet: min corner, size (mm, y up) */
  view: vec4f,
  /** t (s, the caller's clock), RISE, WET, GLEAM */
  time: vec4f,
  /** 湿晕 strength, -, -, - */
  opt: vec4f,
};

struct Glyph {
  /** its atlas rect on the sheet: x0, y0 (bottom), x1, y1 (top), mm */
  quad: vec4f,
  /** its atlas rect: u0, v0 (top), u1, v1 */
  uv: vec4f,
  /** its writing window (s): the brush lands, the last stroke lifts */
  win: vec4f,
};

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> glyphs: array<Glyph>;
@group(0) @binding(2) var inkTex: texture_2d<f32>;
@group(0) @binding(3) var arrTex: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) win: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let g = glyphs[ii];
  // two triangles: (0,0) (1,0) (0,1) / (0,1) (1,0) (1,1); c.y = 0 at the glyph's top
  var cs = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let c = cs[vi];
  let mm = vec2f(mix(g.quad.x, g.quad.z, c.x), mix(g.quad.w, g.quad.y, c.y));
  let n = (mm - u.view.xy) / u.view.zw;
  var o: VOut;
  o.pos = vec4f(2.0 * n - 1.0, 0.0, 1.0);
  o.uv = mix(g.uv.xy, g.uv.zw, c);
  o.win = g.win.xy;
  return o;
}

@fragment
fn fs_main(in: VOut) -> @location(0) vec4f {
  let dh = textureSample(inkTex, samp, in.uv).rg;
  let a = textureSample(arrTex, samp, in.uv).r;
  let t = u.time.x;
  let rise = u.time.y;
  // when the brush passed here, on the caller's clock
  let age = t - mix(in.win.x, in.win.y, a);
  // the ink comes up as the brush goes by, not in one step: smooth at any frame rate, under the sub-frames too
  let laid = smoothstep(-0.5 * rise, 0.5 * rise, age);
  let ink = dh.x * laid;
  let after = max(age, 0.0);
  let cover = laid * smoothstep(0.0, 0.25, dh.x);
  let wet = max(cover, laid * u.opt.x * dh.y) * exp(-after / u.time.z);
  let fresh = ink * exp(-after / u.time.w);
  return vec4f(ink, min(wet, 1.0), fresh, cover);
}
