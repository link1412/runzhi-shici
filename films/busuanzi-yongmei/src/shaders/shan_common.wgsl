// 山 — the film's world in three dimensions (films/busuanzi-yongmei/src/shan.ts): the noise its shapes are made of, the land's
// height (the range: a forest of steep peaks, taller with distance; the valley before the cliff, under the cloud
// sea; the gorge's walls either side of it; the massif the cliff is the front of) and the cliff itself (百丈冰: a
// face of pillars and ledges, the notch where the fall comes over, the fall frozen in its recess).
//
// The stage's world (films/busuanzi-yongmei/src/stage.ts): metres, x right, y up, z toward the camera; the cliff's face about the
// plane z = 0, the fall's axis at x = 0, its foot at y = 0; its top edge the 百丈冰 painting's skyline (bingya.ts
// TOP_PTS, at K = 2.45 m a mm), so the plum's sheet still sits on it.
#include "common/noise.wgsl"

const PI = 3.14159265;

// ------------------------------------------------------------------------------------------------ noise

// a lattice value in [-1, 1]
fn hs2(p: vec2f) -> f32 { return 2.0 * u01(pcg2(bitcast<vec2u>(vec2i(p)))) - 1.0; }

// value noise with its derivatives (quintic): (value in [-1, 1], d/dx, d/dy)
fn vnd(x: vec2f) -> vec3f {
  let p = floor(x);
  let w = x - p;
  let u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  let du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  let a = hs2(p);
  let b = hs2(p + vec2f(1.0, 0.0));
  let c = hs2(p + vec2f(0.0, 1.0));
  let d = hs2(p + vec2f(1.0, 1.0));
  let k1 = b - a;
  let k2 = c - a;
  let k4 = a - b - c + d;
  return vec3f(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2f(k1, k2) + k4 * u.yx));
}

const M2 = mat2x2f(0.8, -0.6, 0.6, 0.8);

// eroded relief (the derivative-damped sum): each octave's bumps damped where the ones under it slope, so the
// fine relief gathers on the ridges and leaves the gullies smooth — spurs and gullies down every flank. [-1, 1]
fn eroded(p: vec2f, oct: i32) -> f32 {
  var a = 0.0;
  var b = 1.0;
  var d = vec2f(0.0);
  var q = p;
  for (var i = 0; i < oct; i++) {
    let n = vnd(q);
    d += n.yz;
    a += b * n.x / (1.0 + dot(d, d));
    b *= 0.5;
    q = M2 * q * 2.0;
  }
  return a;
}

// gradient noise in 3-D, about [-1, 1]
fn g3(i: vec3f) -> vec3f {
  let h = pcg3(bitcast<vec3u>(vec3i(i)));
  let a = u01(h) * 6.2831853;
  let z = 2.0 * u01(pcg(h)) - 1.0;
  let r = sqrt(max(1.0 - z * z, 0.0));
  return vec3f(r * cos(a), r * sin(a), z);
}
fn gn3(x: vec3f) -> f32 {
  let i = floor(x);
  let f = x - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let n000 = dot(g3(i), f);
  let n100 = dot(g3(i + vec3f(1.0, 0.0, 0.0)), f - vec3f(1.0, 0.0, 0.0));
  let n010 = dot(g3(i + vec3f(0.0, 1.0, 0.0)), f - vec3f(0.0, 1.0, 0.0));
  let n110 = dot(g3(i + vec3f(1.0, 1.0, 0.0)), f - vec3f(1.0, 1.0, 0.0));
  let n001 = dot(g3(i + vec3f(0.0, 0.0, 1.0)), f - vec3f(0.0, 0.0, 1.0));
  let n101 = dot(g3(i + vec3f(1.0, 0.0, 1.0)), f - vec3f(1.0, 0.0, 1.0));
  let n011 = dot(g3(i + vec3f(0.0, 1.0, 1.0)), f - vec3f(0.0, 1.0, 1.0));
  let n111 = dot(g3(i + vec3f(1.0, 1.0, 1.0)), f - vec3f(1.0, 1.0, 1.0));
  return 1.8 * mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y), mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
fn fbm3(p: vec3f, oct: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < oct; i++) {
    s += a * gn3(q);
    q = q * 2.03 + vec3f(17.3, -9.1, 5.7);
    a *= 0.5;
  }
  return s;
}

fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(b, a, h) + k * h * (1.0 - h);
}
fn smin(a: f32, b: f32, k: f32) -> f32 { return -smax(-a, -b, k); }

// ------------------------------------------------------------------------------------------------ the cliff

// its top edge (bingya.ts TOP_PTS: the left wall rising to its shoulder, the notch where the fall comes over, the
// right shoulder, then stepping down to the right, where the moon is), in m
const TOP = array<vec2f, 29>(
  vec2f(-396.9, 255.0), vec2f(-367.5, 268.0), vec2f(-333.2, 263.0), vec2f(-298.9, 283.0), vec2f(-264.6, 296.0),
  vec2f(-235.2, 291.0), vec2f(-200.9, 311.0), vec2f(-166.6, 330.0), vec2f(-140.0, 349.0), vec2f(-118.0, 356.5),
  vec2f(-95.0, 352.0), vec2f(-70.0, 345.5), vec2f(-45.0, 344.5), vec2f(-24.0, 339.0), vec2f(-11.0, 334.5),
  vec2f(0.0, 332.0), vec2f(14.7, 334.4), vec2f(29.4, 345.5), vec2f(53.9, 360.2), vec2f(83.3, 371.2), vec2f(112.7, 360.2),
  vec2f(142.1, 347.9), vec2f(171.5, 323.4), vec2f(200.9, 291.6), vec2f(230.3, 262.2), vec2f(259.7, 237.7),
  vec2f(294.0, 218.1), vec2f(333.2, 203.4), vec2f(396.9, 186.2),
);
/** the cliff's half-width (m): beyond it the gorge's walls (the land) take over */
const CLIFF_W = 640.0;
/** the lip of the notch (m) */
const LIP = 332.0;

fn skyline(x: f32) -> f32 {
  let xc = clamp(x, TOP[0].x, TOP[28].x);
  var i = 1;
  for (; i < 28; i++) {
    if (TOP[i].x >= xc) { break; }
  }
  let a = TOP[i - 1];
  let b = TOP[i];
  let f = clamp((xc - a.x) / (b.x - a.x), 0.0, 1.0);
  let s = f * f * (3.0 - 2.0 * f);
  // (beyond the painting's ends the wall goes on, falling away ever faster into the cloud: from far off the tower's
  // shoulders, not a block cut square)
  let past = max(abs(x) - 397.0, 0.0);
  return mix(a.y, b.y, mix(f, s, 0.6)) - 0.35 * past - 0.0022 * past * past + skyNoise(x);
}
// (the edge's own roughness: the top behind it has its own)
fn skyNoise(x: f32) -> f32 { return 4.0 * gnoise(vec2f(x / 23.0, 1.7)) + 1.5 * gnoise(vec2f(x / 6.0, 4.1)); }

// the fall's axis and its half-width at height y: 19 m either side at the lip, widening down the face as a curtain
// does, then flaring into the skirt at its foot (bingya.ts: 95 m either side there)
fn fallX(y: f32) -> f32 { return 3.0 * gnoise(vec2f(y / 70.0, 9.3)) + 1.2 * gnoise(vec2f(y / 17.0, 2.1)); }
// (its foot spread only a little, into the cone of what has fallen: flared wide, from the whole cliff it read as a
// gown's skirt. A column of ice, not a curtain: half as wide as it was, about as wide at its foot as half-way down —
// widening from 38 m at the lip to some 140 m at the foot it was a bodice and a skirt, a wedding dress)
fn fallHalf(y: f32) -> f32 {
  return 15.0 + 17.0 * smoothstep(LIP, 170.0, y) + 6.0 * pow(smoothstep(70.0, 0.0, y), 1.6) + 3.0 * gnoise(vec2f(y / 25.0, 6.6));
}
// its columns (冰棱): rounded, about 19 m across (some half that, some twice), wandering down its length, drawing
// together toward the lip. (How far the column stands out at x, 0 at the groove … 1 on its crest; how far to the
// nearest groove, m; the column's index; where across it x is, 0 … 1)
const ICE_COL = 19.0;
fn iceCols(x: f32, y: f32) -> vec4f {
  let r = (x - fallX(y)) * (19.0 / fallHalf(y)) * 2.2;
  let s = r / ICE_COL + 0.45 * gnoise(vec2f(y / 85.0, 4.4)) + 0.12 * gnoise(vec2f(y / 21.0, 1.9))
    + 0.55 * gnoise(vec2f(r / 41.0, y / 190.0 + 2.2));
  let i = floor(s);
  let f = s - i;
  let c = 2.0 * f - 1.0;
  // (the groove's distance in m on the face: the columns are narrower where the fall is)
  return vec4f(sqrt(max(1.0 - c * c, 0.0)), min(f, 1.0 - f) * ICE_COL * fallHalf(y) / (19.0 * 2.2), i, f);
}
// its tiers: at three heights down the face, over the steps of the rock beneath, it has built out and hangs over the
// next — its lip wavering and on a slant of its own; under it a hollow, the rock dark behind a fringe of long icicles,
// where the pillars do not go on down. (Spaced unevenly: every 56 m, evenly, it read as a stack of rings — a cake.)
// iceTiers: which tier (x, y) is in (0 the lowest … 3 the top, from the lip of the fall); how far up it (0 … 1); how
// far below the lip above (m: the fall's own lip for the top tier)
const TIER_Y = array<f32, 3>(276.0, 203.0, 112.0);
const TIER_TILT = array<f32, 3>(0.10, -0.08, 0.05);
fn tierLip(k: i32, r: f32) -> f32 {
  let fk = f32(k);
  // (and stepping up or down from column to column: a lip level across the fall read as a cake's layer)
  return TIER_Y[k] + TIER_TILT[k] * r + 9.0 * gnoise(vec2f(r / 55.0, fk * 3.7 + 1.1)) + 7.0 * gnoise(vec2f(r / 15.0, fk * 1.3 + 8.2))
    + 3.0 * gnoise(vec2f(r / 13.0, fk * 2.1 + 5.0)) + 1.2 * max(gnoise(vec2f(r / 1.3, 7.7 + fk)), 0.0);
}
fn iceTiers(x: f32, y: f32) -> vec3f {
  let r = x - fallX(y);
  var hi = LIP;
  var n = 3.0;
  for (var k = 0; k < 3; k++) {
    let b = tierLip(k, r);
    if (y > b) { return vec3f(n, (y - b) / max(hi - b, 1.0), hi - y); }
    hi = b;
    n -= 1.0;
  }
  return vec3f(0.0, y / max(hi, 1.0), hi - y);
}
// where a tier's hollow is, across the fall under its lip (0 … 1: the pillars go on down between the hollows)
fn tierHollow(r: f32, n: f32) -> f32 {
  return smoothstep(-0.25, 0.15, gnoise(vec2f(r / 26.0 + 2.3 * n, 4.9 + n)));
}
// its pipes (冰柱): each tier hangs from its lip in its own row of pipes side by side (each step of the rock gathers
// its own: they do not run on across a lip), a cell of 10–15 m holding one, two or three — 3–15 m across, rounded,
// standing out about a third of their width — each its own length, a few the whole tier and most shorter, tapering
// to a tip: a curtain of great icicles over the knobbled mass below them. (Pipes of the tier's height, side by side,
// read as stripes.) (How far it stands out, m; how far to its edge, m; its key; whether it is here, 0 … 1)
fn icePipes(x: f32, y: f32) -> vec4f {
  let r = x - fallX(y);
  let ti = iceTiers(x, y);
  let n = ti.x;
  let cw = mix(10.0, 15.0, u01(pcg2(vec2u(bitcast<u32>(i32(n)), 41u))));
  let s = r / cw + 0.3 * gnoise(vec2f(y / 60.0, n * 1.7 + 0.4)) + 0.08 * gnoise(vec2f(r / 23.0, y / 37.0 + n));
  let i = floor(s);
  let key = pcg2(vec2u(bitcast<u32>(i32(i)), bitcast<u32>(i32(n)) * 7u + 11u));
  let q = u01(key);
  let k = select(select(3.0, 2.0, q < 0.75), 1.0, q < 0.35);
  let g = (s - i) * k;
  let j = floor(g);
  let c = g - j;
  let key2 = pcg(key + u32(j) * 17u + 3u);
  let w = cw / k;
  let R = w * 0.36 * mix(0.55, 1.15, u01(key2));
  let span = ti.z / max(1.0 - ti.y, 1e-3);
  let len = span * mix(0.3, 1.0, pow(u01(pcg(key2 + 5u)), 0.7));
  let v = ti.z / len;
  if (v >= 1.0) { return vec4f(0.0, 1e3, f32(key2 & 0xffffu), 0.0); }
  let taper = 1.0 - pow(v, 1.5);
  let e = (2.0 * c - 1.0) / max(taper, 0.05);
  let top = smoothstep(3.0, 10.0, ti.z);
  // (its grooves going out before its tip: drawn to it, each pair met in a point, and the rows of tips were zigzags
  // down the fall)
  return vec4f(R * max(1.0 - e * e, 0.0) * taper * top, abs(abs(c - 0.5) - 0.5 * taper) * w, f32(key2 & 0xffffu), top * smoothstep(0.15, 0.55, taper));
}

// the face's masses (bingya.ts's towers; 李唐's and 范宽's walls): it stands in seven great buttresses across it, the
// two either side of the fall the greatest, its flanks stepping down and back from them — each bulging out in its
// middle heights over a crest a little off its middle, so the moon lights the one side of it and leaves the other
// (阴阳), and drawn back under the top, where the top's line is the painting's; between each and the next a fissure,
// deep, wandering as it rises; and down each, once, a crease, shallow (the buttress two at close range). (In columns
// 22–60 m wide, each its own plane, the face was a palisade, a fence of planks; each column cut in two planes, an
// organ's pipes)
const MASS_X = array<f32, 8>(-700.0, -436.0, -244.0, 0.0, 190.0, 362.0, 520.0, 700.0);
fn colHash(k: f32, s: f32) -> f32 { return u01(pcg2(bitcast<vec2u>(vec2i(i32(k), i32(s))) ^ vec2u(0x51ed27u, 0x2545f491u))); }
// where across the masses x is, wandering as it rises (the fissures not ruled down the face)
fn massX(x: f32, y: f32) -> f32 {
  return x + 16.0 * gnoise(vec2f(y / 150.0, x / 95.0 + 3.7)) + 3.5 * gnoise(vec2f(y / 33.0, x / 41.0 + 8.1));
}
// which mass x is in, where across it (0 … 1), its width (m)
fn massAt(x: f32, y: f32) -> vec3f {
  let wx = massX(x, y);
  var k = 0;
  for (var i = 1; i < 7; i++) {
    if (wx >= MASS_X[i]) { k = i; }
  }
  let x0 = MASS_X[k];
  let x1 = MASS_X[k + 1];
  return vec3f(f32(k), (wx - x0) / (x1 - x0), x1 - x0);
}
// the strata the face is laid in: their beds across it on a slight dip to the right, wandering, each mass's a little
// higher or lower than its neighbours' (a fault at each fissure); between them each stratum stands out or is set back
// a few metres — a ledge or an overhang — and leans back a little as it rises. Not every bed shows in every mass: here
// it is a ledge, there the wall goes on over it. (Joints of their own in every column, the face was stacked blocks, a
// brick wall)
const STRATA_Y = array<f32, 5>(38.0, 97.0, 151.0, 221.0, 283.0);
fn bedY(n: i32, k: f32, x: f32) -> f32 {
  return STRATA_Y[n] - 0.07 * x + mix(-14.0, 14.0, colHash(k, 31.0 + f32(n))) + 8.0 * gnoise(vec2f(x / 62.0, f32(n) * 2.3 + k))
    + 2.5 * gnoise(vec2f(x / 19.0, f32(n) * 3.1 + 0.4)) + 1.2 * gnoise(vec2f(x / 11.0, f32(n) * 1.7 + 5.0));
}
// the stratum (x, y) is in, in mass k: (its index 0 … 5; how far under the bed over it, m; how far over the bed under
// it, m)
fn stratum(k: f32, x: f32, y: f32) -> vec3f {
  var n = 0;
  var lo = -1e3;
  var hi = 1e3;
  for (var i = 0; i < 5; i++) {
    let b = bedY(i, k, x);
    if (y >= b) { n = i + 1; lo = b; } else { hi = min(hi, b); }
  }
  return vec3f(f32(n), hi - y, y - lo);
}
// a stratum's step in mass k (m: > 0 standing out), and whether its bed shows at x (0 … 1): in some masses, and there
// in runs a few tens of metres long, the wall going on over it between (a ledge ruled across a whole tower, a comb of
// icicles under it, was a shelf)
fn stepOf(k: f32, n: f32) -> f32 { return mix(-5.0, 3.0, colHash(k, n)); }
fn bedAt(k: f32, n: f32, x: f32) -> f32 {
  return smoothstep(0.55, 0.75, colHash(k + 50.0, n)) * smoothstep(-0.05, 0.35, gnoise(vec2f(x / 70.0 + 3.1 * n, 1.3 * k + 2.2)));
}
// how far the face stands out at (x, y) for its masses and strata (m); how far to the nearest fissure (m); whether
// that is a fissure between masses (1) or the crease down one (0)
fn columns(x: f32, y: f32) -> vec3f {
  let ma = massAt(x, y);
  let k = ma.x;
  let u = ma.y;
  let W = ma.z;
  // its own plane: the central towers out, the flanks back, each a little its own
  let a = select(mix(-14.0, -4.0, colHash(k, -7.0)), 4.0, k == 2.0 || k == 3.0);
  // its bulge over its crest, in its middle heights (drawn back under the top, and into the valley's floor)
  let r = mix(0.38, 0.6, colHash(k, -9.0));
  let v = select((1.0 - u) / (1.0 - r), u / r, u < r);
  let B = select(mix(10.0, 20.0, colHash(k, -8.0)), 30.0, k == 2.0 || k == 3.0);
  let bulge = B * (1.0 - pow(1.0 - clamp(v, 0.0, 1.0), 1.7)) * smoothstep(-30.0, 90.0, y) * (1.0 - smoothstep(215.0, 300.0, y));
  // its strata: each stratum's step, eased across its bed over a few metres where the bed shows
  let st = stratum(k, x, y);
  let n = st.x;
  let w = mix(2.0, 5.0, colHash(k + 60.0, n));
  let sh = bedAt(k, n, x);
  let sh1 = select(0.0, bedAt(k, n + 1.0, x), n < 5.0);
  let s0 = stepOf(k, n) * sh - 1.1 * n;
  let s1 = mix(stepOf(k, n), stepOf(k, n + 1.0), sh) * sh1 - 1.1 * (n + 1.0);
  var o = a + bulge + mix(s0, s1, smoothstep(w, 0.0, st.y));
  // (a stratum's top bevelled back to the bed over it where that shows — the ledge's lip, where the snow lies — and its
  // foot drawn in under the bed under it, the dark under the overhang)
  o -= 0.25 * max(mix(3.0, 9.0, colHash(k + 70.0, n)) - st.y, 0.0) * sh1;
  o -= 0.25 * max(mix(3.0, 7.0, colHash(k + 80.0, n)) - st.z, 0.0) * sh;
  // the fissure at its edges; the crease down it
  let edge = min(u, 1.0 - u) * W;
  let rc = mix(0.3, 0.7, colHash(k, -12.0));
  let crease = abs(u - rc) * W;
  let cut = 3.0 * (1.0 - smoothstep(0.0, 10.0, edge)) + 7.0 * (1.0 - smoothstep(0.0, 2.6, edge));
  let cutC = 0.8 * (1.0 - smoothstep(0.0, 4.0, crease)) + 1.4 * (1.0 - smoothstep(0.0, 1.0, crease));
  return vec3f(o - cut - cutC, min(edge, crease), select(0.0, 1.0, edge < crease));
}
// the bed over (x, y) where it shows (colJoint, as the face's joints were): how far below it (m: 1e3 where none shows),
// its step (m: > 0 the stratum above stands out, an overhang; < 0 it is set back, a ledge), a key for it
fn colJoint(x: f32, y: f32) -> vec3f {
  let ma = massAt(x, y);
  let k = ma.x;
  let st = stratum(k, x, y);
  let n = st.x;
  if (n >= 5.0 || bedAt(k, n + 1.0, x) < 0.5) { return vec3f(1e3, 0.0, k * 101.0 + n); }
  return vec3f(st.y, stepOf(k, n + 1.0) - stepOf(k, n) - 1.1, k * 101.0 + n);
}
// which mass (x, y) is in
fn columns2k(x: f32, y: f32) -> f32 { return massAt(x, y).x; }

// where the face stands (z, m) at (x, y): the plan bowed (the sides come toward us: an amphitheatre round the fall),
// its buttresses, its columns, the lean back as it rises, the recess the fall has cut back into it. faceBase: the
// face before its columns and its recess (the ice's bed)
fn faceBase(x: f32, y: f32) -> f32 {
  return 0.00034 * x * x + 28.0 * smoothstep(-0.35, 0.75, gnoise(vec2f(x / 150.0 + 0.3, y / 420.0 + 1.1))) - 0.06 * y;
}
fn faceZ(x: f32, y: f32) -> f32 {
  var z = faceBase(x, y);
  z += columns(x, y).x;
  // (the rock's own small relief)
  z += 1.6 * gnoise(vec2f(x / 7.0, y / 19.0));
  // (the recess: the channel the water has worn, deepest at the lip)
  let d = abs(x - fallX(y)) / fallHalf(y);
  z -= (14.0 + 10.0 * smoothstep(80.0, LIP, y)) * (1.0 - smoothstep(0.75, 1.35, d));
  return z;
}

// the top's rise and fall back from its edge (m): a crest — up a little over the first hundred metres or so, then
// falling away behind into the cloud (from far off, from above, the cliff is a tower with a crest, not a roof)
fn crest(back: f32) -> f32 { return 9.0 * smoothstep(0.0, 120.0, back) - 0.22 * max(back - 120.0, 0.0) * smoothstep(120.0, 220.0, back); }

// the top behind the edge: the edge's height, rising a little back from it, then its crest falling away
fn topAt(x: f32, z: f32) -> f32 {
  let back = max(faceZ(x, skyline(x)) - z, 0.0);
  // (the stream's bed cut into the plateau behind the notch)
  let bed = 10.0 * (1.0 - smoothstep(12.0, 30.0, abs(x - fallX(LIP)))) * smoothstep(0.0, 25.0, back);
  // (back from the edge its roughness gives way to the plateau's own, both ways across: no furrows running back)
  let away = smoothstep(0.0, 35.0, back);
  let own = 3.0 * gnoise(vec2f(x / 31.0, z / 27.0 + 3.3)) + 1.2 * gnoise(vec2f(x / 9.0 + 1.1, z / 8.5));
  return skyline(x) + crest(back) - bed + away * (own - skyNoise(x));
}

// the land's floor before the cliff: the pool under the fall, the stream going out toward us, sloping down
fn streamX(z: f32) -> f32 { return 30.0 * sin(z / 260.0) + 60.0 * gnoise(vec2f(z / 900.0, 3.3)); }
fn floorAt(x: f32, z: f32) -> f32 {
  let s = abs(x - streamX(z));
  let pool = length(vec2f(x / 1.3, z - 55.0));
  return -0.035 * max(z, 0.0) - 2.5 * (1.0 - smoothstep(6.0, 18.0, s)) - 4.0 * (1.0 - smoothstep(30.0, 70.0, pool))
    + 0.03 * max(s - 18.0, 0.0) + 3.0 * gnoise(vec2f(x / 60.0, z / 60.0));
}

// ------------------------------------------------------------------------------------------------ the land

// the rows the range stands in (万山: ranks of peaks going back, the cloud lying between them, as 李可染 stacks
// them): rings about the cliff, wandering, each farther one wider and its peaks taller. At c: how much it lies on a
// row (0 between them … 1), that row's height (m)
const ROW_R = array<f32, 6>(2500.0, 4000.0, 6100.0, 9100.0, 13500.0, 20000.0);
const ROW_W = array<f32, 6>(700.0, 950.0, 1300.0, 1800.0, 2600.0, 3800.0);
const ROW_H = array<f32, 6>(800.0, 1100.0, 1450.0, 1900.0, 2600.0, 3500.0);
fn rowAt(c: vec2f) -> vec2f {
  let w = 520.0 * vec2f(fbm(c / 3700.0 + vec2f(4.1, 0.3), 3), fbm(c / 3700.0 + vec2f(9.9, 6.6), 3));
  let r = length((c + w) * vec2f(1.0, 0.85));
  var best = vec2f(0.0, 0.0);
  for (var k = 0; k < 6; k++) {
    let x = (r - ROW_R[k]) / ROW_W[k];
    let g = exp(-x * x);
    if (g > best.x) { best = vec2f(g, ROW_H[k]); }
  }
  // (a row is broken here and there, where a valley goes through it)
  return vec2f(best.x * smoothstep(-0.75, -0.4, gnoise(c / 2600.0 + vec2f(3.3, 1.2))), best.y);
}

// the range's groups (0: the open sea … 1: a group's heart): the peaks crowd together in groups — the master at the
// heart, its shoulders lower round it — and the cloud lies open between the groups (疏密). (Each by its own lot,
// evenly over the rows, they stood up out of the sea one by one: a field of cones, each like the next — a game's
// terrain)
fn groupAt(c: vec2f) -> f32 {
  return smoothstep(-0.1, 0.4, gnoise(c / 3300.0 + vec2f(6.3, 2.9)) + 0.4 * gnoise(c / 1400.0 + vec2f(1.1, 4.4)));
}

// the peaks of the rows whose height lies between hLo and hHi, one in each cell of `cell` m (the cells' grid moved
// by `off`) — a dome (the masses: 李可染) or a spire (the snow peaks), by its own lot, standing as tall as its row is
// there (the most of them low, a few — the masters — the row's whole height: from 0.5 of it up, the rows read as one
// cone over and over), a little out of round; joined by a smooth maximum into ridges and saddles. Grouped (1), only
// in the groups, the tallest at their hearts
fn peaks(p0: vec2f, off: vec2f, cell: f32, hLo: f32, hHi: f32, seed: u32, grouped: f32) -> f32 {
  let p = p0 + off;
  let g = p / cell;
  let ig = floor(g);
  var acc = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ig + vec2f(f32(i), f32(j));
      let h = pcg2(bitcast<vec2u>(vec2i(c)) ^ vec2u(seed * 2654435761u, seed * 40503u + 7u));
      let r1 = u01(h);
      let r2 = u01(pcg(h));
      let r3 = u01(pcg(h + 1u));
      let r4 = u01(pcg(h + 2u));
      let r5 = u01(pcg(h + 3u));
      let r6 = u01(pcg(h + 4u));
      let ctr = c + 0.15 + 0.7 * vec2f(r1, r2);
      let row = rowAt(ctr * cell);
      let mine = smoothstep(0.8 * hLo, hLo, row.y) * (1.0 - smoothstep(hHi, 1.25 * hHi, row.y));
      let grp = mix(1.0, pow(groupAt(ctr * cell - off), 0.7), grouped);
      let H = row.y * row.x * mine * mix(0.25, 1.0, pow(r3, 1.6)) * grp;
      if (H < 20.0) { continue; }
      // (no flank steeper than about 3 in 1: the taller the wider — and the march can trust its steps)
      let R = min(max(mix(0.3, 0.55, r4), 0.62 * H / cell), 0.75);
      let ang = r5 * 6.2831853;
      let dv = g - ctr;
      var e = vec2f(cos(ang) * dv.x + sin(ang) * dv.y, -sin(ang) * dv.x + cos(ang) * dv.y) * vec2f(1.0, 1.0 + 0.7 * r5);
      // (its summit off its middle: it leans, one side steeper)
      let d0 = length(e) / R;
      e -= 0.42 * R * vec2f(r6 - 0.5, r1 - 0.5) * max(1.0 - d0, 0.0);
      let d = length(e) / R;
      // a block (黄山: steep-sided, its top rounded and broad) or a spire — each its own: a block's top rounder or
      // broader, a spire's flanks straighter or hollower (within the 3 in 1)
      let block = pow(max(1.0 - pow(d, mix(1.7, 3.2, r2)), 0.0), 1.3);
      let spire = pow(max(1.0 - d, 0.0), mix(1.0, 1.85, r4));
      // (neighbours joined by saddles: a row is ridges and massifs, not a row of teeth)
      acc = smax(acc, H * mix(block, spire, step(0.62, r6)), 0.13 * H);
    }
  }
  return acc;
}

// ridged relief: crests sharp, hollows round, damped as it goes down the octaves (the gullies' spurs). [0, ~1]
fn ridged(p: vec2f, oct: i32) -> f32 {
  var a = 0.0;
  var b = 0.55;
  var q = p;
  var w = 1.0;
  for (var i = 0; i < oct; i++) {
    let n = 1.0 - abs(gnoise(q));
    let r = n * n * w;
    a += b * r;
    w = clamp(r * 1.6, 0.0, 1.0);
    b *= 0.5;
    q = M2 * q * 2.03 + vec2f(3.1, 1.7);
  }
  return a;
}

// the masses a painter puts at the foot of the range's view (painted.ts END, 10 km out over the sea): 近景 either
// side, dark against the sea, framing her cliff far off between them (the left one taller, its summit in the frame's
// corner; the right one lower, cut by the frame), and the pull-back going out between them. (x, z, height, radius m;
// its form: 0 a block, 1 a spire — a peak on shoulders: a whole spire was a cone, its flanks ruled straight.)
// (Without them the frame's lower half was the sea's white and a few far cones: no near, no middle — the 三远 one 远)
// (Lower and broader than they were, each a summit on shoulders — 馒头, a bun's round, its flanks easing into the
// cloud: from END, as tall as they were wide, they were cones, or bullets)
const NEAR_AT = array<vec4f, 4>(
  vec4f(-1250.0, 3000.0, 840.0, 820.0),
  vec4f(-1900.0, 3600.0, 640.0, 700.0),
  vec4f(1050.0, 4800.0, 690.0, 820.0),
  vec4f(1500.0, 5600.0, 520.0, 610.0),
);
const NEAR_FORM = array<f32, 4>(0.0, 0.35, 0.1, 0.0);
fn nearDome(w: vec2f, h: f32, r: f32, form: f32) -> f32 {
  let d = length(w * vec2f(1.0, 1.25)) / r;
  let bun = pow(max(1.0 - d * d, 0.0), 1.5);
  let spire = pow(max(1.0 - d, 0.0), 1.4);
  return h * mix(bun, spire, form);
}
fn nearMasses(p: vec2f) -> f32 {
  var acc = 0.0;
  for (var i = 0; i < 4; i++) {
    let m = NEAR_AT[i];
    // (out of round, its summit off its middle)
    let w = p - m.xy + 0.25 * m.w * vec2f(gnoise(p / 700.0 + vec2f(f32(i), 0.3)), gnoise(p / 700.0 + vec2f(f32(i) + 5.0, 2.1)));
    acc = smax(acc, nearDome(w, m.z, m.w, NEAR_FORM[i]), 0.13 * m.z);
    // (its shoulders: two lower rounds leaning on it, each its own way round)
    for (var j = 0; j < 2; j++) {
      let a = 6.2832 * u01(pcg2(vec2u(u32(i), u32(j) + 7u)));
      let o = m.w * (0.5 + 0.15 * f32(j)) * vec2f(cos(a), sin(a));
      acc = smax(acc, nearDome(w - o, m.z * (0.62 - 0.17 * f32(j)), m.w * (0.62 - 0.12 * f32(j)), 0.0), 0.1 * m.z);
    }
  }
  return acc;
}

/** how far p is on the near masses' ground (0 … 1: their footprints, their warp's reach and a little more) */
fn nearOf(p: vec2f) -> f32 {
  var k = 0.0;
  for (var i = 0; i < 4; i++) {
    let a = NEAR_AT[i];
    k = max(k, 1.0 - smoothstep(1.25, 1.5, length(p - a.xy) / a.w));
  }
  return k;
}

// the middle distance round her cliff, seen from the range's view (painted.ts END): only these groups of the inner
// rows stand up out of the sea (x, z, radius m; how tall, × the row's) — the one left larger, the one right lower and
// off her shoulder. (Every lot of the inner rows standing, they were a field of small cones round her, each like the
// next, evenly over the sea: her cliff wants clean white round it)
const MID_AT = array<vec4f, 2>(
  vec4f(-1200.0, -5300.0, 1000.0, 0.55),
  vec4f(1500.0, -4400.0, 1000.0, 0.85),
);
fn midKeep(p: vec2f) -> f32 {
  var k = 0.0;
  for (var i = 0; i < 2; i++) {
    let g = MID_AT[i];
    k = max(k, g.w * (1.0 - smoothstep(0.55, 1.0, length(p - g.xy) / g.z)));
  }
  // (out past the inner rows, all of them)
  return mix(k, 1.0, smoothstep(7000.0, 8500.0, length(p)));
}

// the left group of the middle distance, by hand: one mass, its heads joined by a ridge and stepping down, a shoulder
// lower before them, its foot lost in the cloud. (By the lots, two lone cones side by side, each as round as the next)
// (x, z, height, radius m)
const MID_HEADS = array<vec4f, 4>(
  vec4f(-1450.0, -5450.0, 1200.0, 620.0),
  vec4f(-960.0, -5250.0, 1040.0, 540.0),
  vec4f(-1900.0, -5150.0, 980.0, 480.0),
  vec4f(-560.0, -5050.0, 820.0, 440.0),
);
fn midGroup(p: vec2f) -> f32 {
  let w = p + 0.2 * vec2f(260.0 * gnoise(p / 600.0 + vec2f(5.5, 1.2)), 260.0 * gnoise(p / 600.0 + vec2f(2.4, 8.8)));
  // (the ridge they stand on: long across the view, narrow in depth — high enough that the saddles between the heads
  // stand over the cloud, which takes the flanks under them)
  let rd = length((w - vec2f(-1230.0, -5300.0)) / vec2f(1150.0, 500.0));
  var acc = 900.0 * pow(max(1.0 - rd * rd, 0.0), 0.8);
  for (var i = 0; i < 4; i++) {
    let m = MID_HEADS[i];
    acc = smax(acc, nearDome(w - m.xy, m.z, m.w, 0.15), 0.1 * m.z);
  }
  return acc;
}

// the far row's master (主峰), placed by hand: the snow giants stood in a row each as tall as the next, a ruler along
// the horizon. Left of her cliff on the screen (never over it); the giants by lot lowered round it, its guests (宾)
// (x, z, height, radius m)
const FAR_AT = vec4f(-3800.0, -25000.0, 3300.0, 2600.0);
// its body broad and heavy, its top not a needle but a few heads joined — one high, two lower beside it (x, z out from
// its middle × its radius; how tall × its height; how wide × its radius). (A single cone with three small shoulders
// round it, its summit a point: a tent)
const FAR_HEAD = array<vec4f, 3>(
  vec4f(-0.06, 0.04, 1.0, 0.42),
  vec4f(0.23, -0.04, 0.89, 0.34),
  vec4f(-0.3, 0.12, 0.82, 0.3),
);
// its spurs: ridges going down from the body, each its own length and fall (an angle round it (rad), how far out, how
// tall, how long, how narrow — × the master's), the cloud lying in the hollows between them
const FAR_SH = array<vec4f, 5>(
  vec4f(2.75, 0.62, 0.6, 0.5),
  vec4f(0.25, 0.66, 0.52, 0.46),
  vec4f(3.9, 0.7, 0.44, 0.42),
  vec4f(1.2, 0.55, 0.5, 0.36),
  vec4f(-0.7, 0.72, 0.38, 0.4),
);
fn farRidge(w: vec2f, a: f32, h: f32, len: f32, wid: f32) -> f32 {
  // (along the spur and across it: long and narrow, falling toward its end)
  let e = vec2f(cos(a) * w.x + sin(a) * w.y, -sin(a) * w.x + cos(a) * w.y) / vec2f(len, wid);
  let d = length(e);
  return h * pow(max(1.0 - d * d, 0.0), 1.2) * (0.75 + 0.25 * smoothstep(1.0, -1.0, e.x));
}
fn farMaster(p: vec2f) -> f32 {
  let m = FAR_AT;
  let w = p - m.xy + 0.12 * m.w * vec2f(gnoise(p / 1500.0 + vec2f(2.3, 0.7)), gnoise(p / 1500.0 + vec2f(6.1, 3.3)));
  // (the body: broad-shouldered, its flanks steep under a rounded top)
  let d = length(w * vec2f(1.0, 1.15)) / m.w;
  var acc = 0.84 * m.z * pow(max(1.0 - pow(d, 1.7), 0.0), 1.2);
  for (var j = 0; j < 3; j++) {
    let s = FAR_HEAD[j];
    let dh = length((w - m.w * s.xy) * vec2f(1.0, 1.2)) / (m.w * s.w);
    // (each head a rounded crown, not a point)
    acc = smax(acc, m.z * s.z * pow(max(1.0 - pow(dh, 2.0), 0.0), 1.1), 0.05 * m.z);
  }
  for (var j = 0; j < 5; j++) {
    let s = FAR_SH[j];
    let o = m.w * s.y * vec2f(cos(s.x), sin(s.x));
    acc = smax(acc, farRidge(w - 0.45 * o, s.x, m.z * s.z, m.w * s.y, m.w * s.w * 0.5), 0.06 * m.z);
  }
  return acc;
}

// the land's height at (x, z) (m), `oct` octaves of its eroded relief
fn landH(p: vec2f, oct: i32) -> f32 {
  // (the range's plan wanders: no peak quite round)
  let q = p + 300.0 * vec2f(fbm(p / 1900.0 + vec2f(1.7, 9.2), 3), fbm(p / 1900.0 + vec2f(8.3, 2.8), 3));
  // the rows: the near ones of masses in small cells, the middle ones larger, the far snow giants in broad ones
  var h = peaks(q, vec2f(370.0, 910.0), 720.0, 750.0, 1150.0, 23u, 1.0);
  // (and the lesser ones crowding round them, in every row: the masses' shoulders and their feet)
  h = smax(h, 0.45 * peaks(q, vec2f(1210.0, 230.0), 430.0, 750.0, 1150.0, 37u, 1.0), 90.0);
  h = smax(h, 0.5 * peaks(q, vec2f(-330.0, 2620.0), 800.0, 1050.0, 3500.0, 41u, 1.0), 40.0);
  h = smax(h, peaks(q, vec2f(-610.0, 1770.0), 1350.0, 1050.0, 2000.0, 29u, 1.0), 50.0);
  h *= midKeep(p);
  h = smax(h, midGroup(p), 60.0);
  // (the snow giants, few already, each where its lot puts it — lowered: the guests round the master)
  h = smax(h, 0.75 * peaks(q, vec2f(-800.0, 3100.0), 2700.0, 1800.0, 3500.0, 11u, 0.0), 80.0);
  // the ribs down every flank (ridged: sharp crests, the gullies between), and the eroded relief, more on high ground
  let rg = ridged(q / 900.0 + vec2f(5.1, 0.7), 3);
  // (and the gullies down the big ones' flanks, finer)
  let rg2 = ridged(q / 330.0 + vec2f(2.2, 9.4), 3);
  let e = eroded(q / 1500.0 + vec2f(3.7, 1.3), oct);
  // (the low ground between the peaks sunk deep: the peaks stand straight up out of the cloud sea that fills it)
  // (and their outlines broken: crags and notches, the size of the near rows' shoulders)
  let crag = ridged(q / 190.0 + vec2f(7.7, 3.1), 2) - 0.45;
  // (the far rows' outlines simpler: their crags and fine gullies at the near rows' were a fringe of spikes along
  // every far summit — a far mountain is its outline, painted in one stroke)
  let farRow = smoothstep(7000.0, 12000.0, length(p));
  h = max(h * (0.8 + 0.3 * rg + 0.08 * rg2 * (1.0 - 0.75 * farRow) + 0.16 * crag * (1.0 - 0.8 * farRow)) + (0.1 * h + 20.0) * e - 60.0, -60.0);
  // (the master over it with its ribs only a breath: by the range's full ribs its crowns were split into needles)
  h = smax(h, farMaster(p) * (0.94 + 0.12 * rg) + 30.0 * e - 60.0, 100.0);
  // (round the cliff, out to ~2 km, only its own mountain: the range stands behind it, close and tall — by night it
  // is lost in the dark (shan.wgsl vanish: the cliff alone against the sky), at dawn it is there, towering)
  h = mix(-60.0, h, smoothstep(1300.0, 2300.0, length(p * vec2f(1.0, 0.8))));
  // (and out before it toward us a clean sea: the lesser peaks there under the cloud — from far off the cliff stands
  // alone in it, the range in rings round it and behind, and the near masses at the sides framing it)
  let fore = smoothstep(2200.0, 3800.0, p.y) * (1.0 - smoothstep(1700.0 + 0.3 * p.y, 3000.0 + 0.45 * p.y, abs(p.x)));
  h = mix(h, min(h, -60.0), fore);

  // the valley before the cliff, under the cloud sea: low ground, widening toward us
  let zf = max(p.y, 0.0);
  let vx = abs(p.x - 0.25 * streamX(p.y)) - (380.0 + 0.3 * zf);
  let inValley = (1.0 - smoothstep(-60.0, 260.0, vx)) * smoothstep(-260.0, 40.0, p.y);
  let fl = floorAt(p.x, p.y);
  // the gorge's walls either side of the cliff, coming forward and falling away toward us
  // (spurs coming down toward us, their crests stepping: each a little lower than the one behind it — from far off
  // they go down under the cloud a few hundred metres out, and the cliff stands alone)
  let spur = 40.0 * gnoise(vec2f(p.y / 160.0, sign(p.x) * 4.0)) - 35.0 * abs(gnoise(vec2f(p.y / 70.0 + 2.0, sign(p.x) * 7.0)));
  let wallTop = 300.0 - 1.4 * zf - 0.5 * max(abs(p.x) - 550.0, 0.0) + spur;
  // (spurs and gullies down them, more the farther from the cliff's own face)
  let e2 = eroded(p / 420.0 + vec2f(8.1, 3.3), 6);
  let wall = (wallTop + 55.0 * e2 * smoothstep(80.0, 500.0, zf + max(abs(p.x) - 600.0, 0.0))) * smoothstep(-40.0, 120.0, vx)
    * (1.0 - smoothstep(700.0, 1500.0, zf)) * smoothstep(-420.0, -150.0, p.y);
  // behind the cliff: the mountain whose face it is — its top rising back from the edge (topAt) and on, up to a
  // summit 2.2 km behind, its flanks falling away into the range. From the hanging framing (REF) all of it stays
  // under the line over the notch (the sky stands behind it); from far off the cliff is the face of one peak among them
  let back = max(-p.y, 0.0);
  // (a tower: its top a few hundred metres deep, then it falls away behind into the cloud — from far off the cliff
  // stands alone, the face of one peak among the rows)
  let ramp = (skyline(clamp(p.x, -630.0, 630.0)) + crest(back)) * (1.0 - smoothstep(500.0, 760.0, abs(p.x)))
    * (1.0 - smoothstep(330.0, 600.0, back));
  let mass = (ramp + 40.0 * e * smoothstep(250.0, 500.0, back) + 30.0 * e2 * smoothstep(150.0, 450.0, back))
    * smoothstep(-160.0, -400.0, p.y);
  let near = max(wall, mass);
  h = mix(max(h, near), fl, inValley);
  // the cliff's own ground (under its block, which the cliff's distance gives): the floor
  let under = (1.0 - smoothstep(CLIFF_W - 40.0, CLIFF_W + 60.0, abs(p.x))) * smoothstep(-300.0, -150.0, p.y) * (1.0 - smoothstep(-20.0, 60.0, p.y));
  h = mix(h, min(h, fl), under);
  // the near masses, over all of it (the valley's floor and the clean sea before the cliff lie under the cloud)
  // (their ribs the range's, their crags and erosion fewer: lit by their big form (shan.wgsl), the crags are their
  // outline's notches and shoulders; at the range's, near, the fine relief was a ruled moiré down the slopes)
  let nm = nearMasses(p);
  // (their ribs low: 泼墨 masses, their round carried by the wash — ribs a third of their height ran down them in stripes)
  if (nm > 0.0) { h = max(h, nm * (0.9 + 0.12 * rg + 0.04 * rg2 + 0.06 * crag) + (0.04 * nm + 20.0) * e - 60.0); }
  return h;
}
