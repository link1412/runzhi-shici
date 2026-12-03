// 山: the world in three dimensions, seen by the film's camera and painted (films/busuanzi-yongmei/src/shan.ts). Each pixel's ray
// is marched through the land (the range's height field and the cliff's, shan_common.wgsl) and through the air (the
// valley's mist, the sea of cloud, the storm), and what it meets is painted as a painter would build it up on
// xuan: a wash for its form (淡墨 in levels, wet-edged), the brush's marks for its texture (皴: 雨点 down the cliff's
// face, 披麻 down the range's flanks — on the surface itself, so they stay where they are as the camera moves, and
// the more of them the darker it is), snow and ice left as paper (留白), 花青 in the night's shade, the mist taking
// the ink away (云烟). Out: the pigments it lays at each pixel (the painting's world layer, painting.wgsl), its depth
// for the outlines (shan_line.wgsl) and how much of what lies behind it it hides.
#include "yongmei/shan_common.wgsl"

struct U {
  res: vec4f,      // width, height (px); the sub-frame's jitter (px)
  eye: vec4f,      // the camera (m); tan(fov / 2)
  lens: vec4f,     // its lens's shift (slopes); its roll (rad, + the picture counter-clockwise); film time (s)
  key: vec4f,      // toward the light (unit); its strength (0 … 1)
  keyLook: vec4f,  // dawn (0 the moon's … 1 the sun's); the earth's shadow's top (m: lit above it, < -1e4 none);
                   // its softness (m); the first light's warmth (0 … 1)
  sky: vec4f,      // night (0 … 1); the world paints its own sky (1) or leaves it to the cards (0); the snow line
                   // on the range (m); snow cover (0 … 1)
  moonDir: vec4f,  // toward the moon (unit); its disc's radius (rad; 0: no moon in the sky)
  fog: vec4f,      // the valley's mist: density at its floor (1/m), its floor (m), its scale height (m), drift (m)
  sea: vec4f,      // the cloud sea: its top (m), density (1/m), its billows' size (m), how much (0 … 1)
  storm: vec4f,    // the storm's cloud: how much (0 … 1), how far it has opened (0 … 1), lightning (0 … 1), drift (m)
  ice: vec4f,      // the fall: frozen (0 water … 1 ice); the haze's distance (m: things that far are a third as
                   // dark); where the land goes into the night (m: from there, over half as far again, it fades out
                   // and the sky's cards show where it was — the cliff alone against the sky); over how far (m)
  red: vec4f,      // her red over the range: where from (x, z), how far it has gone (m), how much (0 … 1)
  marks: vec4f,    // the brush: a mark's cell on the screen (px), the ink's gain, the mist's gain, the wash's gain
  rectN: vec4f,    // the near field: its corner (x, z), its size (m)
  rectR: vec4f,    // the range's field: its corner (x, z), its size (m)
  dbg: vec4f,      // debug: 1 the bare light (no painting), 2 the map from above; the parts left out (ShanLook.skip); unused × 2
  gone: vec4f,     // where the land's going into the night is measured from (m); 1 there, 0 from the eye
  glint: vec4f,    // a cold light down the ice fall: its band's middle (m up), its half-width (m), how much; the fall's shade under it
  range: vec4f,    // over the cloud sea, the horizon left to the paper (0 … 1) up to this far over the level (rad); her
                   // red's climb up the slopes from the cloud (0 … 1); the range painted as seen over the sea (0 … 1)
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var nearH: texture_2d<f32>;
@group(0) @binding(2) var rangeH: texture_2d<f32>;
// the pigments: 墨 (coarse: the brush's marks), 墨 (fine: the washes), 花青, 赭石; 胭脂 over 蛤粉, 蛤粉, how much of
// what lies behind it is hidden, the line's weight (for shan_line.wgsl); the depth (m along the view) and the mist's
// transmittance there
@group(0) @binding(3) var outA: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var outB: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var outD: texture_storage_2d<rg32float, write>;

const TMAX = 90000.0;
const YMAX = 6500.0;
const M_NONE = 0.0;
const M_LAND = 1.0;
const M_CLIFF = 2.0;
const M_ICE = 3.0;
const M_SEA = 4.0;

// ------------------------------------------------------------------------------------------------ the land

fn texH(tex: texture_2d<f32>, rect: vec4f, p: vec2f) -> f32 {
  let dims = vec2f(textureDimensions(tex));
  let q = (p - rect.xy) / rect.zw * dims - 0.5;
  let i = floor(q);
  let f = q - i;
  let ii = vec2i(i);
  let mx = vec2i(dims) - 1;
  let a = textureLoad(tex, clamp(ii, vec2i(0), mx), 0).r;
  let b = textureLoad(tex, clamp(ii + vec2i(1, 0), vec2i(0), mx), 0).r;
  let c = textureLoad(tex, clamp(ii + vec2i(0, 1), vec2i(0), mx), 0).r;
  let d = textureLoad(tex, clamp(ii + vec2i(1, 1), vec2i(0), mx), 0).r;
  // (bilinear: smoothing it per texel would make each slope a flight of tiny stairs, and those beat with the pixels in
  // broad bands; the facets bilinear leaves are smoothed by taking the normal over a texel at least: normalAt)
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// the land's height at (x, z): the near field where it is (its edge blended into the range's), and the finest
// relief where a pixel is small enough to see it (foot: a pixel's size there, m)
fn landAt(p: vec2f, foot: f32) -> f32 {
  let qn = (p - u.rectN.xy) / u.rectN.zw;
  let inN = min(min(qn.x, 1.0 - qn.x), min(qn.y, 1.0 - qn.y));
  var h = 0.0;
  if (inN > 0.03) {
    h = texH(nearH, u.rectN, p);
  } else {
    h = texH(rangeH, u.rectR, p);
    if (inN > 0.0) { h = mix(h, texH(nearH, u.rectN, p), smoothstep(0.0, 0.03, inN)); }
  }
  let fine = 1.0 - smoothstep(1.5, 5.0, foot);
  if (fine > 0.0) { h += fine * 2.4 * fbm(p / 11.0 + vec2f(5.1, 2.7), 3); }
  // (past the range's field the land goes down under the cloud: its edge texels drawn out would be a ridge to the
  // horizon)
  let qr = (p - u.rectR.xy) / u.rectR.zw;
  let inR = min(min(qr.x, 1.0 - qr.x), min(qr.y, 1.0 - qr.y));
  return mix(-200.0, h, smoothstep(0.0, 0.04, inR));
}

// the land's normal over `e` m either way: its big form only (the range's, as a painter lights it)
fn landN(p: vec2f, e: f32, foot: f32) -> vec3f {
  let hx = landAt(p + vec2f(e, 0.0), foot) - landAt(p - vec2f(e, 0.0), foot);
  let hz = landAt(p + vec2f(0.0, e), foot) - landAt(p - vec2f(0.0, e), foot);
  return normalize(vec3f(-hx, 2.0 * e, -hz));
}

fn sdBox(p: vec3f, b: vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// the cliff's block: behind its face and under its top, between its ends; the face's distance taken over its slope
fn cliffSd(p: vec3f, foot: f32) -> f32 {
  let fz = faceZ(p.x, p.y);
  let e = 0.6;
  let gx = (faceZ(p.x + e, p.y) - fz) / e;
  let gy = (faceZ(p.x, p.y + e) - fz) / e;
  var df = (p.z - fz) / sqrt(1.0 + gx * gx + gy * gy);
  // (the rock's grain, where a pixel is small enough: cracks and knobs)
  let fine = 1.0 - smoothstep(0.4, 2.0, foot);
  if (fine > 0.0 && abs(df) < 4.0) { df -= fine * 0.7 * fbm3(p / 3.1, 3); }
  // (the snow along the top stands out a little over the face, a cornice: a white rim with its shadow under it)
  let sk = skyline(p.x);
  df -= 2.2 * smoothstep(sk - 9.0, sk - 3.0, p.y);
  let dt = (p.y - topAt(p.x, p.z)) * 0.7;
  let dw = abs(p.x) - CLIFF_W;
  let db = -p.z - 430.0;
  let body = max(max(df * 0.8, dt), max(dw, db));
  // the plum's rock (梅石): a crag standing out from just under the edge on the shoulder right of the notch, cut in
  // facets as 斧劈 cuts rock — its top nearly flat where the plum stands (painted.ts: the root at about (41, 346, 8),
  // a couple of metres back from the prow), its front a prow of three faces leaning back into the cliff as they go
  // down, its sides closing in under it (a corbel, not a block), its faces broken by the grain
  let q = p - vec3f(46.0, 323.0, -8.0);
  // (its top a low dome over the root, falling to its sides and its prow; bevelled where its faces meet it)
  let r2 = (p.x - 43.0) * (p.x - 43.0) + 0.5 * (p.z + 2.0) * (p.z + 2.0);
  var rock = (q.y - 23.42 + 0.008 * r2) * 0.8;
  rock = max(rock, dot(q, vec3f(-0.6, 0.8, 0.0)) - 23.0);
  rock = max(rock, dot(q, vec3f(0.6, 0.8, 0.0)) - 20.5);
  rock = max(rock, dot(q, vec3f(0.0, 0.8, 0.6)) - 29.8);
  rock = max(rock, dot(q, vec3f(0.0, -0.573, 0.819)) - 1.8);
  rock = max(rock, dot(q, vec3f(-0.45, -0.5, 0.74)) - 4.0);
  rock = max(rock, dot(q, vec3f(0.45, -0.45, 0.77)) - 2.5);
  rock = max(rock, dot(q, vec3f(-0.948, -0.284, 0.142)) - 12.5);
  rock = max(rock, dot(q, vec3f(0.952, -0.238, 0.19)) - 13.0);
  rock = max(rock, dot(q, vec3f(-0.808, 0.303, 0.505)) - 21.0);
  rock = max(rock, dot(q, vec3f(0.755, 0.352, 0.553)) - 21.0);
  rock = max(rock, dot(q, vec3f(0.0, -0.894, 0.447)) - 17.0);
  // (the grain: knobs and hollows, finer where a pixel is small enough — but not under the plum's root)
  let rootK = smoothstep(2.0, 8.0, length(p - vec3f(41.2, 346.3, 8.0)));
  rock -= rootK * (1.6 * fbm3(p / 10.0 + vec3f(3.1, 0.0, 5.2), 2) + 0.4 * fine * fbm3(p / 2.4, 2));
  return smin(body, rock, 2.5);
}

// the fall: a curtain in its recess, its columns standing out (冰棱), thicker toward its foot; laid on the face's
// bed, not its columns (the ice smooths what it covers). Water or ice alike (the shading tells them apart)
fn iceSd(p: vec3f) -> f32 {
  let ax = fallX(p.y);
  let hw = fallHalf(p.y);
  let bed = faceBase(p.x, p.y) - 1.0 - 0.011 * p.y;
  // (its great columns, each standing out its own amount — the mass of it, gently; on them each tier's row of pipes
  // (icePipes), and the finer flutes down those. Long folds alone, unbroken from the lip to the foot, read as a
  // curtain of cloth: the pipes, broken at the tiers' lips, as ice)
  let ic = iceCols(p.x, p.y);
  let col = mix(1.0, 3.0, u01(pcg2(bitcast<vec2u>(vec2i(i32(ic.z), 77))))) * ic.x;
  let pipe = icePipes(p.x, p.y).x;
  let col2 = 0.6 * pow(1.0 - abs(gnoise(vec2f((p.x - ax) / 2.1 + 3.3, p.y / 45.0))), 3.0);
  // (its tiers (iceTiers): over each lip it bulges out, rounded, its underside overhanging; under it, where the tier
  // below has its hollow, it has gone back toward the rock. Continuous through the lip — a steep slope, not a step —
  // so the march does not overshoot it)
  var tier = 0.0;
  var near = 1e9;
  // (the hollows only toward its sides: one in its middle was a black hole the eye went to before the ice)
  let sideH = smoothstep(0.3, 0.65, abs(p.x - ax) / hw);
  for (var k = 0; k < 3; k++) {
    let d = p.y - tierLip(k, p.x - ax);
    near = min(near, abs(d));
    let amt = mix(6.0, 10.0, u01(pcg2(vec2u(u32(k), 91u))));
    // (built out on some of its columns, hardly on others: the same bulge all the way across was a ring round it)
    let some = mix(0.2, 1.0, smoothstep(-0.45, 0.25, gnoise(vec2f((p.x - ax) / 13.0 + 2.9 * f32(k), 6.1 + f32(k)))));
    tier += amt * some * smoothstep(-4.0, 2.0, d) * (1.0 - smoothstep(4.0, 26.0, d));
    tier -= 10.0 * sideH * tierHollow(p.x - ax, f32(2 - k)) * smoothstep(-26.0, -15.0, d) * (1.0 - smoothstep(-6.0, -1.0, d));
  }
  // (and knobbed all over, as frozen spray builds: the light catching the knobs, their undersides in shade)
  let knob = 1.4 * fbm3(p / vec3f(4.5, 3.0, 4.5) + vec3f(1.7, 0.0, 4.4), 2);
  // (here and there thin at its edges, the rock of its bed through it — not in its middle: a hole there is a blot
  // the eye goes to)
  let thin = smoothstep(0.5, 0.78, gnoise(vec2f((p.x - ax) / 16.0 + 4.0, p.y / 24.0 + 9.0)))
    * smoothstep(0.6, 0.92, abs(p.x - ax) / hw) * smoothstep(20.0, 60.0, p.y);
  let thick = -9.0 + 7.0 * smoothstep(LIP, 0.0, p.y) + col + pipe + col2 + tier + knob + 8.0 * smoothstep(80.0, 0.0, p.y) - 15.0 * thin;
  let zf = bed + thick;
  // (steeper through the lips: a shorter step there)
  let dfr = (p.z - zf) * mix(0.28, 0.4, smoothstep(4.0, 30.0, near));
  // (its edges ragged: where it has run out over the rock in tongues, and drips)
  // (and in lobes, where it has spread out over the rock beside its channel and drawn in again: its outline not a
  // gown's)
  let rag = 3.0 * gnoise(vec2f(p.y / 11.0, sign(p.x - ax) * 3.0 + 1.0)) + 2.2 * max(gnoise(vec2f(p.y / 3.2, sign(p.x - ax) * 5.0)), 0.0)
    + 9.0 * gnoise(vec2f(p.y / 46.0, sign(p.x - ax) * 4.0 + 7.0));
  let side = (abs(p.x - ax) - hw - rag) * 0.8;
  let top = p.y - LIP - 0.5;
  return max(max(dfr, side), top);
}

// the sea of cloud's top: heaped billows — rounded domes in cells, the smaller heaped on the larger — over its level
fn heaps(q: vec2f, cell: f32, seed: u32) -> f32 {
  let g = q / cell;
  let ig = floor(g);
  var acc = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ig + vec2f(f32(i), f32(j));
      let h = pcg2(bitcast<vec2u>(vec2i(c)) ^ vec2u(seed, seed * 31u + 5u));
      let ctr = c + 0.1 + 0.8 * vec2f(u01(h), u01(pcg(h)));
      let R = mix(0.55, 0.95, u01(pcg(h + 1u)));
      let H = mix(0.35, 1.0, u01(pcg(h + 2u)));
      let d = length(g - ctr) / R;
      acc = smax(acc, H * sqrt(max(1.0 - d * d, 0.0)), 0.12);
    }
  }
  return acc;
}
// (lying lowest in the valley before the cliff, under its top, and banked high away from it — over all but the
// masters out in the range: banked half as high, the near rows stood out of it as a field of cones, each like the
// next — and higher still out toward us past the cliff's valley: the lesser peaks there under it, a clean sea before
// her cliff, which stands up out of it alone)
fn seaLevel(q: vec2f) -> f32 {
  return u.sea.x + 560.0 * smoothstep(1500.0, 7000.0, length(q * vec2f(1.0, 0.8))) + 160.0 * smoothstep(2500.0, 6500.0, q.y);
}
fn seaTop(q: vec2f) -> f32 {
  let b = u.sea.z;
  let w = q + 0.6 * b * vec2f(gnoise(q / (4.0 * b) + vec2f(2.1, 0.3)), gnoise(q / (4.0 * b) + vec2f(7.7, 5.1)));
  return seaLevel(q) + b * (0.9 * heaps(w, 2.6 * b, 41u) + 0.4 * heaps(w + vec2f(37.0, 11.0), 0.9 * b, 43u) - 0.7);
}

// (no billow's head over it)
fn seaCeil() -> f32 { return u.sea.x + 770.0 + 1.5 * u.sea.z; }

struct Sd { d: f32, m: f32, };
fn sceneSd(p: vec3f, foot: f32) -> Sd {
  var o: Sd;
  // (on the near masses the step halved: their flanks are steeper than the land's step allows elsewhere — a ray
  // grazing a summit stepped through it, and the summit came apart in slices with the cloud between them)
  o.d = (p.y - landAt(p.xz, foot)) * mix(0.36, 0.17, nearOf(p.xz));
  o.m = M_LAND;
  // (the sea of cloud, a surface: what lies under it is not seen)
  // (above its ceiling, seaCeil, the march keeps the ray from stepping through it)
  if (u.sea.w > 0.0 && p.y < seaCeil()) {
    let ds = (p.y - seaTop(p.xz)) * 0.6;
    if (ds < o.d) {
      o.d = ds;
      o.m = M_SEA;
    }
  }
  // (the cliff and its fall within their box: from outside it, its distance)
  let dBox = sdBox(p - vec3f(0.0, 170.0, -140.0), vec3f(CLIFF_W + 25.0, 225.0, 300.0));
  if (dBox < o.d) {
    if (dBox > 3.0) {
      o.d = dBox;
      o.m = M_NONE;
    } else {
      let dc = cliffSd(p, foot);
      if (dc < o.d) {
        o.d = dc;
        o.m = M_CLIFF;
      }
      let di = iceSd(p);
      if (di < o.d) {
        o.d = di;
        o.m = M_ICE;
      }
    }
  }
  return o;
}

// (eMin: the least step the normal is taken over — on the land a texel of its field, so its facets do not show)
fn normalAt(p: vec3f, foot: f32, eMin: f32) -> vec3f {
  let e = max(eMin, 0.7 * foot);
  let dx = sceneSd(p + vec3f(e, 0.0, 0.0), foot).d - sceneSd(p - vec3f(e, 0.0, 0.0), foot).d;
  let dy = sceneSd(p + vec3f(0.0, e, 0.0), foot).d - sceneSd(p - vec3f(0.0, e, 0.0), foot).d;
  let dz = sceneSd(p + vec3f(0.0, 0.0, e), foot).d - sceneSd(p - vec3f(0.0, 0.0, e), foot).d;
  return normalize(vec3f(dx, dy, dz) + vec3f(0.0, 1e-6, 0.0));
}

// (the penumbra by the nearest the ray came between two of its samples, not by the samples themselves (iq's): by
// the samples, neighbours met a grazing ray at the same distances, and the shade's edge over a smooth crown came in
// rings — contours down the snow, as on a map. A first step of each pixel's own broke the rings into a stipple)
fn softShadow(p: vec3f, L: vec3f, foot: f32) -> f32 {
  var t = 1.0 + 2.0 * foot;
  var s = 1.0;
  var ph = 1e10;
  for (var i = 0; i < 40; i++) {
    let q = p + L * t;
    if (q.y > YMAX) { break; }
    let d = sceneSd(q, max(foot, t * 0.002)).d;
    if (d <= 0.0) { s = 0.0; break; }
    let y = d * d / (2.0 * ph);
    s = min(s, 10.0 * sqrt(max(d * d - y * y, 0.0)) / max(t - y, 1e-3));
    if (s < 0.01) { break; }
    ph = d;
    t += clamp(d, 0.5 + 0.01 * t, 400.0);
    if (t > 12000.0) { break; }
  }
  return clamp(s, 0.0, 1.0);
}

fn aoAt(p: vec3f, N: vec3f, foot: f32) -> f32 {
  var occ = 0.0;
  var w = 1.0;
  for (var i = 1; i <= 5; i++) {
    let h = (1.5 + foot) * pow(2.6, f32(i));
    let d = sceneSd(p + N * h, foot).d;
    occ += w * clamp((h - d / 0.42) / h, 0.0, 1.0);
    w *= 0.6;
  }
  return clamp(1.0 - 0.5 * occ, 0.0, 1.0);
}

// ------------------------------------------------------------------------------------------------ the air

// the valley's mist: lying in the low ground, thinning with height, in drifting banks
// (the bank at the cliff's foot: its density over the valley's at the floor, its scale height over the valley's, and
// how many of the valley's scale heights up the air is marched)
const HUG_D = 0.22;
const HUG_K = 3.2;
const HUG_H = 12.0;
fn mistD(p: vec3f) -> f32 {
  if (u.fog.x <= 0.0) { return 0.0; }
  let h = (p.y - u.fog.y) / u.fog.z;
  if (h > HUG_H) { return 0.0; }
  var d = 0.0;
  if (h < 5.0) {
    let n = fbm3(vec3f(p.x + u.fog.w, p.y * 2.2, p.z + 0.3 * u.fog.w) / 190.0, 3);
    d = u.fog.x * exp(-max(h, 0.0)) * clamp(0.6 + 1.3 * n, 0.0, 1.6);
  }
  // (and against the cliff's foot a deeper bank, rising a third of the way up its face in heaps: the cliff standing up
  // out of the mist, its foot lost (百丈: what cannot be seen of it), the eye out in the valley in clear air)
  let hug = smoothstep(340.0, 120.0, p.z) * (1.0 - smoothstep(CLIFF_W - 100.0, CLIFF_W + 100.0, abs(p.x)));
  if (hug > 0.0) {
    let m = fbm3(vec3f(p.x + 0.7 * u.fog.w, p.y * 1.4, p.z) / 260.0 + vec3f(4.1, 0.0, 2.3), 3);
    d += u.fog.x * HUG_D * hug * exp(-max(h, 0.0) / HUG_K) * smoothstep(0.15, 0.85, 0.5 + 1.2 * m);
  }
  return d;
}

// the storm's cloud before the cliff: great billows of 泼墨, thresholded, so their edges stand; it opens from its
// thin parts as `storm.y` rises
fn stormN(p: vec3f) -> f32 {
  let q = vec3f(p.x + u.storm.w, p.y + 0.15 * u.storm.w, p.z) / 260.0;
  let w = vec3f(fbm3(q * 0.7 + vec3f(3.1, 0.0, 1.7), 2), fbm3(q * 0.7 + vec3f(7.7, 2.2, 0.3), 2), 0.0);
  return 0.5 + 0.9 * fbm3(q + 0.6 * w, 5);
}
fn stormD(p: vec3f) -> f32 {
  if (u.storm.x <= 0.0) { return 0.0; }
  // (a slab before the cliff: from the valley's floor to well over the top)
  let slab = smoothstep(-40.0, 60.0, p.y) * smoothstep(900.0, 600.0, p.y) * smoothstep(-80.0, 40.0, p.z) * smoothstep(1600.0, 1100.0, p.z);
  if (slab <= 0.0) { return 0.0; }
  let n = stormN(p);
  let th = mix(0.42, 1.05, u.storm.y);
  return u.storm.x * 0.035 * slab * smoothstep(th, th + 0.06, n);
}

struct Air { T: f32, ink: f32, hq: f32, };
// along the ray from the eye to t1: how much gets through (the mist and the cloud take the ink behind them away:
// they are paper), and the ink of the cloud itself (the sea's hollows a breath of grey, the storm black)
fn airAlong(ro: vec3f, rd: vec3f, t1: f32, j: f32) -> Air {
  var a: Air;
  a.T = 1.0;
  a.ink = 0.0;
  a.hq = 0.0;
  let some = u.fog.x > 0.0 || u.storm.x > 0.0;
  if (!some) { return a; }
  // (the stretch of the ray the air is in: without the storm, under the mist's top — its samples spent there, not
  // on the clear air above, so they are dense where it is)
  var tA = 0.0;
  var tB = min(t1, 40000.0);
  if (u.storm.x <= 0.0) {
    let top = u.fog.y + HUG_H * u.fog.z;
    if (abs(rd.y) > 1e-5) {
      let tTop = (top - ro.y) / rd.y;
      if (ro.y > top) {
        if (rd.y >= 0.0) { return a; }
        tA = max(tA, tTop);
      } else if (rd.y > 0.0) {
        tB = min(tB, tTop);
      }
    } else if (ro.y > top) {
      return a;
    }
    if (tB <= tA) { return a; }
  }
  let N = 56;
  var tPrev = tA;
  let L = u.key.xyz;
  for (var i = 0; i < N; i++) {
    let s = (f32(i) + j) / f32(N);
    let t = tA + (tB - tA) * s * s;
    let ds = t - tPrev;
    tPrev = t;
    let p = ro + rd * t;
    // (the mist going into the night with the land, as far off: else the far mist over the sky, and none where a gone
    // peak stood before it, drew the peak in the mist)
    let dm = mistD(p) * (1.0 - smoothstep(u.ice.z, u.ice.z + u.ice.w, select(t, length(p - u.gone.xyz), u.gone.w > 0.0)));
    let dst = stormD(p);
    let dens = dm + dst;
    if (dens <= 1e-6) { continue; }
    let al = 1.0 - exp(-dens * ds);
    // the storm's own shade: how much of it lies toward the light from here (its lit side a dark grey, the rest
    // black; a flash of lightning lifts it)
    var stInk = 0.0;
    if (dst > 1e-6) {
      let o = stormD(p + L * 50.0) + stormD(p + L * 150.0);
      let shade = 1.0 - exp(-o * 25.0);
      stInk = (0.05 + 0.07 * shade) * (1.0 - 0.85 * u.storm.z) * dst;
    }
    let k = (stInk + 0.0004 * dm) / dens;
    a.ink += a.T * al * k;
    a.T *= 1.0 - al;
    if (a.T < 0.004) { break; }
  }
  return a;
}

// ------------------------------------------------------------------------------------------------ the brush

// iq's uneven capsule: a stroke from a round head (radius r1) at the origin to a thinner end (r2) at (0, h)
fn sdUCap(p0: vec2f, r1: f32, r2: f32, h: f32) -> f32 {
  let p = vec2f(abs(p0.x), p0.y);
  let b = (r1 - r2) / h;
  let a = sqrt(1.0 - b * b);
  let k = dot(p, vec2f(-b, a));
  if (k < 0.0) { return length(p) - r1; }
  if (k > a * h) { return length(p - vec2f(0.0, h)) - r2; }
  return dot(p, vec2f(a, b)) - r1;
}

// the brush's marks on one of the surface's planes (q, m), in cells of `cell` m: two in a cell, each laid along
// `dir` (down the face, down the slope) with its own lean, each on where `dens` is over its own threshold; kind 0
// 雨点 (范宽's: a short stroke down the face, its head where the tip came down, a little blunter at its tail, all
// leaning a little the one way as one hand lays them — round-headed drops tapering to a point, each its own lean,
// were a leopard's spots), 1 披麻 (long, thin, a little bent), 2 苔点 (a blot). The brush runs dry toward a mark's tail
// (飞白). aa: a pixel, in cells. keep: how much of the layer is laid (0 … 1) — each mark comes in at its own share,
// quickly, so a mark is there or not: the layers crossfaded by their coverage were two half-strength layers of marks
// over each other, a smudge
fn markLayer(q: vec2f, cell: f32, dir: vec2f, dens: f32, kind: i32, aa: f32, seed: u32, keep: f32) -> f32 {
  let g = q / cell;
  let ig = floor(g);
  var cov = 0.0;
  let nrm = vec2f(-dir.y, dir.x);
  let w = max(aa, 0.02);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ig + vec2f(f32(i), f32(j));
      var h = pcg2(bitcast<vec2u>(vec2i(c)) ^ vec2u(seed, seed ^ 0x9e3779b9u));
      for (var k = 0; k < 2; k++) {
        h = pcg(h + 0x68e31da4u);
        if (u01(h) > dens) { continue; }
        let th = 0.1 + 0.8 * u01(pcg(h + 5u));
        let on = smoothstep(th - 0.1, th + 0.1, keep);
        if (on <= 0.0) { continue; }
        let r1 = u01(pcg(h + 1u));
        let r2 = u01(pcg(h + 2u));
        let r3 = u01(pcg(h + 3u));
        let r4 = u01(pcg(h + 4u));
        let ctr = c + vec2f(r1, r2);
        var ang = select((r3 - 0.5) * select(0.55, 0.3, kind == 1), 0.16 + 0.22 * (r3 - 0.5), kind == 0);
        if (kind == 3) { ang = 0.12 * (r3 - 0.5); }
        let ax = cos(ang) * dir + sin(ang) * nrm;
        let ay = -sin(ang) * dir + cos(ang) * nrm;
        let dv = g - ctr;
        var lp = vec2f(dot(dv, ay), dot(dv, ax));
        var d = 1.0;
        var len = 1.0;
        var wd = 0.3;
        if (kind == 0) {
          len = 1.6 + 1.1 * r4;
          wd = 0.16 + 0.08 * r3;
          lp.y += 0.45 * len;
          d = sdUCap(lp, wd, 0.45 * wd, len);
        } else if (kind == 1) {
          len = 2.6 + 1.6 * r4;
          wd = 0.1 + 0.07 * r3;
          lp.y += 0.5 * len;
          lp.x += 0.22 * (r1 - 0.5) * (lp.y / len) * (lp.y / len) * len;
          d = sdUCap(lp, wd, 0.6 * wd, len);
        } else if (kind == 3) {
          // 斧劈: the brush laid on its side and dragged down the plane in one cut — a broad square head where it came
          // down, the edge on the tip's side cut clean, the heel's ragged and closing in on it, narrowing to a dry tail
          // (short and broad, an axe's cut, a facet: four times as long as wide, they read as drips; three, as slashes)
          len = 0.9 + 0.8 * r4;
          wd = 0.5 + 0.3 * r3;
          lp.y += 0.35 * len;
          let v = clamp(lp.y / len, 0.0, 1.0);
          let hard = wd * (1.0 - 0.3 * v);
          let soft = -wd * (1.0 - 0.8 * pow(v, 0.7)) + 0.14 * wd * gnoise(vec2f(lp.y * 4.0, r1 * 17.0));
          // (its head cut on a slant, the axe's edge: the hard side came down first)
          let head = 0.45 * (lp.x - hard) - lp.y;
          d = max(max(lp.x - hard, soft - lp.x), max(head, lp.y - len) * 0.6);
        } else {
          // (点花: a clump of three or four dots, each its own size — one round blot to a mark read as polka dots on
          // the near masses)
          len = 0.01;
          wd = 0.15 + 0.08 * r4;
          d = length(lp * vec2f(1.0, 1.2)) - wd;
          for (var s = 0u; s < 3u; s++) {
            let rs = pcg(h + 10u + s);
            let a = 6.2832 * u01(rs);
            let o = (0.2 + 0.14 * u01(pcg(rs + 1u))) * vec2f(cos(a), sin(a));
            if (s < 2u || r3 > 0.45) { d = min(d, length((lp - o) * vec2f(1.0, 1.2)) - (0.09 + 0.08 * u01(pcg(rs + 2u)))); }
          }
          d += 0.03 * gnoise(lp * 9.0 + r1 * 13.0);
        }
        var m = 1.0 - smoothstep(-w, w, d);
        if (m <= 0.0) { continue; }
        // (飞白: the hairs part toward the tail, in streaks along the stroke)
        let along = clamp(lp.y / len, 0.0, 1.0);
        let streak = smoothstep(-0.25, 0.35, gnoise(vec2f(lp.x / wd * 2.2, r1 * 37.0)));
        var dry = 0.75 * along * along * select(1.0, 0.0, kind == 2);
        // (the cut's: dry from half-way, and along its heel, where few hairs touch)
        if (kind == 3) { dry = min(0.85 * smoothstep(0.3, 1.0, along) + 0.6 * smoothstep(-0.2, -0.9, lp.x / wd), 0.95); }
        m *= mix(1.0, streak, dry);
        var amt = 0.7 + 0.6 * r4;
        // (its head the darkest, where the brush came down full)
        if (kind == 3) { amt *= 1.15 - 0.45 * along; }
        cov = 1.0 - (1.0 - cov) * (1.0 - clamp(m * amt * on, 0.0, 1.0));
      }
    }
  }
  return cov;
}

fn union2(a: f32, b: f32) -> f32 { return 1.0 - (1.0 - a) * (1.0 - b); }
// the marks on the surface at p (normal N): on the plane it most faces (front: down the face; side: down it; top:
// down the slope), at the cell that makes a mark `marks.x` px on the screen (foot: a pixel there, m) — octaves of
// two laid together, the coarser's marks going one by one as the finer's come (markLayer's keep), so a push in finds
// finer marks under the coarser; seed: the layer's own
fn marksAt(p: vec3f, N: vec3f, dens: f32, foot: f32, kind: i32, seed: u32) -> f32 {
  if (dens <= 0.001) { return 0.0; }
  let want = u.marks.x * foot;
  let lv = log2(max(want, 0.01) / 0.125);
  let k0 = floor(lv);
  let f = smoothstep(0.0, 1.0, lv - k0);
  let c0 = 0.125 * exp2(k0);
  let c1 = 2.0 * c0;
  var w = pow(abs(N), vec3f(6.0));
  w = w / (w.x + w.y + w.z);
  // (斧劈 laid on the face's own plane only: the face is one wall; laid two ways over a tower's turning side, the cuts
  // crossed into blots. On the tops, the tops' own: laid by the face's, from above they ran out into smears along the
  // crest)
  if (kind == 3) { w = select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), abs(N.y) > 0.6); }
  var acc = 0.0;
  // (down the face: straight down on the cliff; on the range's flanks 披麻 runs down the fall line — off the summit
  // and out along the ribs, as a painter draws a mountain's texture from its top)
  var dz = vec2f(0.0, -1.0);
  var dx = vec2f(0.0, -1.0);
  if (kind == 1) {
    let fall = vec3f(0.0, -1.0, 0.0) + N * N.y;
    if (length(fall.xy) > 1e-3) { dz = normalize(fall.xy); }
    if (length(fall.zy) > 1e-3) { dx = normalize(fall.zy); }
  }
  // (斧劈 on the face: cut down and out from the crest the plane falls away from, as the brush follows the form)
  // (at 45°, as 马远's cuts go: laid nearly upright, the wedges hung from the crests like ink running down)
  if (kind == 3) { dz = normalize(vec2f(select(-1.0, 1.0, N.x > 0.0), -1.0)); }
  if (w.z > 0.03) {
    acc += w.z * union2(markLayer(p.xy, c0, dz, dens, kind, foot / c0, seed + 11u, 1.0 - f), markLayer(p.xy, c1, dz, dens, kind, foot / c1, seed + 12u, f));
  }
  if (w.x > 0.03) {
    acc += w.x * union2(markLayer(p.zy, c0, dx, dens, kind, foot / c0, seed + 21u, 1.0 - f), markLayer(p.zy, c1, dx, dens, kind, foot / c1, seed + 22u, f));
  }
  if (w.y > 0.03) {
    let sl = N.xz;
    let dl = select(vec2f(0.0, 1.0), normalize(sl), dot(sl, sl) > 1e-4);
    acc += w.y * union2(markLayer(p.xz, c0, dl, dens, kind, foot / c0, seed + 31u, 1.0 - f), markLayer(p.xz, c1, dl, dens, kind, foot / c1, seed + 32u, f));
  }
  return acc;
}

// 冰挂: a fringe of icicles hung from a lip `dy` m above (x along it, m): in two rows of cells, 3.2 m and 1.6 m apart,
// in runs along the lip with gaps between, each its own length — most short, a few long (up to `len` m, the second
// row's half as long) — and width, tapering to its tip; where the run is thickest they crowd into a curtain. (How much
// of an icicle is here, 0 … 1; where across it, −1 … 1: its round, for the light.) Where a cell is under a few pixels
// the fringe goes to its average: a veil fading down from the lip, not a shimmer
fn fringe(x: f32, dy: f32, key: u32, len: f32, foot: f32) -> vec2f {
  if (dy < 0.0 || dy > len) { return vec2f(0.0); }
  let run = gnoise(vec2f(x / 11.0, 0.37 * f32(key & 255u))) + 0.4 * gnoise(vec2f(x / 4.0, 0.91 * f32(key & 127u) + 5.0));
  let on = smoothstep(-0.5, -0.1, run);
  if (on <= 0.0) { return vec2f(0.0); }
  var ic = 0.0;
  var across = 0.0;
  for (var row = 0u; row < 2u; row++) {
    let wI = select(3.2, 1.6, row == 1u);
    let gx = x / wI + 0.37 * f32(row) + 0.11 * f32(key & 15u);
    let ix = floor(gx);
    let h = pcg2(vec2u(bitcast<u32>(i32(ix)), key * 3u + row));
    let r = u01(pcg(h + 1u));
    let L = len * select(1.0, 0.45, row == 1u) * mix(0.15, 1.0, r * r) * mix(0.6, 1.0, on);
    let cx = ix + 0.5 + 0.3 * (u01(pcg(h + 2u)) - 0.5);
    let k = clamp(dy / L, 0.0, 1.0);
    let hw = 0.4 * mix(0.55, 1.0, u01(pcg(h + 3u))) * mix(1.0, 1.3, smoothstep(0.35, 0.8, run)) * pow(1.0 - k, 0.7);
    let aa = foot / wI;
    let d = abs(gx - cx);
    var a = select(0.0, 1.0 - smoothstep(hw - aa, hw + aa, d), u01(h) < 0.85 * on && dy < L);
    // (a few pixels to a cell or fewer: the row's average coverage at this depth under the lip. From five pixels a
    // cell down the teeth were told one by one in a row, evenly: a comb under every ledge)
    let avg = 0.4 * on * (1.0 - smoothstep(0.0, 0.35 * len * select(1.0, 0.45, row == 1u), dy));
    a = mix(a, avg, smoothstep(0.07, 0.2, aa));
    if (a > ic) {
      ic = a;
      across = (gx - cx) / max(hw, 1e-3);
    }
  }
  return vec2f(ic, clamp(across, -1.0, 1.0));
}
// the cliff's ice: under its columns' joints (colJoint) — a ledge's lip, an overhang — a fringe of icicles, and down
// the rock under them a glaze in streaks, thinning downward: where the fall's spray has frozen, near it and thinning
// out across the face, and beyond that where a seep comes down — most of the far face bare rock, its joints dry (an
// icicled lip at every joint, evenly over the face, read as a grid). (The icicles, 0 … 1; across one; the glaze, 0 … 1)
fn cliffIce(p: vec3f, foot: f32) -> vec3f {
  // (in the fall's hollows, under its lips (iceTiers): its long fringe hanging before the dark rock)
  let rf = p.x - fallX(p.y);
  if (abs(rf) < fallHalf(p.y) + 4.0) {
    let ti = iceTiers(p.x, p.y);
    if (ti.x <= 2.0 && ti.z < 26.0) {
      let f = fringe(p.x / 2.0, ti.z / 2.0, bitcast<u32>(i32(ti.x)) * 13u + 5u, 13.0, foot / 2.0);
      if (f.x > 0.0) { return vec3f(f.x, f.y, 0.0); }
    }
  }
  let j = colJoint(p.x, p.y);
  if (j.x > 70.0) { return vec3f(0.0); }
  let spray = 1.0 - smoothstep(20.0, 190.0, abs(p.x - fallX(p.y)) - fallHalf(p.y));
  let seep = smoothstep(0.3, 0.62, gnoise(vec2f(p.x / 70.0 + 7.7, p.y / 520.0 + 0.4)));
  let zone = max(spray, seep);
  if (zone <= 0.0) { return vec3f(0.0); }
  let key = bitcast<u32>(i32(j.z)) * 7u + 3u;
  // (and along a ledge in runs a few tens of metres long: all along every one, a comb under each)
  let along = smoothstep(0.05, 0.4, gnoise(vec2f(p.x / 38.0, f32(key & 255u) * 0.37 + 4.1)));
  let much = smoothstep(0.4, 0.75, u01(pcg2(vec2u(key, 7u)))) * (0.55 + 0.45 * smoothstep(0.0, 4.0, abs(j.y))) * zone * along;
  let f = fringe(p.x, j.x, key, 26.0 * much, foot);
  let reach = mix(18.0, 65.0, u01(pcg2(vec2u(key, 9u))));
  let streak = smoothstep(-0.15, 0.45, gnoise(vec2f(p.x / 2.6 + 0.3 * p.z, j.x / 34.0 + f32(key & 63u))) + 0.3 * gnoise(vec2f(p.x / 0.9, j.x / 9.0)));
  let gl = much * (1.0 - smoothstep(0.0, reach, j.x)) * streak;
  return vec3f(f.x, f.y, gl);
}

// 擦: the dry brush rubbed over a plane along its cuts (dir) — the hairs' streaks, a few pixels apart on the screen
// however far, in passes with the light left between them; world-fixed at two octaves crossfaded by the pixel's size
// (foot), as the marks are. 0 … 1
fn caAt(q: vec2f, dir: vec2f, foot: f32, seed: f32) -> f32 {
  let lv = log2(max(2.5 * u.marks.x * foot, 0.01));
  let k0 = floor(lv);
  let f = smoothstep(0.0, 1.0, lv - k0);
  var acc = 0.0;
  for (var o = 0; o < 2; o++) {
    let c = exp2(k0 + f32(o));
    let a = vec2f(dot(q, dir), dot(q, vec2f(-dir.y, dir.x))) / c;
    // (short, a dab of the dry brush each: long and even, the streaks were rain across the face)
    let hair = smoothstep(0.2, 0.55, gnoise(vec2f(a.x / 3.2, a.y / 0.55) + vec2f(seed, 1.7 * f32(o))));
    let brushPass = smoothstep(0.05, 0.5, gnoise(vec2f(a.x / 4.5, a.y / 2.2) + vec2f(seed + 3.7, 5.1 * f32(o))));
    acc += select(1.0 - f, f, o == 1) * hair * brushPass;
  }
  return acc;
}

// clumps on the surface at the marks' own scale there (a clump a few dabs across): world-fixed noise at two octaves
// crossfaded by the pixel's size, so the clumps stay where they lie as the camera moves (marksAt's way); about [-1, 1]
fn clumpsAt(p: vec3f, foot: f32, seed: f32) -> f32 {
  let lv = log2(max(4.0 * u.marks.x * foot, 0.5));
  let k0 = floor(lv);
  let s0 = exp2(k0);
  return mix(gn3(p / s0 + seed), gn3(p / (2.0 * s0) + seed + 7.1), smoothstep(0.0, 1.0, lv - k0));
}

// 积墨: the dabs laid in layers, each once the last is dry and only where the rock is darker than the last (the
// light left to breathe between them, 透气): each layer's threshold a step up the tone, its own seed, its dabs a
// little smaller; a layer covers about two fifths of the rock where it is darkest, the four together about six
// sixths less one (bingya.ts LAYERS). The marks' coverage summed over the layers (0 … 4)
fn jimo(p: vec3f, N: vec3f, T: f32, foot: f32, kind: i32) -> f32 {
  var acc = 0.0;
  for (var k = 0; k < 4; k++) {
    let th = 0.3 + 0.15 * f32(k);
    let d = smoothstep(th, th + 0.2, T);
    if (d <= 0.0) { break; }
    acc += marksAt(p, N, 0.3 * d, foot * (1.0 - 0.1 * f32(k)), kind, 100u * u32(k + 1));
  }
  return acc;
}

// a wash in levels (渲染: a painter grades a form in a few passes, each drying with an edge): the tone T in three
// soft steps whose edges wander on the surface (by nk);
// each step's edge a little darker (the pigment run to the wet edge)
fn washOf(T: f32, p: vec3f, foot: f32, nk: f32) -> f32 {
  // (its edges wander in three dimensions: a noise of the plane would lie across a slope in contours)
  let s = 1.0 / max(foot * 40.0, 6.0);
  let n1 = gn3(p * s * 0.9 + vec3f(1.3, 7.1, 0.4));
  let n2 = gn3(p * s * 1.7 + vec3f(5.5, 2.2, 8.8));
  let tv = T + nk * (0.07 * n1 + 0.035 * n2);
  var w = 0.0;
  var rim = 0.0;
  let ths = vec3f(0.22, 0.48, 0.74);
  for (var k = 0; k < 3; k++) {
    let th = ths[k];
    let e = smoothstep(th - 0.035, th + 0.035, tv);
    w += e / 3.0;
    rim += e * exp(-pow((tv - th - 0.05) / 0.035, 2.0));
  }
  return w + 0.18 * rim;
}

// ------------------------------------------------------------------------------------------------ the sky

// the world's own sky (the lab; in the film the sky is its cards'): by night grey, lighter round the moon (烘云托月),
// the moon left white; at dawn (the sun behind us, low) the earth's shadow along the horizon in 花青-grey, the band
// of 胭脂 over it (the belt of Venus), pale 花青 above. (墨 coarse, 墨 fine, 花青, 胭脂: on the brush's scale, as
// bingya.ts NIGHT_SKY lays them — 淡 × 0.3 … 1, 花青 0.06 … 0.1)
fn skyInk(rd: vec3f) -> vec4f {
  let night = u.sky.x;
  let el = rd.y;
  let up = smoothstep(-0.05, 0.8, el);
  var c = night * (0.025 + 0.055 * up);
  var f = night * (0.01 + 0.02 * up);
  var hq = night * (0.06 + 0.04 * smoothstep(0.0, 0.6, el));
  if (u.moonDir.w > 0.0) {
    let a = acos(clamp(dot(rd, u.moonDir.xyz), -1.0, 1.0));
    let halo = exp(-pow(a / (7.0 * u.moonDir.w), 2.0));
    let disc = 1.0 - smoothstep(u.moonDir.w * 0.97, u.moonDir.w * 1.03, a);
    let k = (1.0 - 0.75 * halo) * (1.0 - disc);
    c *= k;
    f *= k;
    hq *= (1.0 - 0.6 * halo) * (1.0 - disc);
  }
  let dawn = u.keyLook.x * (1.0 - night);
  let shade = 1.0 - smoothstep(-0.01, 0.045, el);
  let belt = exp(-pow((el - 0.075) / 0.05, 2.0));
  c += dawn * 0.02 * shade;
  hq += dawn * (0.08 * shade + 0.05 * smoothstep(0.12, 0.7, el));
  return vec4f(c, f, hq, dawn * 0.05 * belt * (1.0 - shade));
}

// ------------------------------------------------------------------------------------------------ the painter

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let W = u.res.x;
  let H = u.res.y;
  if (f32(gid.x) >= W || f32(gid.y) >= H) { return; }
  let pix = vec2f(gid.xy) + 0.5 + u.res.zw;
  // (debug, for timing: parts of the painting left out — shan.ts ShanLook.skip)
  let skip = u32(u.dbg.y);
  // the pixel's place on the screen's sheet (320 × 180 mm, y up), the frame turned by the roll as painting.wgsl
  // turns it; the ray through it from the eye (the lens shifted, the camera never turning: verticals stay upright)
  let pixMm = 320.0 / W;
  let scr = vec2f(pix.x - 0.5 * W, 0.5 * H - pix.y) * pixMm;
  let rc = cos(u.lens.z);
  let rs = sin(u.lens.z);
  let sp = vec2f(rc * scr.x + rs * scr.y, rc * scr.y - rs * scr.x);
  let F = 90.0 / u.eye.w;
  var rd = normalize(vec3f(u.lens.x + sp.x / F, u.lens.y + sp.y / F, -1.0));
  var ro = u.eye.xyz;
  let pixAng = pixMm / F;
  if (u.dbg.x == 2.0) {
    // the map: straight down on the land over the range's field
    let q = vec2f(gid.xy) / vec2f(W, H);
    ro = vec3f(u.rectR.x + q.x * u.rectR.z, YMAX, u.rectR.y + q.y * u.rectR.w);
    rd = vec3f(0.0, -1.0, 0.0);
  }

  // march
  var t = 0.5;
  var tPrev = 0.5;
  var inside = false;
  var m = M_NONE;
  var hit = false;
  // (a ray grazing over the cloud sea toward the far peaks crawls; its least step grows with the distance — a pixel's
  // width there and more — and it may take many: one that ran out short of them left a band along the horizon)
  for (var i = 0; i < 640; i++) {
    let p = ro + rd * t;
    if (p.y > YMAX && rd.y >= 0.0) { break; }
    let foot = max(t * pixAng, 0.02);
    let s = sceneSd(p, foot);
    if (s.d < 0.4 * foot && s.m != M_NONE) {
      hit = true;
      inside = s.d < 0.0;
      m = s.m;
      break;
    }
    tPrev = t;
    var step = max(s.d, (0.3 + 0.5 * smoothstep(2000.0, 20000.0, t)) * foot);
    // (coming down over the cloud sea: never past its ceiling in a step — the land's distance knows nothing of it. A
    // bound on the distance itself had a ray grazing just over the ceiling crawl along it, short of the far peaks: a
    // seam across the range when the eye was at its height)
    if (u.sea.w > 0.0 && rd.y < 0.0 && p.y >= seaCeil()) {
      step = min(step, (p.y - seaCeil() + 0.1 * u.sea.z) / -rd.y);
    }
    t += step;
    if (t > TMAX) { break; }
  }
  // (back up to the surface: a few halvings between the last two steps — from the last one outside, if this one has
  // gone in)
  if (hit) {
    var a = select(max(t - 2.0 * max(t * pixAng, 0.02), 0.0), tPrev, inside);
    var b = t;
    for (var i = 0; i < select(6, 10, inside); i++) {
      let c = 0.5 * (a + b);
      if (sceneSd(ro + rd * c, max(c * pixAng, 0.02)).d < 0.0) { b = c; } else { a = c; }
    }
    t = b;
  }
  let jit = ign(vec2f(gid.xy) + 7.0 * u.res.zw);
  var A = vec4f(0.0);
  var B = vec4f(0.0);
  var depth = 60000.0;
  var fogT = 1.0;
  var lineK = 1.0;

  if (!hit) {
    // the sky: the world's own, or left to the cards; the cloud and mist before it
    var air = Air(1.0, 0.0, 0.0);
    if ((skip & 1u) == 0u) { air = airAlong(ro, rd, 40000.0, jit); }
    var ink = vec4f(0.0);
    var hides = 1.0 - air.T;
    // (over the cloud sea the horizon left to the paper, the sky's wash going out over it, as a painter leaves the far
    // edge of the cloud unpainted: the sea's far edge against the sky's card was ruled across the frame)
    if (u.range.x > 0.0) { hides = max(hides, u.range.x * (1.0 - smoothstep(-0.012, u.range.y, rd.y))); }
    if (u.sky.y > 0.0) {
      ink = skyInk(rd);
      hides = 1.0;
    }
    A = vec4f(ink.x * air.T, ink.y * air.T + air.ink * u.marks.z, ink.z * air.T + air.hq, 0.0);
    B = vec4f(ink.w * air.T, 0.0, hides, 0.5);
    fogT = air.T;
  } else {
    let p = ro + rd * t;
    let foot = max(t * pixAng, 0.02);
    // the air between (its use below: the mist takes the ink away, the cloud adds its own)
    var air = Air(1.0, 0.0, 0.0);
    if ((skip & 1u) == 0u) { air = airAlong(ro, rd, t, jit); }
    if ((skip & 32u) != 0u) {
      textureStore(outA, gid.xy, vec4f(0.0, 0.1, 0.0, 0.0));
      textureStore(outB, gid.xy, vec4f(0.0, 0.0, 1.0, 0.5));
      textureStore(outD, gid.xy, vec4f(u.eye.z - p.z, 1.0, 0.0, 0.0));
      return;
    }
    // (on the land, a texel of the field it is in at least: the near field's 1.6 m, the range's 12 m)
    let qn = (p.xz - u.rectN.xy) / u.rectN.zw;
    let texel = select(u.rectR.z / f32(textureDimensions(rangeH).x), u.rectN.z / f32(textureDimensions(nearH).x),
      all(qn > vec2f(0.03)) && all(qn < vec2f(0.97)));
    let eMin = select(0.08, texel, m == M_LAND);
    let N = normalAt(p, foot, eMin);
    // (the light as a painter sees it falls on the big form, not on the grain: the normal without the fine relief —
    // on the range over a few pixels at least: lit by every rib of its relief, a far giant was a game's terrain)
    // (on the near masses by their big form alone, their ribs and shoulders: lit by every crag's facets, near, they
    // were a CG terrain's, white squiggles on a grey cone)
    let nearL = select(0.0, nearOf(p.xz), m == M_LAND);
    var Nb = N;
    if ((skip & 16u) == 0u) { Nb = normalAt(p, select(max(foot, 6.0), mix(max(6.0 * foot, 6.0), 60.0, nearL), m == M_LAND), eMin); }
    // the range seen over the sea (range.w; not her cliff's own ground, not the near masses): painted as a painter's
    // mountains going back (三远) — the middle rows grey, the far pale 花青 (近浓远淡: farness), each by its height
    // over the cloud, lit by its big form alone (Ny: the normal over a few hundred metres). (By the pixel's facets,
    // the far giants were a 3-D terrain's: a hundred small lit planes, spiked summits, the snow in blotches)
    let yuanK = select(0.0, u.range.w * smoothstep(2200.0, 3500.0, length(p.xz)) * (1.0 - nearL), m == M_LAND);
    let farness = smoothstep(15000.0, 33000.0, t);
    var Ny = Nb;
    if (yuanK > 0.0) { Ny = landN(p.xz, clamp(0.012 * t, 200.0, 450.0), foot); }
    depth = u.eye.z - p.z;
    // the light
    let L = u.key.xyz;
    // (the ice by its columns, not by its finest flutes: those come and go under a pixel and would shimmer)
    var Nl = Nb;
    if ((skip & 16u) == 0u && m == M_ICE) { Nl = normalAt(p, max(foot, 3.0), 0.08); }
    let ndl = dot(Nl, L);
    // (the cliff and its ice lit by how each plane turns to the light, not by what the pillars cast on each other:
    // half there in the penumbra, their shadows broke the planes into a marbling of white and grey, and the wash's
    // levels drew its contours; on its tops, the ledges' snow, a grazing shadow lay in bands, an agate's)
    let castK = select(1.0, 0.0, m == M_CLIFF || m == M_ICE) * (1.0 - nearL) * (1.0 - yuanK);
    // (and the brush's marks laid on them by that form too: by the fine relief's normal the marks' projections
    // flipped along every crease, and the dots were drawn out into a grain down the slopes)
    let Nm = normalize(mix(N, Nb, nearL));
    var sh = 0.0;
    if (ndl > 0.0 && u.key.w > 0.0) {
      sh = 1.0;
      if ((skip & 2u) == 0u && castK > 0.0) { sh = mix(1.0, softShadow(p + Nl * (0.6 + 2.0 * foot), L, max(foot, 2.0)), castK); }
    }
    // (dawn: the earth's shadow sinking down the range — lit only above its top)
    if (u.keyLook.y > -1e4) { sh *= smoothstep(u.keyLook.y - u.keyLook.z, u.keyLook.y + u.keyLook.z, p.y); }
    let direct = max(ndl, 0.0) * sh * u.key.w;
    var ao = 1.0;
    if ((skip & 4u) == 0u) { ao = aoAt(p, Nb, foot); }
    let skyL = (0.5 + 0.5 * Nb.y) * ao;
    // the light as the painter takes it: on a thing or not, a dry edge between (李可染's 逆光: the mass in shade,
    // the light only on what turns to it), the darkest in the clefts
    // (the night's cliff lit only where it turns well to the moon — its towers' right sides, the ledges' tops — the
    // rest 积墨: lit wherever the moon reached at all, it was grey all over, or, its lit planes darkened, a black slab)
    let nightC = select(0.0, 1.0 - u.keyLook.x, m == M_CLIFF);
    var lit = smoothstep(mix(0.06, 0.32, nightC), mix(0.3, 0.55, nightC), direct);
    // (the range: by its big form, the earth's shadow as on the rest)
    var earth = 1.0;
    if (u.keyLook.y > -1e4) { earth = smoothstep(u.keyLook.y - u.keyLook.z, u.keyLook.y + u.keyLook.z, p.y); }
    let ndlY = dot(Ny, L);
    lit = mix(lit, smoothstep(0.0, 0.4, ndlY * u.key.w * earth), yuanK);
    let cleft = smoothstep(0.8, 0.3, ao) * (1.0 - 0.7 * nearL) * (1.0 - 0.85 * yuanK);
    let far = exp(-t / u.ice.y);
    if (u.dbg.x == 1.0) {
      let bright = clamp(0.95 * direct + 0.3 * skyL, 0.0, 1.0);
      A = vec4f(0.0, 0.12 * (1.0 - bright), 0.0, 0.0);
      B = vec4f(0.0, 0.0, 1.0, 0.5);
    } else if (m == M_SEA) {
      // the sea of cloud: paper, its billows' far sides and hollows 花青 with a breath of 墨 (qianshan.ts: the heads
      // left white against the troughs behind them), the first light warm on their tops; its outline mostly lifted
      // (shade: the troughs, low between the heads; the sides turned from the light)
      let lv = seaLevel(p.xz);
      let low = smoothstep(lv + 0.1 * u.sea.z, lv - 0.9 * u.sea.z, p.y);
      let T = 0.15 * (1.0 - lit) + 0.75 * low;
      let k = smoothstep(0.25, 0.95, T);
      let air = 0.4 + 0.6 * far;
      let warm = u.keyLook.w * lit;
      // (the first light on it a breath only: more, and its lit heads went the colour of sand — under the day's paper
      // as it is now, not burnt to white, even the breath that was there was a sea of sand)
      A = vec4f(0.02 * k * air, 0.006 * k * air, (0.03 + 0.17 * k) * k * air, 0.004 * warm);
      B = vec4f(0.002 * warm, 0.0, 1.0, 0.08 + 0.12 * gnoise(p.xz / 40.0));
      // (its far edge not drawn: going out under the sky it fades into it, as the cloud round the peaks' feet does.
      // Its outline where the sky or a far foot stood behind it was a ruled line across the frame, the horizon a ruler)
      lineK = 1.0 - smoothstep(2500.0, 9000.0, t);
      // (the eye in the cloud — met at the first step: its white, and its billows streaming past the eye as the camera
      // goes down through it, the hollows between them a breath of 花青 and 墨, the nearer larger. Nothing but its white
      // was a blank sheet for most of a second: a dropped frame, not a cloud)
      if (t < 1.0) {
        var sh = 0.0;
        var wsum = 0.0;
        for (var k = 0; k < 4; k++) {
          let d = 14.0 * exp2(f32(k));
          let n = fbm3((ro + rd * d) / (0.9 * d) + vec3f(3.1, 7.7, 1.3) * f32(k + 1), 3);
          let w = exp2(-0.6 * f32(k));
          sh += w * smoothstep(0.02, 0.3, n);
          wsum += w;
        }
        sh /= wsum;
        // (its hollows a breath of 花青 only: deeper, the frame went from the white sea to a blue-grey fog and back to
        // the white paper — two cuts)
        A = vec4f(0.0, 0.02 * sh, 0.09 * sh, 0.0);
        B = vec4f(0.0, 0.0, 1.0, 0.0);
      }
    } else {
      // what lies here: rock (the cliff's, the range's), snow where it can lie, ice
      // (the pixel's reach on the surface: where the ray grazes it — the valley's floor — longer than its width: the
      // finer noises there under a pixel go, or they speckle)
      let footG = foot / max(abs(dot(Nb, rd)), 0.2);
      let fineG = 1.0 - smoothstep(0.8, 2.5, footG);
      let nz = gnoise(p.xz / 9.0 + p.y / 23.0) * 0.6 + gnoise(p.xz / 2.3) * 0.4 * fineG;
      var snow = 0.0;
      if (m != M_ICE) {
        // (down the range's flanks the snow lies in the gullies' runs and the rock shows in the ribs between)
        // (the runs a pixel wide or more wherever they are: broad far off, so the snow giants are white with their
        // rock ribs drawn, not speckled)
        let rs = max(45.0, 6.0 * footG);
        let runs = select(0.22 * gnoise(vec2f(dot(p.xz, normalize(vec2f(Nb.z, -Nb.x) + 1e-4)) / rs, p.y / (9.0 * rs))), 0.0, m == M_CLIFF);
        // (on the cliff it lies in broken runs along its ledges, a few metres on, a few off)
        let brk = select(0.0, 0.3 * gnoise(vec2f(p.x / 6.0 + p.z / 6.0, p.y / 3.0 + 1.9)) * (1.0 - smoothstep(1.5, 4.0, footG)), m == M_CLIFF);
        let flat = Nb.y + 0.14 * nz * (1.0 - smoothstep(1.0, 4.0, footG)) + runs + brk;
        // (on the range: above the snow line; on the cliff: its ledges and its top)
        let line = select(smoothstep(u.sky.z - 250.0, u.sky.z + 250.0, p.y + 150.0 * nz), 1.0, m == M_CLIFF);
        // (on the cliff only its ledges and top hold it; on the range it lies on all but the steep ribs)
        // (high on the giants it lies on all but the steepest rock)
        let lo = select(0.3 - 0.15 * smoothstep(u.sky.z, u.sky.z + 600.0, p.y), 0.52, m == M_CLIFF);
        snow = u.sky.w * smoothstep(lo, lo + 0.2, flat) * line;
        // (down the face only some of its ledges hold it, each run its own length: snow on every step, the same short
        // white at every joint, read as a comb)
        if (m == M_CLIFF) {
          let jl = colJoint(p.x, p.y);
          let keepL = smoothstep(0.45, 0.65, u01(pcg2(vec2u(bitcast<u32>(i32(jl.z)), 17u))))
            * smoothstep(-0.15, 0.25, gnoise(vec2f(p.x / 23.0, 0.37 * jl.z)));
          snow *= mix(keepL, 1.0, smoothstep(skyline(p.x) - 30.0, skyline(p.x) - 8.0, p.y));
        }
        // (and along the cliff's top, a rim — its cornice seen from below, thicker in drifts, the rock bare between
        // them here and there: bingya.ts's snow, the edge left white against the night. A few metres all along, from
        // the whole cliff's distance it was a white line drawn round the top, a cartoon's outline)
        if (m == M_CLIFF) {
          // (its lower edge wandering slowly: with a noise a few metres long it hung in teeth, a cake's icing)
          let rimW = (4.0 + 10.0 * smoothstep(0.1, 0.7, gnoise(vec2f(p.x / 15.0, 2.7)) + 0.25 * gnoise(vec2f(p.x / 7.0, 8.1))))
            * smoothstep(-0.5, -0.15, gnoise(vec2f(p.x / 23.0 + 4.4, 1.7)));
          // (not on what stands out before the face's top: the plum's rock has its own snow, on its top)
          let fzTop = faceZ(p.x, skyline(p.x));
          // (on the top behind it, only in patches: the rock dark between — from far off a tower's top, not a slab)
          let back = fzTop - p.z;
          // (by the top's own relief, topAt: lying in its hollows, the rock bare on its crowns — the snow's patches the
          // shapes of the rock, not blots of their own)
          let crown = gnoise(vec2f(p.x / 31.0, p.z / 27.0 + 3.3)) + 0.4 * gnoise(vec2f(p.x / 9.0 + 1.1, p.z / 8.5));
          // (the rock the most of it: from far off, from above, a dark crest flecked with snow, not a white roof)
          snow *= mix(1.0, smoothstep(0.08, -0.17, crown + 0.25 * gnoise(p.xz / 3.1)), smoothstep(8.0, 25.0, back));
          snow = max(snow, u.sky.w * smoothstep(-0.7, 0.7, rimW - (topAt(p.x, p.z) - p.y)) * smoothstep(fzTop + 7.0, fzTop + 3.0, p.z)
            * (1.0 - smoothstep(10.0, 18.0, back)));
          // (on the top the rock comes through it here and there: dark knuckles in the white)
          let knuckle = smoothstep(0.35, 0.6, gnoise(p.xz / 7.0 + vec2f(1.3, 8.8)) + 0.35 * gnoise(p.xz / 2.2) * fineG - 0.3 * Nb.y);
          snow *= 1.0 - knuckle * smoothstep(0.6, 0.9, Nb.y + 0.3) * smoothstep(-3.0, 0.0, p.y - topAt(p.x, p.z));
        }
      }
      // (the range from the view: its snow left as paper over the tops and shoulders by the big form, its edge
      // wandering over hundreds of metres — by the runs and the facets it lay in blotches)
      if (yuanK > 0.0 && m == M_LAND) {
        let sw = 160.0 * gnoise(p.xz / 700.0 + vec2f(2.2, 5.1)) + 60.0 * gnoise(p.xz / 230.0 + vec2f(0.4, 7.3));
        let sY = u.sky.w * smoothstep(u.sky.z - 100.0, u.sky.z + 250.0, p.y + sw)
          * smoothstep(0.2, 0.45, mix(Ny.y, Nb.y, 0.3) + 0.12 * gnoise(p.xz / 400.0 + vec2f(9.1, 1.4)));
        snow = mix(snow, sY, yuanK);
      }
      // (the near masses are low hills in bloom, no snow on them: it lay in runs across their slopes, white contours)
      snow *= 1.0 - nearL;
      if ((skip & 128u) != 0u) { snow = 0.0; }
      let ice = select(0.0, 1.0, m == M_ICE);
      // (the ice by the round of its columns as the light comes to them, not by the rock's cast shadow: the painter
      // shades its form — the side from the moon 花青, the side to it paper and 蛤粉)
      let litI = smoothstep(-0.3, 0.3, ndl) * (0.75 + 0.25 * sh);
      // (and the fall as one round thing: its side from the moon (the left) going into 花青 across it — lit by its
      // columns alone it was a flat white band)
      let sideI = ice * smoothstep(0.1, -0.9, (p.x - fallX(p.y)) / fallHalf(p.y));
      // the painter's tone (0 paper … 1 black). The rock: near black in the shade (积墨), pale where the light
      // reaches, darkest in the clefts; on the range breathing lighter in runs down its slopes (across them by the
      // level's line, down them by height — a run never lies across a slope in a band, and is never a round blot); the
      // ice and the snow barely. (On the cliff, under the moon from the front and right, each pillar's planes are its
      // light and dark — the face's 墨分五色 — and each pillar its own tone, a shade lighter or darker than the next.
      // Runs breathing down the face and masses laid over them, with the wash's edges wandering, read as a
      // camouflage of soft blots: a noise laid on a wall, not a painter's tones)
      let ctr = normalize(vec2f(Nb.z, -Nb.x) + 1e-4);
      let rr = max(50.0, 8.0 * foot);
      // (on the near masses in soft patches, no runs: there the light's normal turns over a few pixels, and the runs'
      // direction turning with it swept the noise by kilometres — a ruled grain of contours down their slopes; laid
      // one way across them, diagonal stripes)
      // (in three dimensions: a noise of a plane through them, (x, z + 0.6 y), lay along their slopes facing us in
      // upright stripes — a melon's)
      let patchN = gn3(p / (1.6 * rr) + vec3f(4.1, 0.7, 2.9));
      let breathe = select(smoothstep(0.05, 0.75, mix(gnoise(vec2f(dot(p.xz, ctr) / rr, p.y / (4.0 * rr) + 2.0)), patchN, nearL)), 0.0, m == M_CLIFF);
      // (each mass its own tone)
      let ck = columns2k(p.x, p.y);
      let colT = select(0.0, 0.22 * (colHash(ck, -21.0) - 0.5), m == M_CLIFF);
      // (on the cliff the lit planes a pale wash, each pillar its own, the dark put in the shade: lit to nearly bare
      // paper, the rock was as white as its ice. By day nearer the paper — at the night's, under the first light its
      // lit planes went the brown of a model's rock, the dabs on them blotches; at the paper itself, under the 赭石,
      // a cream plastic: a pale wash of 墨 left on them)
      // (and from far off, out over the sea, her cliff one dark mass among the rows, the nearest and the deepest (近浓):
      // its lit planes as pale as near, it was a loaf of bread in the cloud)
      let awayC = select(0.0, smoothstep(2500.0, 7000.0, t), m == M_CLIFF);
      // (by night the cliff 积墨 all over, its lit planes too a deep grey, so that only the ice and the snow are white:
      // lit to a pale grey, it was as light as the sky, and the fall nothing against it)
      var Tr = clamp(select(0.9, 0.95, m == M_CLIFF) - select(0.6, 0.53 + 0.07 * u.keyLook.x, m == M_CLIFF) * lit - 0.16 * breathe + 0.3 * cleft + colT + 0.25 * awayC, 0.0, 1.0);
      // (the near masses one 泼墨 tone by their height — deepest high, going pale down into the cloud — the light a
      // breath on it: lit plane by plane they were modelled, a CG hill)
      Tr = mix(Tr, clamp(0.12 + 0.68 * smoothstep(0.0, 650.0, p.y - seaLevel(p.xz) + 60.0 * nz) - 0.14 * lit - 0.1 * breathe, 0.0, 1.0), nearL);
      // (the range from the view the same way, a row a tone: the middle rows grey, the far pale — deepest at the
      // summits, going into the cloud below; the light a breath on the big form)
      let Ty = mix(0.66, 0.36, farness) * (0.22 + 0.78 * smoothstep(-40.0, 520.0 + 300.0 * farness, p.y - seaLevel(p.xz) + 50.0 * nz))
        * (1.0 - 0.25 * lit) + 0.04 * (1.0 - lit);
      Tr = mix(Tr, clamp(Ty, 0.0, 1.0), yuanK);
      // (烘托: the rock either side of the fall laid darker, so the ice's white stands against it — lit as the face
      // is, the pillars beside it were as pale as the ice)
      let byFall = select(0.0, 1.0 - smoothstep(4.0, 70.0, abs(p.x - fallX(p.y)) - fallHalf(p.y)), m == M_CLIFF);
      Tr = clamp(Tr + 0.28 * byFall, 0.0, 1.0);
      var Ti = clamp(0.03 + 0.55 * (1.0 - litI) + 0.25 * cleft + 0.3 * sideI, 0.0, 1.0);
      if (m == M_ICE) {
        // (under each of the fall's lips (iceTiers) the bulge's shadow over the tier below, its hollow dark, and the
        // fringe of long icicles hanging in it, shaded by their round: white against the dark)
        let ti = iceTiers(p.x, p.y);
        if (ti.x <= 2.0) {
          let dyT = ti.z;
          let hol = tierHollow(p.x - fallX(p.y), ti.x) * (1.0 - smoothstep(14.0, 26.0, dyT))
            * smoothstep(0.3, 0.65, abs(p.x - fallX(p.y)) / fallHalf(p.y));
          // (the fringe at twice the face's scale: great icicles, told one by one from the whole cliff's distance)
          let fr = fringe(p.x / 2.0, dyT / 2.0, bitcast<u32>(i32(ti.x)) * 13u + 5u, 13.0, foot / 2.0);
          let nT = vec3f(fr.y, 0.0, sqrt(max(1.0 - fr.y * fr.y, 0.0)));
          let litT = smoothstep(-0.25, 0.45, dot(nT, L)) * (0.75 + 0.25 * sh);
          // (under the lip a breath darker only: a dark band under each, all the way across, read as a cake's layers)
          // (the hollows lighter than they were: at 0.62, a dark band across the fall under every lip — a cake's layers)
          let dark = mix(clamp(Ti + 0.07 * (1.0 - smoothstep(0.0, 7.0, dyT)), 0.0, 1.0), 0.45, hol);
          Ti = mix(dark, 0.03 + 0.45 * (1.0 - litT), fr.x);
        }
      }
      let Ts = 0.1 * (1.0 - lit) + 0.16 * cleft;
      // 百丈冰: the whole face hung with ice — under every ledge and overhang its icicles, the rock under them glazed
      // (cliffIce): the glaze paler and cool, the icicles shaded by their round as the ice is (the side to the light
      // paper and 蛤粉, the other 花青)
      var hang = vec3f(0.0);
      if (m == M_CLIFF && Nb.y < 0.45 && (skip & 256u) == 0u) { hang = cliffIce(p, foot) * (1.0 - snow); }
      let nI = vec3f(hang.y, 0.0, sqrt(max(1.0 - hang.y * hang.y, 0.0)));
      let litC = smoothstep(-0.25, 0.45, dot(nI, L)) * (0.6 + 0.4 * sh);
      Tr = mix(Tr, mix(Tr, 0.2 + 0.32 * (1.0 - lit), 0.7), hang.z);
      Tr = mix(Tr, 0.05 + 0.4 * (1.0 - litC), hang.x);
      let T = mix(mix(Tr, Ti, ice), Ts, snow);
      // far off the range goes pale and flat (平远): washes thinner, the marks fewer, a pale 花青 instead
      // (on the near masses one wash graded smooth, 泼墨: its levels were contours ruled round them)
      // (on the cliff its edges wander a little only: wandering as the range's, near, its levels were a camouflage)
      // (the range from the view graded smooth too, its distance in its tone already)
      var wash = mix(washOf(T, p, foot, select(1.0, 0.35, m == M_CLIFF)), T, max(nearL, yuanK)) * mix(0.3 + 0.7 * far, 1.0, yuanK);
      if ((skip & 64u) != 0u) { wash = T * (0.3 + 0.7 * far); }
      // the brush: 雨点 down the cliff in rains (the dabs gathered in runs down its grain), 披麻 down the range's
      // flanks; none in the snow or on the ice
      let kind = select(1, 3, m == M_CLIFF);
      // (the dabs in clumps, the light left between — on the cliff upright, a few metres across and twice as tall,
      // and in thin rains down them; on the range in patches down the flanks)
      let fx = (p.x + 0.4 * p.z);
      // (on the cliff clumps as wide as tall: drawn out down the face, the shade's edge hung in fingers, ink running)
      let clump = select(gnoise(vec2f(p.x / 70.0 + p.y / 150.0, p.z / 70.0 + 3.1)),
        gnoise(vec2f(fx / 11.0, p.y / 11.0 + 5.0)) + 0.5 * gnoise(vec2f(fx / 4.0, p.y / 4.0 + 1.3)), m == M_CLIFF);
      // (far off no clumps: they would speckle the far peaks in blotches a few pixels across)
      let rain = select(0.26, 0.15, m == M_CLIFF) * clump * (1.0 - smoothstep(2500.0, 9000.0, t) * select(1.0, 0.0, m == M_CLIFF)) * (1.0 - select(0.0, 0.8 * lit, m == M_CLIFF));
      // (on the range the marks sparser: its forms are carried by the washes and the light, the 披麻 only textures them)
      // (on the cliff the dabs larger: at a pixel's few, black dabs on a pale wash read as a sensor's noise)
      // (on the cliff the dabs a brush's, told one by one at the frame's size — 范宽's 雨点 down a towering face; at a
      // few pixels they were a grain under a dark wash, and the face a sheet of grey; at twice the range's, under the
      // moon, still a mottle)
      var mk = 0.0;
      // (on the cliff the dabs only in the shade, a layer later than the wash: on the lit planes' pale wash, the first
      // layer's few were a leopard's spots, as big as they are there)
      // (and on the cliff fewer as the plane turns to the light: a darker mass's lit plane over the first layer's
      // threshold took its few dabs all over, a leopard's spots again)
      let dabT = max(T + rain - select(0.0, 0.16, m == M_CLIFF), 0.0) * select(1.0, 1.0 - 0.45 * lit, m == M_CLIFF);
      // (on the near masses fewer: there 披麻 at its screen size was long ruled streaks, rain down a grey cone)
      if ((skip & 8u) == 0u) { mk = jimo(p, Nm, dabT * (1.0 - snow) * (1.0 - ice) * (1.0 - hang.x) * (1.0 - 0.5 * hang.z), footG * select(1.0, 4.5, m == M_CLIFF), kind) * far * select(0.65, 1.0, m == M_CLIFF) * (1.0 - 0.9 * nearL)
        * (1.0 - yuanK * (0.45 + 0.55 * farness)); }
      // (and on the cliff's lit planes a few cuts, in runs with bare rock between, where the plane turns from the light
      // — the form's turning drawn, as a painter's 皴 go along it: the pale wash alone, flat from edge to edge, was a
      // plank; strokes evenly over every plane, a hatching; over all the lit planes, a leopard's spots)
      var pima = 0.0;
      if (m == M_CLIFF && (skip & 8u) == 0u && lit > 0.05) {
        let runP = smoothstep(-0.1, 0.45, gnoise(vec2f(fx / 13.0 + 7.7, p.y / 45.0)) + 0.4 * gnoise(vec2f(fx / 4.0, p.y / 19.0 + 2.2)));
        let turn = smoothstep(0.05, 0.35, lit) * (1.0 - smoothstep(0.6, 0.95, lit));
        // (and near the masses' clefts and creases only, the 皴 along the structure: a plane turned evenly to the light
        // had them over all of it, near, a scatter of blots)
        let nearEdge = 1.0 - smoothstep(3.0, 16.0, columns(p.x, p.y).y);
        pima = marksAt(p, Nb, 0.22 * runP * turn * nearEdge * (1.0 - snow) * (1.0 - hang.x) * (1.0 - byFall), footG * 2.6, 3, 23u) * far;
      }
      // the clefts drawn (bingya.ts rockStrokes: down the creases between the pillars, in runs with gaps, nearly
      // dry — broken black lines): about a pixel and a half wide whatever the distance, on the face
      var cleftLine = 0.0;
      if (m == M_CLIFF && Nb.y < 0.5) {
        let cl = columns(p.x, p.y);
        let hwid = 1.3 * foot + 0.25;
        let run = smoothstep(-0.15, 0.35, gnoise(vec2f(p.x / 40.0, p.y / 18.0 + 7.0)));
        let press = 0.6 + 0.4 * gnoise(vec2f(p.x / 25.0, p.y / 5.0));
        // (the deep clefts between the masses drawn; within a mass a crease only now and then, and fainter)
        let minor = (1.0 - cl.z) * 0.45 * smoothstep(0.25, 0.55, gnoise(vec2f(p.x / 17.0 + 3.3, p.y / 33.0)));
        cleftLine = (1.0 - smoothstep(0.55 * hwid * press, hwid * press, cl.y)) * run * max(cl.z, minor) * (1.0 - snow) * (1.0 - hang.x);
      }
      // 擦 on the cliff's lit planes, along its cuts: lit one flat wash, a plane was a board by night and, graded by
      // the light alone, a plastic by day
      var ca = 0.0;
      if (m == M_CLIFF && (skip & 8u) == 0u && lit > 0.05) {
        let onTop = abs(Nb.y) > 0.6;
        let downTop = select(vec2f(0.0, 1.0), normalize(Nb.xz), dot(Nb.xz, Nb.xz) > 1e-4);
        let dirC = select(normalize(vec2f(select(-1.0, 1.0, Nb.x > 0.0), -1.0)), downTop, onTop);
        ca = caAt(select(p.xy, p.xz, onTop), dirC, footG, 2.3) * smoothstep(0.1, 0.5, lit) * (1.0 - snow) * (1.0 - hang.x) * (1.0 - byFall) * far;
      }
      // 苔点 on the ledges' lips and the crests: where the surface turns over toward the sky, in the dark
      let lip = smoothstep(0.3, 0.6, N.y) * (1.0 - smoothstep(0.75, 0.9, N.y)) * (1.0 - snow) * smoothstep(0.35, 0.7, T);
      // (on the range only along its outlines, where the surface turns from us, as a painter dots a contour: scattered
      // over the slopes they are spots)
      let edgeOn = smoothstep(0.45, 0.12, dot(Nb, -rd));
      let dots = marksAt(p, Nm, 0.5 * lip * select(edgeOn, 1.0, m == M_CLIFF) * (1.0 - yuanK * farness), foot * 1.3, 2, 7u) * far;
      // the ice (bingya.ts): its shade a wash of 花青; the grooves between its columns drawn fine in 淡墨 down their
      // length (冰棱), broken, and a fainter line down the middle of every other column
      var hq = 0.0;
      var iceLines = 0.0;
      if (m == M_ICE) {
        hq = 0.03 + 0.32 * smoothstep(0.1, 0.65, Ti);
        // (the grooves between the pipes, in runs, not where the pipes are gone into a tier's bulge; the great
        // columns' grooves fainter)
        let pp = icePipes(p.x, p.y);
        let ic = iceCols(p.x, p.y);
        let hw = 1.1 * foot + 0.15;
        let run = smoothstep(-0.3, 0.2, gnoise(vec2f(pp.z * 0.013 + 0.3, p.y / 26.0)));
        let groove = (1.0 - smoothstep(0.5 * hw, hw, pp.y)) * run * smoothstep(0.3, 0.8, pp.w);
        let runC = smoothstep(-0.3, 0.2, gnoise(vec2f(ic.z * 1.7 + 0.3, p.y / 30.0)));
        let grooveC = 0.6 * (1.0 - smoothstep(0.5 * hw, hw, ic.y)) * runC;
        iceLines = max(groove, grooveC);
      }
      // the night's cool in the shade (花青), on the rock and the snow's shadowed side; at dawn the snow's shade
      // 花青 too; far off, 花青 for 墨 (bingya.ts: 0.05 over the rock; qianshan.ts: up to 0.12 in the snow's shade)
      hq += u.sky.x * 0.05 * (1.0 - snow) * (1.0 - ice) * (1.0 - lit);
      // (the cliff's snow left as paper, the side turned from the light one flat wash of 花青, its edge wandering:
      // modelled softly by its form, its hollows darkened, it was a white plastic, melting. On the range softly still:
      // flat there, the far giants' snow over their relief was a speckle of blue)
      let sL = dot(Nb, L) * (0.4 + 0.6 * sh);
      var shadeS = select(1.0 - smoothstep(0.05, 0.55, sL), 1.0 - smoothstep(0.1, 0.22, sL + 0.1 * nz), m == M_CLIFF);
      // (the range from the view: its snow's side from the light one flat wash, by the big form)
      shadeS = mix(shadeS, 1.0 - smoothstep(-0.02, 0.12, ndlY * earth), yuanK);
      hq += snow * (0.02 + (0.1 + 0.03 * yuanK) * shadeS) * max(u.sky.x, u.keyLook.x);
      // (and on its lit snow a few ridges and gullies in pale 花青, where the relief a hundred-odd metres across turns
      // from the light against the big form — they go the way the mountain goes. Left flat paper, a lit face of snow
      // was a white triangle cut out of the sky)
      if (yuanK > 0.0 && snow > 0.0) {
        let Ng = landN(p.xz, max(90.0, 3.0 * foot), foot);
        let turn = dot(Ny, L) - dot(Ng, L);
        let gully = smoothstep(0.1, 0.26, turn) * (1.0 - shadeS);
        hq += yuanK * snow * gully * (0.07 + 0.03 * farness) * max(u.sky.x, u.keyLook.x);
      }
      // (far off 花青 for 墨: on the range from the view by its tone, the farther the more)
      hq += mix(0.12 * (1.0 - far), (0.03 + 0.17 * farness) * (0.3 + T), yuanK) * (1.0 - snow) * (1.0 - ice);
      // (the hung ice: 花青 in its shade, a breath of it in the glaze)
      hq += hang.x * (0.03 + 0.15 * (1.0 - litC)) + 0.05 * hang.z;
      // the first light: 赭石 on what it reaches (日照金山), 胭脂 in it, warmest on the snow
      // (on the rock a breath, the snow taking it: on the cliff, near, it went brown, then cream; on the range's lit
      // flanks, gold)
      // (on the cliff's snow a breath: its rim along the top lit warm read as a 3D engine's rim light)
      // (on the range from the view a breath on its snow, warmest at the summits: lit by its big form, a whole flank
      // of snow went one flat 赭石, a card)
      let warmY = 0.22 * smoothstep(u.sky.z + 300.0, u.sky.z + 1400.0, p.y);
      let warm = u.keyLook.w * lit * (0.12 + mix(select(0.68, 0.25, m == M_CLIFF), warmY, yuanK) * snow) * (1.0 - 0.6 * awayC);
      // the ink on the brush's scale (bingya.ts: the night rock's wash 次 × up to 1, its dabs 次 then 浓): the wash
      // mostly soot, a fifth dispersed; the dabs and the moss coarse
      // (at dawn the shade is cool: half its 墨 given to 花青)
      let cool = u.keyLook.x * (1.0 - u.sky.x) * (1.0 - lit) * (1.0 - snow);
      // (the near masses a deeper wash, deepest high and going pale down into the cloud: 泼墨, the near hill a wet
      // mass carried by its tone, not by marks)
      let wk = u.marks.w * wash * (1.0 - snow) * mix(1.0, 0.15, ice) * mix(1.0, 0.2, hang.x) * (1.0 - 0.5 * cool)
        * (1.0 + nearL * (0.15 + 0.4 * smoothstep(150.0, 900.0, p.y))) * (1.0 - 0.6 * yuanK * farness);
      // (on the cliff by day half that: its shade 花青 all over, it was a cold grey, metal)
      hq += select(0.14, 0.07, m == M_CLIFF) * cool * wash;
      // (the mist takes the brush's marks before the washes: in it the rock a soft wash, not a leopard's spots)
      let mist = air.T * air.T;
      // (the cliff's rock: its washes laid deeper and the dabs over them less black — 积墨, its texture in the dark,
      // not black dabs on grey)
      // (its wash lighter and the dabs carrying the dark, the wash breathing between them: 透气)
      let wW = select(0.12, 0.2, m == M_CLIFF);
      let wM = select(0.24, 0.25, m == M_CLIFF);
      // (冰: a cold light running down the fall — its band 蛤粉 over the ice, the 花青 of its shade and the lines of
      // its runs taken away under it: at a breath of 蛤粉 and 花青 lifted by two thirds it was ten levels, not seen)
      let gl = ice * u.glint.z * exp(-pow((p.y - u.glint.x) / u.glint.y, 2.0)) * (0.55 + 0.45 * litI);
      // (and till then the fall in the cliff's shade (glint.w: how deep), the light coming down it with the band — lit
      // above it: 冰 is the ice catching the moon)
      let dimI = ice * u.glint.w * (1.0 - smoothstep(u.glint.x - u.glint.y, u.glint.x + u.glint.y, p.y));
      // (under it the ice's shade and its lines kept in part: taken away, the band went flat white down the fall)
      hq = hq * (1.0 - 0.5 * gl) + 0.1 * dimI;
      let iceLn = iceLines * (1.0 - 0.35 * gl);
      // (by day a breath of 赭石 in the cliff's lit rock, 浅绛: 墨 and 花青 alone, it was cold metal by the warm paper)
      let zhe = select(0.0, 0.03 * lit * u.keyLook.x * (1.0 - snow) * (1.0 - hang.x) * (1.0 - 0.6 * awayC), m == M_CLIFF);
      A = vec4f(wW * wk + u.marks.y * (wM * mk * (1.0 - 0.4 * cool) * mist + 0.5 * dots * mist + 0.7 * cleftLine * far + 0.55 * wM * pima * mist
        + 0.12 * ca * mist) + 0.07 * iceLn + 0.035 * dimI, 0.03 * wk, hq + 0.08 * iceLn, 0.11 * warm + zhe);
      // 蛤粉: on the ice where the light comes to it, and on the cliff's snow (the rim, the ledges) — whiter than the
      // paper, as the 百丈冰 must be against the night
      let fen = ice * (0.2 + 0.5 * litI * (1.0 - 0.6 * sideI)) * (1.0 - 0.7 * iceLn) * (1.0 - 0.8 * dimI) + select(0.0, 0.3 * snow * (0.6 + 0.4 * lit), m == M_CLIFF)
        + hang.x * (0.12 + 0.45 * litC) + 0.05 * hang.z * lit + 1.1 * gl;
      // (the line round the snow lighter: its edge is the paper's against the sky's wash, drawn lightly — round the
      // cliff's rim hardly at all)
      // (the far range's outline lifted more often: a far mountain's edge a pale line, broken)
      B = vec4f(0.065 * warm, fen * far, 1.0, (0.5 + 0.5 * gnoise(p.xz / 5.0 + vec2f(p.y / 5.0, 3.3))) * (1.0 - select(0.55, 0.85, m == M_CLIFF) * snow)
        * (1.0 - 0.45 * yuanK * farness));
      lineK = 1.0 - 0.5 * yuanK * farness;
      // her red (山花烂漫), coming as the wave from her (red.xy) reaches each place (red.z: how far it has gone, m; its
      // front softer the farther it has gone): the range's own blue-grey kept, the bloom dotted as a painter dots 山花
      // — 胭脂, in clusters (丛) down the gentler ground and the hollows (a third of a mountain or so, the ribs and the
      // steep rock between left bare), each dot told at the frame's size however far off (the marks are the screen's),
      // bursting open one by one as the wave passes, a breath of 蛤粉 at its front and of 胭脂 under the clusters where
      // the light is on them. The giants' heads above the snow left white and gold; her own cliff stays snow and ice
      // and rock, but about her. (Tried: a glaze of red over all the lit ground — a heat map; flowers in clumps
      // everywhere — from far off a spatter; the ink deepened under a heavy red, 李可染's — burnt, not in bloom;
      // 蛤粉 heads under 胭脂, the dots only near — from END, 10 km off, only their pink was left: pink rock)
      if (u.red.w > 0.0 && m != M_ICE) {
        let dR = length(p.xz - u.red.xy) + 220.0 * nz;
        let reached = smoothstep(u.red.z, u.red.z - 400.0 - 0.06 * u.red.z, dR);
        let below = select(1.0 - smoothstep(u.sky.z - 250.0, u.sky.z + 350.0, p.y + 120.0 * nz), 1.0, m == M_CLIFF);
        let mine = select(1.0, 1.0 - smoothstep(20.0, 55.0, length(p - vec3f(41.2, 346.3, 8.0))), m == M_CLIFF);
        let open = reached * (1.0 - snow) * below * mine;
        if (open > 0.0 && m == M_LAND) {
          // the land in bloom (烂漫), 没骨: 胭脂 and 蛤粉 laid wet together — pink, not red — in drifts up the slopes from
          // the cloud's edge, climbing as the bloom goes on (range.z), their upper edges ragged, the rock through them
          // here and there, deeper and paler by turns; on the far row only a pale pink haze. The dots only where the
          // drifts are thickest, small and pale, a few out round them. (By the ground's lie the drifts lay down the
          // gullies in stripes, a melon's; the dots evenly over every slope, a rash; 胭脂 alone on the dark rock, blood.
          // The noises in three dimensions: of a plane they lie along a slope in stripes)
          let farB = smoothstep(16000.0, 32000.0, t);
          // (the drifts broad: at 33–35 s the slopes should read as 烂漫 — the hills filled, not pink here and there)
          let bs = mix(340.0, 1000.0, smoothstep(5000.0, 30000.0, t));
          let pv = gn3(p / bs + vec3f(3.3, 1.1, 7.7)) + 0.5 * gn3(p / (0.43 * bs) + vec3f(8.2, 5.5, 0.3))
            + 0.25 * gn3(p / (0.17 * bs) + vec3f(1.7, 9.1, 4.4));
          let since = clamp((u.red.z - dR) / (250.0 + 0.1 * u.red.z), 0.0, 1.0);
          let front = reached * (1.0 - since);
          let soil = smoothstep(0.15, 0.6, Ny.y);
          // (up from the cloud as far as it has climbed, the edge wandering by the drifts — up a hill's shoulders more)
          let hUp = p.y - seaLevel(p.xz);
          let reachUp = (80.0 + 640.0 * u.range.z) * (0.85 + 0.3 * pv + 0.25 * soil);
          let low = smoothstep(reachUp, reachUp - 90.0 - 0.4 * reachUp, hUp + 40.0 * pv);
          // (浓淡: deeper in the drifts' hearts, the rock through them where the drift is thinnest)
          let thick = mix(0.25, 1.0, smoothstep(-0.85, -0.25, pv)) * (0.55 + 0.45 * smoothstep(-0.3, 0.5, pv));
          let amt = open * low * thick * smoothstep(0.0, 0.4, since + front) * mix(1.0, 0.5, farB);
          let blown = smoothstep(0.0, 0.6, since + 0.25 * front);
          // (the dots: crowded in the drifts' hearts, a few out round them; none on the far row)
          let dd = open * low * (0.03 + 0.35 * smoothstep(0.3, 0.8, pv)) * blown * (1.0 - farB) * (1.0 - 0.4 * nearL);
          let fl = marksAt(p, Nm, min(dd, 1.0), foot * mix(2.2, 1.6, nearL), 2, 13u);
          let veil = open * front * (0.35 + 0.65 * lit) * (1.0 - farB);
          B = vec4f(B.x + u.red.w * (0.3 * amt + 0.3 * fl), B.y + u.red.w * (0.34 * amt + 0.16 * fl + 0.25 * veil), B.z, B.w);
          // (the ink under it lifted — the blossom lighter than the rock; a breath of 赭石: 胭脂 over 花青 goes purple)
          let cov = u.red.w * min(0.8 * amt + 0.8 * fl, 1.0);
          A = vec4f(A.x * (1.0 - 0.85 * cov), A.y * (1.0 - 0.7 * cov), A.z * (1.0 - 0.8 * cov), A.w + 0.02 * cov);
        } else if (open > 0.0) {
          let soil = smoothstep(0.15, 0.6, Nb.y);
          // (the drifts in the gentler ground and the hollows only, the rock between them bare: over every slope the
          // bloom read as a pink noise laid on the range)
          // (on the near masses by patches alone: by the ground's lie it lay in the gullies, a melon's stripes down them)
          let drift = smoothstep(0.15, 0.55, mix(gnoise(vec2f(dot(p.xz, ctr) / (1.4 * rr), p.y / (5.0 * rr) + 4.4)) + 0.6 * (soil - 0.5) + 0.3 * cleft, patchN, nearL));
          // (behind the wave's front the dots come out one by one, each at its own threshold: a burst as it passes,
          // not a tide of colour)
          let since = clamp((u.red.z - dR) / (250.0 + 0.1 * u.red.z), 0.0, 1.0);
          let front = reached * (1.0 - since);
          // the groves (丛): clouds of bloom, soft-edged, a hundred-odd metres across (a few pixels at the least), the
          // rock dark between them — 胭脂 over 蛤粉, lighter than the rock as blossom is against it — the dots crowded at
          // their hearts and a few scattered out round them. (Dots alone, over a glaze of 胭脂 on the dark rock: a
          // rash, a rust)
          let gs = max(170.0, 5.0 * foot);
          let gv = gn3(p / gs + vec3f(3.3, 1.1, 7.7)) + 0.45 * gn3(p / (0.4 * gs) + vec3f(8.2, 5.5, 0.3));
          let cl = gv + 0.7 * (drift - 0.5) + 0.3 * front;
          // (far off fewer and smaller: near they are clouds, far off flecks along the slopes — over a far peak's
          // whole flank, a stain)
          let farG = smoothstep(7000.0, 15000.0, t);
          let grove = smoothstep(0.05 + 0.3 * farG, 0.4 + 0.25 * farG, cl);
          let head = smoothstep(0.3, 0.65, cl) * mix(drift, 1.0, 0.5 * front);
          // (and each grove opening as the wave passes: its heart first)
          let blown = smoothstep(0.0, 0.6, since + 0.25 * front);
          // the bloom washed in (没骨): 胭脂 laid wet up the slopes from the cloud's edge, out of the valleys, climbing as
          // the bloom goes on (range.z), its upper edge soft and wandering, deepest low and in the hollows — the
          // groves and the dots over it fewer. (Dots alone over the range read as a pink texture laid on it)
          let hUp = p.y - seaLevel(p.xz);
          let reachUp = (60.0 + 560.0 * u.range.z) * (0.7 + 0.6 * drift) + 110.0 * nz;
          let wash = open * smoothstep(reachUp, reachUp - 80.0 - 0.45 * reachUp, hUp) * (0.4 + 0.6 * drift) * smoothstep(0.0, 0.4, since + front) * (1.0 - 0.6 * farG);
          // (on the near masses smaller and fewer: there a dot the far peaks' size was a polka dot)
          let fl = marksAt(p, Nm, min(1.0, open * (0.1 + 0.75 * head) * blown * (1.0 - 0.5 * nearL)), foot * mix(2.9, 1.8, nearL), 2, 13u);
          // (on the near masses less of the clouds' pink: there they were smudges, not bloom seen from far off)
          let cloud = 0.6 * open * grove * blown * (0.55 + 0.45 * lit) * mix(0.45, 1.0, smoothstep(5000.0, 10000.0, t)) * (1.0 - 0.8 * nearL);
          let veil = open * front * (0.35 + 0.65 * lit);
          // (the clouds pink — 胭脂 with 蛤粉, as blossom massed is from far off — the dots on them 胭脂: crimson clouds
          // were blood)
          // (the near masses washed over in 胭脂 and 蛤粉 as the bloom climbs them, their 墨 lifted under it: a dark cone
          // with red dots on it was a pox, not hills in flower)
          B = vec4f(B.x + u.red.w * (0.3 * cloud + 0.85 * fl + 0.06 * veil + (0.38 + 0.22 * nearL) * wash), B.y + u.red.w * (0.4 * cloud + 0.2 * fl + 0.3 * veil + (0.06 + 0.24 * nearL) * wash), B.z, B.w);
          // (the ink under them lifted, the red over it; a breath of 赭石 under it — 胭脂 over 花青 would go to
          // purple)
          let cov = u.red.w * min(fl + 0.75 * cloud + (0.45 + 0.35 * nearL) * wash, 1.0);
          A = vec4f(A.x * (1.0 - 0.9 * cov), A.y * (1.0 - 0.7 * cov), A.z * (1.0 - 0.85 * cov), A.w + 0.03 * cov);
        }
      }
      // (where the range comes up out of the sea of cloud its foot dissolves into it)
      if (u.sea.w > 0.0) {
        // (山腰云: the farther, the higher up its flanks the cloud takes it — each row's foot lost in white)
        // (but not her cliff: from far off it stands up out of the cloud whole, the fall down its face)
        // (the far row's feet lost higher still in the range from the view: the cloud lying open between it and the
        // middle rows, not their peaks stacked on one another)
        let k = smoothstep(0.0, select(70.0 + 0.03 * t + 450.0 * farness * yuanK, 60.0, m == M_CLIFF), p.y - seaTop(p.xz));
        A *= k;
        B = vec4f(B.x * k, B.y * k, B.z, B.w);
        // (and the range's outline with it, going into the cloud at its foot)
        if (m == M_LAND) { lineK *= mix(1.0, smoothstep(0.0, 160.0 + 0.04 * t, p.y - seaTop(p.xz)), yuanK); }
      }
    }
    // the air between: the mist takes the ink away (paper), the cloud adds its own
    A = vec4f(A.x * air.T, A.y * air.T + air.ink * u.marks.z, A.z * air.T + air.hq, A.w * air.T);
    B = vec4f(B.x * air.T, B.y * air.T, B.z, B.w);
    // (shan_line.wgsl takes the outline's ink by this: the far range's paler)
    fogT = air.T * lineK;
    // (far off, into the night: the land fades out, the sky's cards showing where it was)
    let gone = smoothstep(u.ice.z, u.ice.z + u.ice.w, select(t, length(p - u.gone.xyz), u.gone.w > 0.0));
    if (gone > 0.0) {
      // (the sky in its place — the world's own, where it paints one — and the air before it staying, as it stands
      // before the sky: the mist hiding the sky's cards as much as it does there. Gone with the land, the mist over the
      // sky beside a gone peak, and none over the peak, drew the peak in the mist)
      var sk = vec4f(0.0);
      var skHides = 1.0 - air.T;
      // (over the cloud sea the horizon left to the paper as the sky beside it is: the far sea gone into the sky's card
      // under it drew a band of the card's grey along the horizon, a ruler)
      if (u.range.x > 0.0) { skHides = max(skHides, u.range.x * (1.0 - smoothstep(-0.012, u.range.y, rd.y))); }
      if (u.sky.y > 0.0) {
        sk = skyInk(rd);
        skHides = 1.0;
      }
      A = mix(A, vec4f(sk.x * air.T, sk.y * air.T + air.ink * u.marks.z, sk.z * air.T + air.hq, 0.0), gone);
      B = vec4f(mix(B.x, sk.w * air.T, gone), B.y * (1.0 - gone), mix(B.z, skHides, gone), B.w);
      // (its outline with it: shan_line.wgsl takes the line's ink by this)
      fogT *= 1.0 - gone;
      if (gone >= 1.0) { depth = 60000.0; }
    }
  }
  textureStore(outA, gid.xy, A);
  textureStore(outB, gid.xy, B);
  textureStore(outD, gid.xy, vec4f(depth, fogT, 0.0, 0.0));
}
