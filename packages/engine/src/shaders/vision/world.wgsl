// The vision lab's still life (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.1): flat shapes lying on snow, seen from above, in a
// 160 × 90 frame (x east, y south, units ≈ cm). Each shape is one material of packages/engine/src/vision/materials.ts, lit by the
// sky (diffuse, horizontal) and the sun's and moon's beams on a slightly domed surface; the stimulus is linear in
// the light, so per material the CPU sends three stimuli (X, Y, Z cd m⁻², V scot. cd m⁻²): sky, sun, moon.

struct VisU {
  eye: EyeF,
  res: vec4f,      // panel width, height (px); solve grid width, height
  view: vec4f,     // debug view, LM steps per set, physical-panel exposure, film time
  sunDir: vec4f,   // towards the sun (x east, y south, z up)
  moonDir: vec4f,  // towards the moon
  paperRoi: vec4f, // paper texture window (mm): x, y, w, h
  paperTex: vec4f, // texel (1/w, 1/h); sheet mm per world unit; relief strength
  disp: vec4f,     // display white Y of the D65 weights; smoothing on; range σ (ΔE); spatial σ (solve px)
  mats: array<vec4f, 21>,  // material m: sky (3m), sun (3m + 1), moon (3m + 2)
  swatch: array<vec4f, 9>, // pigment swatches, linear sRGB
};

const WORLD = vec2f(160.0, 90.0);

fn sdCircle(p: vec2f, c: vec2f, r: f32) -> f32 { return length(p - c) - r; }
/** a capsule tapering from radius ra at a to rb at b */
fn sdCapsule(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
/** an icicle: base centred at (x, y0), width w, hanging down (+y) to a tip `len` below */
fn sdIcicle(p: vec2f, x: f32, y0: f32, w: f32, len: f32) -> f32 {
  let q = vec2f(abs(p.x - x), p.y - y0);
  // the two slanted sides and the top
  let n = normalize(vec2f(len, 0.5 * w));
  let side = dot(q - vec2f(0.5 * w, 0.0), n);
  return max(side, -q.y);
}

fn blossom(p: vec2f, c: vec2f, r: f32, rot: f32) -> f32 {
  var d = sdCircle(p, c, 0.45 * r);
  for (var k = 0; k < 5; k++) {
    let a = rot + f32(k) * 1.2566371;
    d = min(d, sdCircle(p, c + 0.62 * r * vec2f(cos(a), sin(a)), 0.5 * r));
  }
  return d;
}

/** signed distance of layer l (back to front): 0 石青 rock, 1 石绿 rock, 2 ice, 3 bark, 4 plum (胭脂), 5 腊梅 (藤黄) */
fn layerD(l: u32, p: vec2f) -> f32 {
  switch (l) {
    case 0u: { // a blue rock, lower left
      return smin(smin(sdCircle(p, vec2f(28.0, 76.0), 13.0), sdCircle(p, vec2f(44.0, 79.0), 10.0), 5.0), sdCircle(p, vec2f(16.0, 82.0), 8.0), 4.0);
    }
    case 1u: { // a green rock beside it
      return smin(sdCircle(p, vec2f(66.0, 82.0), 9.0), sdCircle(p, vec2f(78.0, 84.0), 7.0), 4.0);
    }
    case 2u: { // the ice: a sheet along the top edge, icicles hanging from it (悬崖百丈冰)
      var d = p.y - (7.0 + 1.5 * sin(p.x * 0.21));
      var xs = array<f32, 9>(6.0, 15.0, 22.0, 33.0, 41.0, 52.0, 61.0, 70.0, 79.0);
      var ls = array<f32, 9>(16.0, 27.0, 11.0, 30.0, 19.0, 24.0, 9.0, 17.0, 8.0);
      var ws = array<f32, 9>(6.0, 8.0, 5.0, 8.5, 6.0, 7.0, 4.5, 6.0, 4.0);
      for (var k = 0u; k < 9u; k++) { d = min(d, sdIcicle(p, xs[k], 5.0, ws[k], ls[k])); }
      return d;
    }
    case 3u: { // the plum branch, from the lower right up to the left, and a twig for the 腊梅
      var d = sdCapsule(p, vec2f(156.0, 92.0), vec2f(124.0, 62.0), 3.4, 2.6);
      d = min(d, sdCapsule(p, vec2f(124.0, 62.0), vec2f(100.0, 46.0), 2.6, 1.8));
      d = min(d, sdCapsule(p, vec2f(100.0, 46.0), vec2f(76.0, 38.0), 1.8, 1.1));
      d = min(d, sdCapsule(p, vec2f(76.0, 38.0), vec2f(58.0, 42.0), 1.1, 0.6));
      d = min(d, sdCapsule(p, vec2f(124.0, 62.0), vec2f(130.0, 38.0), 1.6, 1.0));
      d = min(d, sdCapsule(p, vec2f(130.0, 38.0), vec2f(140.0, 24.0), 1.0, 0.5));
      d = min(d, sdCapsule(p, vec2f(100.0, 46.0), vec2f(104.0, 30.0), 1.0, 0.5));
      // the 腊梅's twig
      d = min(d, sdCapsule(p, vec2f(112.0, 92.0), vec2f(104.0, 76.0), 1.5, 1.0));
      d = min(d, sdCapsule(p, vec2f(104.0, 76.0), vec2f(92.0, 68.0), 1.0, 0.5));
      return d;
    }
    case 4u: { // red plum blossoms along the branch
      var d = blossom(p, vec2f(58.0, 40.0), 4.0, 0.3);
      d = min(d, blossom(p, vec2f(76.0, 34.5), 4.6, 1.1));
      d = min(d, blossom(p, vec2f(90.0, 46.0), 4.2, 0.7));
      d = min(d, blossom(p, vec2f(104.0, 28.0), 4.0, 0.2));
      d = min(d, blossom(p, vec2f(112.0, 54.5), 4.8, 0.9));
      d = min(d, blossom(p, vec2f(131.0, 36.0), 4.4, 0.5));
      d = min(d, blossom(p, vec2f(141.0, 22.0), 3.8, 1.3));
      d = min(d, blossom(p, vec2f(135.0, 70.0), 4.4, 0.1));
      return d;
    }
    default: { // 腊梅 (藤黄): rounder, waxy
      var d = blossom(p, vec2f(104.0, 74.0), 4.2, 0.4);
      d = min(d, blossom(p, vec2f(93.0, 67.0), 3.6, 1.0));
      d = min(d, blossom(p, vec2f(109.0, 84.0), 3.9, 0.2));
      return d;
    }
  }
}

/** which material each layer is (packages/engine/src/vision/materials.ts order: snow, ice, petal, bark, rockBlue, rockGreen, flower) */
fn layerMat(l: u32) -> u32 {
  var m = array<u32, 6>(4u, 5u, 1u, 3u, 2u, 6u);
  return m[l];
}
/** how round each layer's edge is (world units) */
fn layerRound(l: u32) -> f32 {
  var r = array<f32, 6>(7.0, 5.0, 2.5, 1.6, 1.2, 1.2);
  return r[l];
}

/** stimulus of material m with surface normal n */
fn matStim(m: u32, n: vec3f) -> vec4f {
  return u.mats[3u * m] + u.mats[3u * m + 1u] * max(dot(n, u.sunDir.xyz), 0.0) + u.mats[3u * m + 2u] * max(dot(n, u.moonDir.xyz), 0.0);
}

struct WorldPx { st: vec4f, top: u32, };

/** the stimulus at p (world units), anti-aliased over a pixel of px units */
fn worldAt(p: vec2f, px: f32) -> WorldPx {
  var o: WorldPx;
  o.st = matStim(0u, vec3f(0.0, 0.0, 1.0));
  o.top = 0u;
  for (var l = 0u; l < 6u; l++) {
    let d = layerD(l, p);
    let cov = clamp(0.5 - d / px, 0.0, 1.0);
    if (cov <= 0.0) { continue; }
    // a gentle dome: the edge turns outward over the rounding width
    let e = 0.25;
    let g = vec2f(layerD(l, p + vec2f(e, 0.0)) - layerD(l, p - vec2f(e, 0.0)), layerD(l, p + vec2f(0.0, e)) - layerD(l, p - vec2f(0.0, e)));
    let gn = select(vec2f(0.0), normalize(g), length(g) > 1e-6);
    let h = clamp(-d / layerRound(l), 0.0, 1.0);
    let tilt = 1.4 * (1.0 - h) * (1.0 - h);
    let n = normalize(vec3f(gn * tilt, 1.0));
    o.st = mix(o.st, matStim(layerMat(l), n), cov);
    if (cov > 0.5) { o.top = layerMat(l); }
  }
  return o;
}
