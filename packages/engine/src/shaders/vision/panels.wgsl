// Vision lab, pass 3 (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.3): four panels of the same still life.
//   top left   the physical radiance (photopic colorimetry, a camera exposed for the white: no eye)
//   top right  what the eye sees (packages/engine/src/vision/eye.ts: mesopic lightness, rod intrusion, fading colour, night blue,
//              incomplete adaptation, the transient glare or blackout)
//   bottom left  the painting: the unmixed recipes on xuan (the procedural paper's mass and relief, 16-band KM)
//              under daylight
//   bottom right a debug view: 0 the pigments, 1 fit error, 2 the percept as the painter means it, 3 rod hue /
//              chroma gain, 4 candidate pigment sets
#include "common/fullscreen.wgsl"
#include "vision/unmix.wgsl"
#include "vision/world.wgsl"

@group(0) @binding(0) var<uniform> u: VisU;
@group(0) @binding(1) var<uniform> cst: array<vec4f, CST_N4>;
@group(0) @binding(2) var<storage, read> rec2: array<vec4f>;
@group(0) @binding(3) var paperA: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
// (declared for unmix.wgsl; the panels never read the table)
@group(0) @binding(5) var<storage, read> lutW: array<u32>;

struct Cell4 { a: vec4f, b: vec4f, c: vec4f, d: vec4f, };
fn cellAt(x: i32, y: i32) -> Cell4 {
  let sw = i32(u.res.z);
  let sh = i32(u.res.w);
  let k = u32(clamp(y, 0, sh - 1) * sw + clamp(x, 0, sw - 1)) * 4u;
  var o: Cell4;
  o.a = rec2[k];
  o.b = rec2[k + 1u];
  o.c = rec2[k + 2u];
  o.d = rec2[k + 3u];
  return o;
}
/** the solve grid at world point p, bilinear */
fn gridAt(p: vec2f) -> Cell4 {
  let g = p / WORLD * u.res.zw - 0.5;
  let i = vec2i(floor(g));
  let f = g - floor(g);
  let c00 = cellAt(i.x, i.y);
  let c10 = cellAt(i.x + 1, i.y);
  let c01 = cellAt(i.x, i.y + 1);
  let c11 = cellAt(i.x + 1, i.y + 1);
  var o: Cell4;
  o.a = mix(mix(c00.a, c10.a, f.x), mix(c01.a, c11.a, f.x), f.y);
  o.b = mix(mix(c00.b, c10.b, f.x), mix(c01.b, c11.b, f.x), f.y);
  o.c = mix(mix(c00.c, c10.c, f.x), mix(c01.c, c11.c, f.x), f.y);
  o.d = mix(mix(c00.d, c10.d, f.x), mix(c01.d, c11.d, f.x), f.y);
  return o;
}
fn amounts(c: Cell4) -> array<f32, NP> {
  return array<f32, NP>(max(c.a.x, 0.0), max(c.a.y, 0.0), max(c.a.z, 0.0), max(c.a.w, 0.0), max(c.b.x, 0.0), max(c.b.y, 0.0),
    max(c.b.z, 0.0), max(c.b.w, 0.0), max(c.c.x, 0.0));
}

/** the painting at world point p (px: world units per pixel), linear sRGB */
fn painting(p: vec2f, px: f32) -> vec3f {
  let c0 = amounts(gridAt(p));
  let mmPer = u.paperTex.z;
  let mm = p * mmPer;
  let roi = u.paperRoi;
  let uv = (mm - roi.xy) / roi.zw;
  let texMm = roi.z * u.paperTex.x;
  let lod = max(log2(px * mmPer / texMm), 0.0);
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let massBlur = textureSampleLevel(paperA, samp, uv, lod + 2.0).r;
  let mass = mix(A.r, massBlur, 0.5);
  // pigment sits a little more on the denser fibres (paper_lab's ink does the same, more strongly)
  let fib = clamp(A.r / max(massBlur, 0.5), 0.5, 1.6);
  var c = c0;
  for (var j = 0u; j < NP; j++) { c[j] = c0[j] * (0.8 + 0.2 * fib); }
  var xyz = vec3f(0.0);
  for (var i = 0u; i < NB; i++) {
    xyz += paintBand(c, mass, i) * vec3f(C(O_WX + i), C(O_WY + i), C(O_WZ + i));
  }
  var rgb = xyzToLinearSrgb(xyz / u.disp.x);
  // the sheet's relief under a raking studio light
  let e = texMm * exp2(lod) / roi.z;
  let hx = textureSampleLevel(paperA, samp, uv + vec2f(e, 0.0), lod).g - textureSampleLevel(paperA, samp, uv - vec2f(e, 0.0), lod).g;
  let hy = textureSampleLevel(paperA, samp, uv + vec2f(0.0, e * roi.z / roi.w), lod).g - textureSampleLevel(paperA, samp, uv - vec2f(0.0, e * roi.z / roi.w), lod).g;
  let n = normalize(vec3f(-hx * u.paperTex.w, -hy * u.paperTex.w, 1.0));
  let L = normalize(vec3f(-0.55, -0.45, 0.7));
  let shade = 0.82 + 0.18 * dot(n, L) / L.z;
  return rgb * shade;
}

fn heat(x: f32) -> vec3f {
  return clamp(vec3f(3.0 * x, 3.0 * x - 1.0, 3.0 * x - 2.0), vec3f(0.0), vec3f(1.0));
}

fn debugView(p: vec2f, pix: vec2f) -> vec3f {
  let g = gridAt(p);
  let v = u32(u.view.x);
  if (v == 1u) { return heat(g.c.y / 10.0); }
  if (v == 2u) {
    return max(xyzToLinearSrgb(labToXyz(g.d.xyz, d65White())), vec3f(0.0));
  }
  if (v == 3u) { return vec3f(g.d.w, g.c.w, u.eye.e0.w); }
  if (v == 4u) { return vec3f((g.c.z - 1.0) / 7.0); }
  // the pigments: the strongest at full colour by its amount, the second in diagonal hatching
  let c = amounts(g);
  var j1 = 0u;
  var j2 = 0u;
  var v1 = 0.0;
  var v2 = 0.0;
  for (var j = 0u; j < NP; j++) {
    let s = 1.0 - exp(-2.5 * c[j]);
    if (s > v1) { v2 = v1; j2 = j1; v1 = s; j1 = j; } else if (s > v2) { v2 = s; j2 = j; }
  }
  var col = vec3f(0.80, 0.78, 0.74);
  col = mix(col, u.swatch[j1].rgb, min(1.0, 1.5 * v1));
  let hatch = fract((pix.x + pix.y) / 9.0) < 0.35;
  if (v2 > 0.04 && hatch) { col = mix(col, u.swatch[j2].rgb, min(1.0, 2.0 * v2)); }
  return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let pix = in.pos.xy;
  let P = u.res.xy;
  let q = vec2u(select(0u, 1u, pix.x >= P.x), select(0u, 1u, pix.y >= P.y));
  let lp = pix - vec2f(q) * P;
  // the gutters between the panels
  if (any(lp < vec2f(1.5)) && any(q > vec2u(0u))) { return vec4f(0.02, 0.02, 0.02, 1.0); }
  let p = lp / P * WORLD;
  let px = WORLD.x / P.x;
  var rgb = vec3f(0.0);
  if (q.y == 0u) {
    let w = worldAt(p, px);
    if (q.x == 0u) {
      rgb = xyzToLinearSrgb(w.st.xyz) * u.view.z;
    } else {
      rgb = perceive(w.st, u.eye).eye;
    }
  } else if (q.x == 0u) {
    rgb = painting(p, px);
  } else {
    rgb = debugView(p, lp);
  }
  return vec4f(max(rgb, vec3f(0.0)), 1.0);
}
