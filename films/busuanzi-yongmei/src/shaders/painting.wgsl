// A painting on xuan seen flat, as it hangs (定妆 ?lab=frame; films/busuanzi-yongmei/docs/paint/frames.md) or as the film's camera sees
// it (films/busuanzi-yongmei/src/painted.ts): the procedural paper (media/paper.ts) lit by the paper light (media/paper-light.ts),
// the ink of up to twenty-four sims in it — each a level of the painting, its own part of the sheet at its own cell,
// each kept in depth (media/ink.ts `depth`; fourteen depth fields are bound at once, and a level beyond them has its
// ink at a usual depth) — their ink adding as dry layers' does. Each level lies on the screen's sheet
// where the scene puts it (paint/frame/live.ts Placed: the film moves and scales each with its sheet), at an
// opacity; a level may hide what lies behind it (the levels come nearest first), and an inset (a sheet at another
// scale laid into it) may hide it in a feathered rectangle. The optics are scenes/paper_lab.wgsl's with INK_DEPTH
// (the mat as three KM slabs: both pools of ink from the face down to the shallower one's depth, the deeper one's
// below, bare fibre under; the face's own reflection), seen from straight above with square pixels: at a
// painting's scale a pixel is many fibres wide, so no relief march, and no standing water (a finished painting is
// dry). A level may be painted in a colour instead of ink (frame/plan.ts Pigment): its amount absorbs as that
// pigment does. A level in 蛤粉 (the shell white) is a layer on the paper's face over everything under it,
// scattering (KM, over the paper's slab); in that level the fine part is 墨 drawn on the white once dry (a film
// over it: the petals' lines, the stamens; or 胭脂, rouge into the white). A level may carry a second pigment in its
// fine part (赭石 round a far cliff in 墨: the cliff fine, the sky coarse). At night (look.x) the colour is held
// back as an ink wash over the whole would hold it (墨染的夜): the same paper and pigments, greyer and a little cool.
// The film lays its paintings on cards at depths (films/busuanzi-yongmei/src/stage.ts): a card's levels come one after another,
// and after its last the card's body — a mask from the body atlas (paint/frame/body.ts): the cliff's rock and ice,
// a bank of mist — hides what lies behind it, though the body itself may be bare paper (the ice left white, the
// mist). A level may be drawn from coarser mips than the pixel asks (lq.z: a card out of focus).
// Over every card, if the scene gives it (look.y), the things that fly (films/busuanzi-yongmei/src/flights.ts): a layer at the
// screen's own pixels of 蛤粉 on the face (snow, petals), what is drawn over that white (墨 lines, 胭脂), and 淡墨
// in the paper (a petal's reflection) — through the same KM as the levels' and under the same paper and light.
// What is written on a sheet (the 题画: films/busuanzi-yongmei/src/inscription.ts), if the scene gives it (ti.x ≥ 0), shows as that
// level's sheet does (its card's weight, its inset and shape, what is nearer): the ink soaked into the paper with the
// levels' 墨, wet for a moment as it is laid; its seal's 朱砂 on the face, broken by the paper's grain.
// The world in three dimensions (films/busuanzi-yongmei/src/shan.ts), if the scene gives it (wo.x > 0): its pigments at each pixel
// — 墨 (the brush's marks and the outline coarse, the washes fine), 花青 and 赭石 in the fibres, 蛤粉 on the face with
// 胭脂 over it — laid in among the levels by depth: a level whose card is nearer (lx.y, m along the view) comes before
// it, the rest after, and it hides what lies behind it as much as it says.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"
#include "common/noise.wgsl"

struct U {
  res: vec2f, jitter: vec2f,
  center: vec2f, field: f32, exposure: f32,  // the frame's centre and width (mm); exposure
  keyDir: vec3f, keyI: f32,
  keyCol: vec3f, fillI: f32,
  backing: f32, sheen: f32, rim: f32, nLv: f32,
  roiMin: vec2f, roiSize: vec2f,
  texel: vec2f, hScale: f32, hCap: f32,
  paperK: vec3f, paperS: f32,
  diffuse: vec4f,                            // weights of E, E1, E2 and the shadow lift
  inkK: vec3f, inkCoarse: f32,               // ink absorption per unit amount; soot's extra
  look: vec4f,                               // night (0 day … 1 the darkest); the flights layer (1: there);
                                             // the camera's roll (rad, + the picture counter-clockwise); the
                                             // paper's grain (1: the lab's)
  lv: array<vec4f, 24>,                      // per level: min (mm), size (mm)
  lk: array<vec4f, 24>,                      // per level: its pigment's absorption per unit (墨: inkK); its
                                             // scattering per unit if it lies on the face (蛤粉), else 0
  lf: array<vec4f, 24>,                      // per level: its fine part's absorption per unit (as lk's, or a
                                             // second pigment's; over 蛤粉, what is drawn on it: 墨, 胭脂)
  lo: array<vec4f, 24>,                      // per level: opacity, how much of what is behind it its painted
                                             // part hides, how much its inset hides of it, the feather (mm) of
                                             // its inset's edge and its sheet's
  lm: array<vec4f, 24>,                      // per level: the inset's rectangle, min (mm), size (mm)
  ls: array<vec4f, 24>,                      // per level: its sheet's rectangle (size 0: none), which it fades
                                             // out toward (a sheet laid into another lies into it)
  lq: array<vec4f, 24>,                      // per level: the radius of its sheet's shape and of its inset's
                                             // (sheetShape; ≥ 2: the rectangle alone); mips added (blur); its
                                             // depth field's slot (< 0: none, its ink at a usual depth)
  lb: array<vec4f, 24>,                      // per level: its card's body, if the card ends with it — the mask's
                                             // rectangle in the atlas (uv min, size)
  lr: array<vec4f, 24>,                      // per level: the body's rectangle on the screen (min, size; mm)
  lw: array<vec4f, 24>,                      // per level: how much the body hides (0: none here), how much of its
                                             // rim (the atlas's g) it hides; lit by the sun (≠ 0: Look.sun); a
                                             // density threshold + 2 (0: off)
  le: array<vec4f, 24>,                      // per level lit by the sun: where the sun's edge lies for it (along
                                             // front.xy, mm — a card at its own depth sees the world's level edge at
                                             // its own height on the screen); how far over it the first light's
                                             // warmth reaches (mm; 0: none); how much of its body's opening goes by
                                             // a grain (0.55; 0: a plain fade); > 0: its ink only where its body
                                             // hides (a bank of cloud opening: its ink goes with it)
  lx: array<vec4f, 24>,                      // per level: the width of its body's opening (of the density, about
                                             // the threshold: 0.3 a soft opening, less a torn edge); its card's
                                             // depth (m along the view: before the world where it is nearer);
                                             // how much its ink hides the flights layer (a near tree before the
                                             // rain); unused
  flFen: vec4f,                              // the flights layer: 蛤粉's absorption per unit, its scattering
  flRed: vec4f,                              // … 胭脂's absorption per unit (drawn over the white); unused
  ti: vec4f,                                 // the writing: the level whose sheet it is on (−1: none), that card's
                                             // weight, ink at full density, the seal's 朱砂 (0: not pressed)
  tiRect: vec4f,                             // the writing's texture on the screen: min, size (mm)
  tiSeal: vec4f,                             // the seal's impression on the screen: min, size (mm)
  tiSealK: vec4f,                            // 朱砂's absorption per unit, its scattering
  tiOpt: vec4f,                              // the seal's spread (mips); the veil (Look.veil): its middle, reach (mm)
  tone: vec4f,                               // the grade: exposure ×, contrast (c^(1+k)), 烘托 (edge dark), flash
  front: vec4f,                              // the sun's edge: toward the lit side (unit), unused (its place is
                                             // each level's: le), its width (mm; ≤ 0: none, all shade)
  sun: vec4f,                                // the levels flagged sunlit (lw.z): in the sun gain, warmth; in the
                                             // shade night (< 0: the frame's), gain
  front2: vec4f,                             // unused; the warm grade; the first light's warmth (0 none … 1); the
                                             // light let go at the end (0 none … 1 black)
  wo: vec4f,                                 // the world: there (1); the bolt; the blown snow's course (0 none … 2)
                                             // and its time (s)
  wHq: vec4f,                                // … 花青's absorption per unit; the veil: how much
  wZs: vec4f,                                // … 赭石's absorption per unit; unused
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var paperA: texture_2d<f32>;
@group(0) @binding(2) var paperB: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var lightE: texture_2d<f32>;
@group(0) @binding(5) var lightE1: texture_2d<f32>;
@group(0) @binding(6) var lightE2: texture_2d<f32>;
@group(0) @binding(7) var sampC: sampler;
// per level: the ink sim's fields (wetness, coarse, fine, water-mark coverage) and its depth (coarse × depth,
// fine × depth, wettest, coverage); the cards' bodies (r: the body; g: a rim of it that may come and go)
@group(0) @binding(8) var ink0: texture_2d<f32>;
@group(0) @binding(9) var ink1: texture_2d<f32>;
@group(0) @binding(10) var ink2: texture_2d<f32>;
@group(0) @binding(11) var ink3: texture_2d<f32>;
@group(0) @binding(12) var ink4: texture_2d<f32>;
@group(0) @binding(13) var ink5: texture_2d<f32>;
@group(0) @binding(14) var ink6: texture_2d<f32>;
@group(0) @binding(15) var ink7: texture_2d<f32>;
@group(0) @binding(16) var ink8: texture_2d<f32>;
@group(0) @binding(17) var ink9: texture_2d<f32>;
@group(0) @binding(18) var ink10: texture_2d<f32>;
@group(0) @binding(19) var ink11: texture_2d<f32>;
@group(0) @binding(20) var ink12: texture_2d<f32>;
@group(0) @binding(21) var ink13: texture_2d<f32>;
@group(0) @binding(22) var ink14: texture_2d<f32>;
@group(0) @binding(23) var ink15: texture_2d<f32>;
@group(0) @binding(24) var ink16: texture_2d<f32>;
@group(0) @binding(25) var ink17: texture_2d<f32>;
@group(0) @binding(26) var ink18: texture_2d<f32>;
@group(0) @binding(27) var ink19: texture_2d<f32>;
@group(0) @binding(28) var ink20: texture_2d<f32>;
@group(0) @binding(29) var ink21: texture_2d<f32>;
@group(0) @binding(30) var ink22: texture_2d<f32>;
@group(0) @binding(31) var ink23: texture_2d<f32>;
@group(0) @binding(32) var dep0: texture_2d<f32>;
@group(0) @binding(33) var dep1: texture_2d<f32>;
@group(0) @binding(34) var dep2: texture_2d<f32>;
@group(0) @binding(35) var dep3: texture_2d<f32>;
@group(0) @binding(36) var dep4: texture_2d<f32>;
@group(0) @binding(37) var dep5: texture_2d<f32>;
@group(0) @binding(38) var dep6: texture_2d<f32>;
@group(0) @binding(39) var dep7: texture_2d<f32>;
@group(0) @binding(40) var dep8: texture_2d<f32>;
@group(0) @binding(41) var dep9: texture_2d<f32>;
@group(0) @binding(42) var dep10: texture_2d<f32>;
@group(0) @binding(43) var dep11: texture_2d<f32>;
@group(0) @binding(44) var dep12: texture_2d<f32>;
@group(0) @binding(45) var dep13: texture_2d<f32>;
@group(0) @binding(46) var bodies: texture_2d<f32>;
// the flights layer at the screen's pixels (flights.wgsl): 淡墨 in the paper, 蛤粉, 墨 over it, 胭脂 over it
@group(0) @binding(47) var flights: texture_2d<f32>;
// the writing (calligraphy.wgsl: ink laid, wetness, freshness, coverage; row 0 its top) and its seal (a: the red)
@group(0) @binding(48) var written: texture_2d<f32>;
@group(0) @binding(49) var sealTex: texture_2d<f32>;
// the world (shan_line.wgsl): eight halves — 墨 coarse, 墨 fine; 花青, 赭石; 胭脂, 蛤粉; how much it hides, its depth
@group(0) @binding(50) var world: texture_2d<u32>;

// as paper_lab.wgsl: the thinnest an ink pool lies (share of the thickness); the face's roughness and scale
const INK_SKIN = 0.1;
const INK_FACE_A = 0.5;
const INK_FACE_K = 0.75;
// what is drawn over 蛤粉: the film's absorption per unit of fine ink, as a share of its pigment's (twice through it)
const OVER_K = 0.32;
// 藤黄's absorption per unit (plan.ts PIGMENT_K): the leaves' yellow
const TENGHUANG_K = vec3f(0.1, 0.6, 5.0);
// a level with no depth field bound: its coarse ink taken to lie 0.4 of the way into the sheet, its fine 0.6 (the
// depth fields hold ink × depth / 2: dC = 2 zC / coarse below)
const USUAL_DEPTH = vec2f(0.2, 0.3);
// a level that hides what is behind it hides it as its ink is opaque: 1 − e^(−k × its ink (the coarse part × inkCoarse))
const HIDE_K = 4.0;
// ... a steep one (hides > 1) shows and hides only where its ink is more than a wet margin's: none of it under .x, all
// of it over .y
const HIDE_EDGE = vec2f(0.03, 0.12);
// the paper's grain where it lies under ink by night, at most this share less (the night sky's grey read as a
// sensor's noise; the paper's white and the day's ink keep the whole of it)
const NIGHT_GRAIN = 0.9;
// a dyed red by night: how much of its colour it keeps (against its grey), and of its light
const NIGHT_RED = vec2f(0.8, 0.8);
// the rest by night: how much of its colour it keeps (the paper's warmth, 花青, 赭石 — greyed, never turned blue);
// and the night's cool, as a thin wash of 墨 tints what it lies over (its absorption's spread about its mean)
const NIGHT_KEEP = 0.4;
const NIGHT_WASH = 0.06;
// the ink laid over the moon to hold it back (Look.veil): about the night sky's round it; the crescent's dark side
// (bingya.ts CRESCENT: its offset over the radius, its direction)
const VEIL_INK = 0.1;
const CRESCENT = vec3f(0.5, 0.9, 0.44);

fn inkTexel(l: i32, uv: vec2f, lod: f32) -> vec4f {
  switch l {
    case 0: { return textureSampleLevel(ink0, sampC, uv, lod); }
    case 1: { return textureSampleLevel(ink1, sampC, uv, lod); }
    case 2: { return textureSampleLevel(ink2, sampC, uv, lod); }
    case 3: { return textureSampleLevel(ink3, sampC, uv, lod); }
    case 4: { return textureSampleLevel(ink4, sampC, uv, lod); }
    case 5: { return textureSampleLevel(ink5, sampC, uv, lod); }
    case 6: { return textureSampleLevel(ink6, sampC, uv, lod); }
    case 7: { return textureSampleLevel(ink7, sampC, uv, lod); }
    case 8: { return textureSampleLevel(ink8, sampC, uv, lod); }
    case 9: { return textureSampleLevel(ink9, sampC, uv, lod); }
    case 10: { return textureSampleLevel(ink10, sampC, uv, lod); }
    case 11: { return textureSampleLevel(ink11, sampC, uv, lod); }
    case 12: { return textureSampleLevel(ink12, sampC, uv, lod); }
    case 13: { return textureSampleLevel(ink13, sampC, uv, lod); }
    case 14: { return textureSampleLevel(ink14, sampC, uv, lod); }
    case 15: { return textureSampleLevel(ink15, sampC, uv, lod); }
    case 16: { return textureSampleLevel(ink16, sampC, uv, lod); }
    case 17: { return textureSampleLevel(ink17, sampC, uv, lod); }
    case 18: { return textureSampleLevel(ink18, sampC, uv, lod); }
    case 19: { return textureSampleLevel(ink19, sampC, uv, lod); }
    case 20: { return textureSampleLevel(ink20, sampC, uv, lod); }
    case 21: { return textureSampleLevel(ink21, sampC, uv, lod); }
    case 22: { return textureSampleLevel(ink22, sampC, uv, lod); }
    default: { return textureSampleLevel(ink23, sampC, uv, lod); }
  }
}
// a depth field by its slot (lq.w)
fn depTexel(d: i32, uv: vec2f, lod: f32) -> vec4f {
  switch d {
    case 0: { return textureSampleLevel(dep0, sampC, uv, lod); }
    case 1: { return textureSampleLevel(dep1, sampC, uv, lod); }
    case 2: { return textureSampleLevel(dep2, sampC, uv, lod); }
    case 3: { return textureSampleLevel(dep3, sampC, uv, lod); }
    case 4: { return textureSampleLevel(dep4, sampC, uv, lod); }
    case 5: { return textureSampleLevel(dep5, sampC, uv, lod); }
    case 6: { return textureSampleLevel(dep6, sampC, uv, lod); }
    case 7: { return textureSampleLevel(dep7, sampC, uv, lod); }
    case 8: { return textureSampleLevel(dep8, sampC, uv, lod); }
    case 9: { return textureSampleLevel(dep9, sampC, uv, lod); }
    case 10: { return textureSampleLevel(dep10, sampC, uv, lod); }
    case 11: { return textureSampleLevel(dep11, sampC, uv, lod); }
    case 12: { return textureSampleLevel(dep12, sampC, uv, lod); }
    default: { return textureSampleLevel(dep13, sampC, uv, lod); }
  }
}
fn lvCell(l: i32) -> f32 {
  switch l {
    case 0: { return u.lv[0].z / f32(textureDimensions(ink0).x); }
    case 1: { return u.lv[1].z / f32(textureDimensions(ink1).x); }
    case 2: { return u.lv[2].z / f32(textureDimensions(ink2).x); }
    case 3: { return u.lv[3].z / f32(textureDimensions(ink3).x); }
    case 4: { return u.lv[4].z / f32(textureDimensions(ink4).x); }
    case 5: { return u.lv[5].z / f32(textureDimensions(ink5).x); }
    case 6: { return u.lv[6].z / f32(textureDimensions(ink6).x); }
    case 7: { return u.lv[7].z / f32(textureDimensions(ink7).x); }
    case 8: { return u.lv[8].z / f32(textureDimensions(ink8).x); }
    case 9: { return u.lv[9].z / f32(textureDimensions(ink9).x); }
    case 10: { return u.lv[10].z / f32(textureDimensions(ink10).x); }
    case 11: { return u.lv[11].z / f32(textureDimensions(ink11).x); }
    case 12: { return u.lv[12].z / f32(textureDimensions(ink12).x); }
    case 13: { return u.lv[13].z / f32(textureDimensions(ink13).x); }
    case 14: { return u.lv[14].z / f32(textureDimensions(ink14).x); }
    case 15: { return u.lv[15].z / f32(textureDimensions(ink15).x); }
    case 16: { return u.lv[16].z / f32(textureDimensions(ink16).x); }
    case 17: { return u.lv[17].z / f32(textureDimensions(ink17).x); }
    case 18: { return u.lv[18].z / f32(textureDimensions(ink18).x); }
    case 19: { return u.lv[19].z / f32(textureDimensions(ink19).x); }
    case 20: { return u.lv[20].z / f32(textureDimensions(ink20).x); }
    case 21: { return u.lv[21].z / f32(textureDimensions(ink21).x); }
    case 22: { return u.lv[22].z / f32(textureDimensions(ink22).x); }
    default: { return u.lv[23].z / f32(textureDimensions(ink23).x); }
  }
}

// a level's ink fields and depth at p, as paper_lab's inkAtL: a tent of four taps at the mip whose texels are the
// pixel's width, un-premultiplied by the coverage so they hold their inside value up to the edge
struct LvInk { ink: vec4f, dz: vec2f, };
fn inkAtL(l: i32, p: vec2f, pixMm: f32) -> LvInk {
  let b = u.lv[l];
  let lod = max(0.0, log2(pixMm / lvCell(l))) + u.lq[l].z;
  let cell = lvCell(l) * exp2(lod);
  let d = i32(u.lq[l].w);
  var acc = vec4f(0.0);
  var accZ = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let o = (vec2f(f32(i), f32(j)) - 0.5) * cell * 0.5;
      let uv = clamp((p + o - b.xy) / b.zw, vec2f(0.0), vec2f(1.0));
      acc += inkTexel(l, uv, lod);
      if (d >= 0) { accZ += depTexel(d, uv, lod); }
    }
  }
  acc *= 0.25;
  accZ *= 0.25;
  var o: LvInk;
  o.ink = vec4f(acc.rgb / max(acc.a, 1e-3), acc.a);
  // (no depth field bound for it: the coarse part a little under the face, the fine deeper)
  o.dz = select(USUAL_DEPTH * o.ink.gb, accZ.rg / max(accZ.a, 1e-3), d >= 0);
  return o;
}

fn uvOf(p: vec2f) -> vec2f { return (p - u.roiMin) / u.roiSize; }

// a sheet laid into another, as it shows on the screen at p: its rectangle r, feathered inward by f (mm), within a
// rounded square of radius R in half-sizes of r — its edge ragged like mist, from R − 0.35 to R — so a sheet small on
// the screen floats in mist, and one that fills it (R ≥ 2) is the rectangle alone
fn sheetShape(p: vec2f, r: vec4f, f: f32, R: f32) -> f32 {
  let d = max(r.xy - p, p - (r.xy + r.zw));
  var m = smoothstep(0.0, f, -max(d.x, d.y));
  if (R < 2.0) {
    let q = (p - (r.xy + 0.5 * r.zw)) / (0.5 * r.zw);
    let a = abs(q);
    let a4 = a * a * a * a;
    let e = sqrt(sqrt(a4.x + a4.y)) + 0.11 * gnoise(q * 2.3 + vec2f(3.7, 1.9)) + 0.04 * gnoise(q * 7.0);
    m *= 1.0 - smoothstep(R - 0.35, R, e);
  }
  return m;
}
fn surf(p: vec2f, lod: f32) -> f32 {
  let h = textureSampleLevel(paperA, samp, uvOf(p), lod).g * u.hScale;
  return u.hCap * (1.0 - exp(-h / u.hCap));
}
fn normalAt(p: vec2f, lod: f32, e: f32) -> vec3f {
  let hx = surf(p + vec2f(e, 0.0), lod) - surf(p - vec2f(e, 0.0), lod);
  let hy = surf(p + vec2f(0.0, e), lod) - surf(p - vec2f(0.0, e), lod);
  return normalize(vec3f(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
}

struct KM { R: vec3f, T: vec3f, };
fn km(K: vec3f, S: f32, x: f32) -> KM {
  let a = vec3f(1.0) + K / S;
  let b = sqrt(max(a * a - vec3f(1.0), vec3f(1e-8)));
  let y = b * S * max(x, 1e-4);
  let sh = (exp(y) - exp(-y)) * 0.5;
  let ch = (exp(y) + exp(-y)) * 0.5;
  let c = a * sh + b * ch;
  var o: KM;
  o.R = sh / c;
  o.T = b / c;
  return o;
}
fn kmPair(a: KM, b: KM) -> KM {
  let den = vec3f(1.0) - a.R * b.R;
  var o: KM;
  o.R = a.R + a.T * a.T * b.R / den;
  o.T = a.T * b.T / den;
  return o;
}
fn inkStack(K0: vec3f, S: f32, X: f32, kC: vec3f, dC: f32, kF: vec3f, dF: f32) -> KM {
  let d1 = min(dC, dF);
  let d2 = max(dC, dF);
  let deep = select(kC / dC, kF / dF, dF > dC);
  let s1 = km(K0 + kC / dC + kF / dF, S, d1 * X);
  let s2 = km(K0 + deep, S, (d2 - d1) * X);
  let s3 = km(K0, S, (1.0 - d2) * X);
  return kmPair(kmPair(s1, s2), s3);
}

// bark specks in the sheet (paper_lab's): absorption density, 0 outside
fn speck(p: vec2f) -> f32 {
  let cell = 3.2;
  let c = floor(p / cell);
  var acc = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = c + vec2f(f32(i), f32(j));
      let h = pcg2(bitcast<vec2u>(vec2i(id)) ^ vec2u(0x9e37u, 0x79b9u));
      if (u01(h) > 0.12) { continue; }
      let h2 = pcg(h);
      let h3 = pcg(h2);
      let ctr = (id + vec2f(u01(h2), u01(h3))) * cell;
      let ang = u01(pcg(h3)) * 6.2831853;
      let sz = 0.015 + 0.05 * pow(u01(pcg(h3 + 7u)), 2.0);
      let q = p - ctr;
      let qr = vec2f(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);
      let elong = 1.0 + 2.0 * u01(pcg(h3 + 11u));
      let a = atan2(qr.y, qr.x);
      let rag = 1.0 + 0.35 * gnoise(vec2f(a * 2.0, f32(h & 255u)));
      let d = length(qr * vec2f(1.0, elong)) / (sz * rag);
      acc = max(acc, (1.0 - smoothstep(0.7, 1.0, d)) * (0.45 + 0.55 * u01(pcg(h3 + 13u))));
    }
  }
  return acc;
}

/** the first light's colour over the white (litOf) */
const FIRST_LIGHT = vec3f(1.09, 0.84, 0.66);

// a sunlit level's share in the sun and in its shade, and the first light's warmth on it, at a place `along` the
// front's direction
fn litOf(l: i32, along: f32) -> vec3f {
  if (u.front.w <= 0.0) { return vec3f(0.0, 1.0, 0.0); }
  let a = along - u.le[l].x;
  let f = smoothstep(-u.front.w, u.front.w, a);
  // (the first light: just over the edge the sun is on the horizon, its light come through the most air — warmest
  // there, whiter higher up, where the sun has been up longer)
  let g = select(0.0, f * exp(-max(a, 0.0) / max(u.le[l].y, 1e-3)), u.le[l].y > 0.0);
  return vec3f(f, 1.0 - f, g);
}

// how much of what lies behind level l's card its body hides at p (0: none, or no body here). A density with a
// threshold (lw.w − 2) hides only where it is thicker, so it opens from its thin parts; what shows through a part
// just opening shows faint — the ink's density is no linear measure of how dark it looks, so the share let through
// goes as the opening's 2.2th power — and where it is part open, the rock is thinned rather than paled: a grain on
// the body's own texels, about a stipple's dot, decides which of it shows (le.z of the hiding so, the rest a fade)
// how much of what lies behind level l's card its body would hide at p (0 … 1), before how much it hides at all
// (lw.x): the mask, opened down to a threshold if it has one. A bank whose ink goes with its body reads this alone
// (its ink kept where its mask is shut, though the body may hide nothing: ink laid over ink, 积墨)
fn bodyFrac(l: i32, p: vec2f) -> f32 {
  let bw = u.lw[l];
  let rb = u.lr[l];
  if (rb.z <= 0.0 || rb.w <= 0.0) { return 0.0; }
  let qb = (p - rb.xy) / rb.zw;
  if (any(qb < vec2f(0.0)) || any(qb > vec2f(1.0))) { return 0.0; }
  let m = textureSampleLevel(bodies, sampC, u.lb[l].xy + qb * u.lb[l].zw, 0.0).rg;
  var hide = max(m.r, bw.y * m.g);
  if (bw.w > 0.0) {
    let th = bw.w - 2.0;
    let h = smoothstep(th, th + max(u.lx[l].x, 1e-3), m.r);
    let pt = (u.lb[l].xy + qb * u.lb[l].zw) * vec2f(textureDimensions(bodies));
    let n = clamp(0.5 + 0.55 * gnoise(pt * 1.9) + 0.3 * gnoise(pt * 0.4 + vec2f(7.1, 2.3)), 0.08, 0.92);
    // (each texel opening at its own grain's moment; what is shut stays shut and what is open stays open)
    let g0 = smoothstep(n - 0.18, n + 0.18, 0.0);
    let g1 = smoothstep(n - 0.18, n + 0.18, 1.0);
    let hd = mix(h, (smoothstep(n - 0.18, n + 0.18, h) - g0) / max(g1 - g0, 1e-3), u.le[l].z);
    hide = 1.0 - pow(1.0 - hd, 2.2);
  }
  return clamp(hide, 0.0, 1.0);
}

// the rim channel of level l's body at p (0 off its rectangle): on the storm's far bank, the cliff behind it
fn bodyRim(l: i32, p: vec2f) -> f32 {
  let rb = u.lr[l];
  if (rb.z <= 0.0 || rb.w <= 0.0) { return 0.0; }
  let qb = (p - rb.xy) / rb.zw;
  if (any(qb < vec2f(0.0)) || any(qb > vec2f(1.0))) { return 0.0; }
  return textureSampleLevel(bodies, sampC, u.lb[l].xy + qb * u.lb[l].zw, 0.0).g;
}

fn bodyHid(l: i32, p: vec2f) -> f32 {
  let k = u.lw[l].x;
  if (k <= 0.0) { return 0.0; }
  return clamp(k * bodyFrac(l, p), 0.0, 1.0);
}

// 飞雪 (wo.z: its course, 0 … 2 — its front coming up the frame from the foot by 1, its tail by 2; wo.w: the time,
// s): the snow on the cliff's top blown up over its edge by the wind up the face as the camera comes over it — 蛤粉 in
// wisps streaming up and a little to the right, curling as they go, a nearer bank of it larger and faster, and its
// grains rushing past; between its front and its tail it hides most of what is behind it, the night glimpsed in its
// thin parts. (Streaks laid along the wind, long and straight, read as a downpour.) Its amount of 蛤粉 at pix
fn spindrift(pix: vec2f, c: f32, time: f32) -> f32 {
  let s = pix / u.res.y;
  // (its front and its tail ragged, billowing as they come up)
  let rag = 0.08 * fbm(vec2f(2.2 * s.x, 0.9 * time), 3) + 0.04 * gnoise(vec2f(7.0 * s.x, 2.3 * time + 4.1));
  let lead = smoothstep(-0.1, 0.1, s.y + rag - (1.25 - 1.5 * clamp(c, 0.0, 1.0)));
  let tail = smoothstep(-0.1, 0.1, (1.25 - 1.5 * clamp(c - 1.0, 0.0, 1.0)) - s.y + rag);
  let cov = lead * tail;
  if (cov <= 0.0) { return 0.0; }
  // (in the wind's frame: along it, up and a little right; across it)
  let w = normalize(vec2f(0.35, -1.0));
  let n = vec2f(-w.y, w.x);
  let a = dot(s, w);
  let b = dot(s, n);
  // the wisps: long along the wind, curling (warped by a slower field of their own), streaming
  let a1 = a - 0.7 * time;
  let warp = fbm(vec2f(1.1 * a1, 1.6 * b) + vec2f(2.7, 0.4 * time), 3);
  let wisp = smoothstep(-0.12, 0.42, fbm(vec2f(1.3 * a1 + 0.9 * warp, 3.2 * b + 0.7 * warp) + vec2f(9.1, 3.3), 5));
  // (a nearer bank: larger, faster)
  let a2 = a - 1.3 * time;
  let bank = smoothstep(0.02, 0.5, fbm(vec2f(0.55 * a2, 1.1 * b) + vec2f(4.4, 8.2), 4));
  var d = 0.22 + 0.6 * wisp + 0.45 * bank * (1.0 - 0.4 * wisp);
  // the grains: dots rushing along the wind, two sizes, the nearer faster (a short streak at most in the shutter)
  for (var k = 0; k < 2; k++) {
    let cs = select(0.012, 0.028, k == 1);
    let v = select(0.9, 1.6, k == 1);
    let g = vec2f((a - v * time) / cs, b / cs);
    let id = floor(g);
    let h = hash22(id + vec2f(13.0 * f32(k), 5.0));
    let f = fract(g) - (0.2 + 0.6 * h);
    let r = length(vec2f(0.6 * f.x, f.y));
    d += select(0.0, 0.5, h.x > 0.45) * (1.0 - smoothstep(0.06, 0.14, r)) * (0.4 + 0.6 * wisp);
  }
  return cov * d;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let pix = in.pos.xy + u.jitter;
  let pixMm = u.field / u.res.x;
  // (the camera's roll: the frame turned over the paper about its centre; flights.wgsl turns its marks with it)
  let scr = vec2f(pix.x - 0.5 * u.res.x, 0.5 * u.res.y - pix.y) * pixMm;
  let rollC = cos(u.look.z);
  let rollS = sin(u.look.z);
  let p = u.center + vec2f(rollC * scr.x + rollS * scr.y, rollC * scr.y - rollS * scr.x);
  let texMm = u.roiSize.x * u.texel.x;
  let lod = max(0.0, log2(pixMm / texMm));
  let uv = uvOf(p);
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let B = textureSampleLevel(paperB, samp, uv, lod);
  let e = max(texMm * exp2(lod), 0.5 * texMm);
  let nSharp = normalAt(p, lod, e);

  // the mat (paper_lab shadePaper): mass seen a little blurred, a broad drift so tiles never read as repeats
  let drift = 1.0 + 0.10 * fbm(p / 11.0 + vec2f(3.7, 1.9), 3);
  let massBlur = textureSampleLevel(paperA, samp, uv, lod + 2.0).r * drift;
  // (the grain: the lab's, a fibre a pixel or two wide, read on the screen as a sensor's noise — less of it, the
  // sheet's broader mottle kept)
  let gr0 = u.look.w;
  let sp = speck(p) * (0.55 + 0.45 * exp(-0.4 * A.a));
  let K = u.paperK * u.paperS + sp * vec3f(0.9, 1.25, 1.7);
  var S = u.paperS;

  let massCell = textureSampleLevel(paperA, samp, uv, lod + 2.0).r;
  let fibN = A.r / max(massCell, 0.5);
  var coarse = 0.0;
  var fine = 0.0;
  var kCv = vec3f(0.0);
  var kFv = vec3f(0.0);
  var zC = 0.0;
  var zF = 0.0;
  var wetV = 0.0;
  var fen = 0.0;
  var fenK = vec3f(0.0);
  var fenS = 0.0;
  var overK = vec3f(0.0);
  // what the nearer levels have left showing (they come nearest first)
  var tr = 1.0;
  // (how much of what shows is the sunlit cards', in the sun and in its shade: their ink and their bodies — each
  // level by where the edge lies for it; the edge a little ragged)
  var sunCov = vec3f(0.0);
  // (what of the flights layer shows past the near levels that stand in front of it: lx.z)
  var flTr = 1.0;
  var along = 0.0;
  if (u.front.w > 0.0) { along = dot(p, u.front.xy) + 0.6 * u.front.w * gnoise(p * 0.035 + vec2f(1.3, 4.1)); }
  // the world: laid in before the first level whose card lies behind it here (or after them all)
  var worldDue = u.wo.x > 0.0;
  var wA = vec4f(0.0);
  var wB = vec4f(0.0);
  if (worldDue) {
    let wp = textureLoad(world, vec2i(in.pos.xy), 0);
    wA = vec4f(unpack2x16float(wp.x), unpack2x16float(wp.y));
    wB = vec4f(unpack2x16float(wp.z), unpack2x16float(wp.w));
  }
  for (var l = 0; l <= i32(u.nLv); l++) {
    if (worldDue && (l == i32(u.nLv) || wB.w < u.lx[l].y)) {
      worldDue = false;
      let w = tr;
      let wf = max(wA.y, 0.0) + max(wA.z, 0.0) + max(wA.w, 0.0);
      coarse += max(wA.x, 0.0) * w;
      kCv += u.inkK * (max(wA.x, 0.0) * w);
      zC += USUAL_DEPTH.x * max(wA.x, 0.0) * w;
      fine += wf * w;
      kFv += (u.inkK * max(wA.y, 0.0) + u.wHq.rgb * max(wA.z, 0.0) + u.wZs.rgb * max(wA.w, 0.0)) * w;
      zF += USUAL_DEPTH.y * wf * w;
      let wfen = max(wB.y, 0.0) * w;
      fen += wfen;
      fenK += u.flFen.rgb * wfen;
      fenS += u.flFen.w * wfen;
      overK += u.flRed.rgb * (max(wB.x, 0.0) * w);
      tr *= 1.0 - clamp(wB.z, 0.0, 1.0);
    }
    if (l == i32(u.nLv) || tr <= 0.001) { break; }
    let o = u.lo[l];
    // an inset over it hides this level by its shape on the screen; and this level's own sheet, if it is laid into
    // another, gives way to that one outside its shape (sheetShape)
    var shape = 1.0;
    if (o.z > 0.0) { shape *= 1.0 - o.z * sheetShape(p, u.lm[l], o.w, u.lq[l].y); }
    let sr = u.ls[l];
    if (sr.z > 0.0) { shape *= sheetShape(p, sr, o.w, u.lq[l].x); }
    if (shape <= 0.0) { continue; }
    // the writing on this level's sheet, under the sheet's own ink
    if (l == i32(u.ti.x)) {
      let w = u.ti.y * shape * tr;
      let wv = (p - u.tiRect.xy) / u.tiRect.zw;
      if (w > 0.0 && all(wv >= vec2f(0.0)) && all(wv <= vec2f(1.0))) {
        let wd = vec2f(textureDimensions(written));
        let wl = max(0.0, log2(pixMm * wd.x / u.tiRect.z));
        let cw = textureSampleLevel(written, sampC, vec2f(wv.x, 1.0 - wv.y), wl);
        // (taken up by the fibres as a brush's is: mostly the soot, a little of the fine part, into the upper half
        // of the sheet; the paper under fresh ink wet for a moment)
        let a = u.ti.z * max(cw.x, 0.0) * w * (0.8 + 0.2 * clamp(fibN, 0.0, 1.5));
        coarse += a;
        fine += 0.25 * a;
        kCv += u.inkK * a;
        kFv += u.inkK * (0.25 * a);
        zC += 0.3 * a;
        zF += 0.25 * a * 0.45;
        wetV = max(wetV, 0.8 * clamp(cw.y, 0.0, 1.0) * w);
      }
      let sv = (p - u.tiSeal.xy) / u.tiSeal.zw;
      if (w > 0.0 && u.ti.w > 0.0 && all(sv >= vec2f(-0.05)) && all(sv <= vec2f(1.05))) {
        // the impression: the red as cut (spreading a little into the paper as it lands, the edge softening),
        // the pressure uneven across the stone (one side lighter), the paper's tooth taking it and its pits not
        let sl = log2(max(pixMm * f32(textureDimensions(sealTex).x) / u.tiSeal.z, 1.0)) + u.tiOpt.x;
        let m = textureSampleLevel(sealTex, sampC, vec2f(sv.x, 1.0 - sv.y), sl).a;
        let cut = smoothstep(0.42 - 0.1 * u.tiOpt.x, 0.62, m);
        let press = clamp(0.82 + 0.28 * fbm(sv * 2.6 + vec2f(5.3, 1.1), 3) - 0.16 * smoothstep(0.3, 1.0, sv.x * 0.7 + sv.y * 0.5), 0.45, 1.1);
        let tooth = smoothstep(0.35, 0.95, fibN * (0.85 + 0.3 * gnoise(p * 9.0 + vec2f(2.1, 7.7))));
        let amt = u.ti.w * w * cut * press * mix(0.3, 1.0, tooth);
        fen += amt;
        fenK += u.tiSealK.rgb * amt;
        fenS += u.tiSealK.w * amt;
      }
    }
    let shown = o.x * shape;
    let b = u.lv[l];
    let q = (p - b.xy) / b.zw;
    if (shown > 0.0 && all(q >= vec2f(0.0)) && all(q <= vec2f(1.0))) {
      let li = inkAtL(l, p, pixMm);
      var ink = li.ink;
      // (a level that hides steeply (hides > 1: the near tree in the morning) shows its ink only where it is more than
      // its wet strokes' margin: their water ran out into the paper with a breath of ink and dried a grey tide line —
      // in the dusk's rain the wet of it, by the morning a cut-out's edge round the trunk)
      if (o.y > 1.0) {
        let held0 = select(u.inkCoarse * ink.g + ink.b, ink.g + ink.b, u.lk[l].w > 0.0);
        let keep = smoothstep(HIDE_EDGE.x, HIDE_EDGE.y, held0);
        ink = vec4f(ink.r, ink.g * keep, ink.b * keep, ink.a);
      }
      let nCell = pixMm / lvCell(l);
      let wE = clamp(0.7 * nCell, 0.03, 0.5);
      var ins0 = mix(smoothstep(0.5 - wE, 0.5 + wE, ink.a + 0.25 * (fibN - 1.0)), clamp(ink.a, 0.0, 1.0), smoothstep(1.0, 3.0, nCell));
      // (a bank of cloud opening: its ink only where its body still hides — its own entry's body)
      if (u.le[l].w > 0.0) { ins0 *= bodyFrac(l, p); }
      // (a flash behind the storm (wo.y): the level's ink lit through, as much as it says (lx.w) — the far bank all but
      // gone to light, the near one's cores left a silhouette; not where its body holds the cliff behind it, which stands
      // dark in the white for a moment)
      if (u.wo.y > 0.0 && u.lx[l].w > 0.0) { ins0 *= 1.0 - u.wo.y * u.lx[l].w * (1.0 - bodyRim(l, p)); }
      let ins = ins0 * shown * tr;
      wetV = max(wetV, clamp(ink.r, 0.0, 1.0) * ins);
      if (u.lk[l].w > 0.0) {
        // 蛤粉: the white on the face; what is drawn over it (墨, or 胭脂 into a petal's white)
        fen += ink.g * ins;
        fenK += u.lk[l].rgb * (ink.g * ins);
        fenS += u.lk[l].w * (ink.g * ins);
        overK += u.lf[l].rgb * (ink.b * ins);
      } else {
        coarse += ink.g * ins;
        fine += ink.b * ins;
        kCv += u.lk[l].rgb * (ink.g * ins);
        kFv += u.lf[l].rgb * (ink.b * ins);
        zC += li.dz.x * ins;
        zF += li.dz.y * ins;
      }
      // (the sun's share — and its shade's — goes, for 蛤粉 and on the plum's card, by how much is there, not by where
      // the water reached: the margin a white dab's water spread past its powder took the shade's gain and the sky
      // showed through it darkened — a grey ring round every bud and every lump of snow, against the dawn)
      if (u.lw[l].z != 0.0) {
        let lit = select(1.0, 1.0 - exp(-HIDE_K * max(select(u.inkCoarse * ink.g + ink.b, ink.g + ink.b, u.lk[l].w > 0.0), 0.0)), u.lk[l].w > 0.0 || u.lw[l].z > 1.5);
        sunCov += litOf(l, along) * ins0 * shown * tr * lit;
      }
      // (what its ink hides behind it goes by how much ink lies there, not by where its water reached: the pale rim a
      // stroke's water spreads past its pigment hid the night sky and showed the bare paper — a white matte edge
      // round every branch; and a 飞白 gap shows what is behind, as it would through the paper)
      // (a level that hides more than 1 hides by a steeper rule: the near tree before the thickets at its foot — and,
      // its margin's ink let go above, not by where its water ran: that hid the morning sky's grey round her crown)
      let held = select(u.inkCoarse * ink.g + ink.b, ink.g + ink.b, u.lk[l].w > 0.0);
      tr *= 1.0 - min(o.y, 1.0) * ins0 * (1.0 - exp(-HIDE_K * max(o.y, 1.0) * max(held, 0.0))) * shown;
      flTr *= 1.0 - u.lx[l].z * ins0 * shown;
    }
    // the card's body, after its last level: what lies behind is hidden where it is
    let hid = bodyHid(l, p) * shape;
    if (hid > 0.0) {
      if (u.lw[l].z != 0.0) { sunCov += litOf(l, along) * hid * tr; }
      tr *= 1.0 - hid;
    }
  }
  // the things that fly, over every card: their white on the face (a little thicker on the fibres' tops, as powder
  // lies), what is drawn over it, and a reflection's strokes in the paper
  if (u.look.y > 0.0) {
    let fl = textureLoad(flights, vec2i(in.pos.xy), 0);
    let lie = clamp(0.8 + 0.2 * fibN, 0.6, 1.25);
    let fg = max(fl.g, 0.0) * lie * flTr;
    fen += fg;
    fenK += u.flFen.rgb * fg;
    fenS += u.flFen.w * fg;
    overK += (u.inkK * max(fl.b, 0.0) + u.flRed.rgb * max(fl.a, 0.0)) * flTr;
    // (the leaves' dyes, a frame's height down the layer: 花青, 赭石, 藤黄 over the white)
    let fd = textureLoad(flights, vec2i(in.pos.xy) + vec2i(0, i32(textureDimensions(flights).y / 2u)), 0);
    overK += (u.wHq.rgb * max(fd.r, 0.0) + u.wZs.rgb * max(fd.g, 0.0) + TENGHUANG_K * max(fd.b, 0.0)) * flTr;
    let fr = max(fl.r, 0.0) * flTr;
    fine += fr;
    kFv += u.inkK * fr;
    zF += 0.25 * fr;
  }
  // the blown snow, over everything
  if (u.wo.z > 0.0 && u.wo.z < 2.0) {
    let dv = spindrift(pix, u.wo.z, u.wo.w);
    fen += dv;
    fenK += u.flFen.rgb * dv;
    fenS += u.flFen.w * dv;
  }
  // (the moon held back where it would otherwise jump into the frame — out of the storm's rift on 到, and under the
  // climb's cut: the sky's ink laid over its crescent (tiOpt: the disk's middle and radius, mm; wHq.w how much, 0 … 1;
  // its dark side as bingya.ts CRESCENT), let go so that it comes out of the sky slowly. (蛤粉 over it, a white blot,
  // read as a second moon; ink over the whole disk, a dark one)
  if (u.wHq.w > 0.0) {
    let q = (p - u.tiOpt.yz) / max(u.tiOpt.w, 1e-3);
    let lit = 1.0 - smoothstep(1.0, 1.12, length(q));
    let dark = smoothstep(1.06, 0.94, length(q - CRESCENT.x * CRESCENT.yz) / 1.03);
    let dv = max(VEIL_INK - fine - coarse, 0.0) * u.wHq.w * lit * (1.0 - dark);
    fine += dv;
    kFv += u.inkK * dv;
    zF += 0.25 * dv;
  }
  // (by night, under the sky's grey and the wood's ink, the grain is less: there its fibres read as a sensor's noise)
  let inkA = dot(u.inkCoarse * kCv + kFv, vec3f(1.0 / 3.0));
  let gr = gr0 * (1.0 - NIGHT_GRAIN * clamp(u.look.x, 0.0, 1.0) * (1.0 - exp(-3.0 * inkA)));
  let mass = mix(A.r * drift, massBlur, 1.0 - 0.5 * gr);
  let top = 1.0 - exp(-1.5 * A.a);
  let onFiber = pow(max(fibN, 0.0), 1.6) * (0.55 + 0.45 * top);
  let onMat = 0.75 * gr * onFiber + 1.0 - 0.75 * gr;
  let dC = clamp(2.0 * zC / max(coarse, 1e-6), INK_SKIN, 1.0);
  let dF = clamp(2.0 * zF / max(fine, 1e-6), INK_SKIN, 1.0);
  let kC = u.inkCoarse * kCv * onMat / max(mass, 0.5);
  let kF = kFv * onMat / max(mass, 0.5);
  let felt = u.inkCoarse * kCv * smoothstep(0.7, 1.0, dC) + kFv * smoothstep(0.7, 1.0, dF);
  S = S * (1.0 - 0.75 * wetV);
  let slab = inkStack(K, S, mass, kC, dC, kF, dF);
  let Rg = vec3f(u.backing) * exp(-0.35 * felt) * (1.0 - 0.35 * wetV);
  var Rd = slab.R + slab.T * slab.T * Rg / (vec3f(1.0) - slab.R * Rg);
  if (fen > 1e-4) {
    let fw = km(fenK / fen, fenS / fen, fen);
    Rd = fw.R + fw.T * fw.T * Rd / (vec3f(1.0) - fw.R * Rd);
  }
  Rd *= exp(-2.0 * OVER_K * overK);

  // light (paper_lab shadePaper): the key's facet term and its light scattered in the sheet, the fibres' sheen,
  // their rims, the fill
  let e0 = textureSampleLevel(lightE, samp, uv, lod);
  let e1 = textureSampleLevel(lightE1, samp, uv, max(lod - 1.0, 0.0));
  let e2 = textureSampleLevel(lightE2, samp, uv, max(lod - 3.0, 0.0));
  let L = normalize(u.keyDir);
  let V = vec3f(0.0, 0.0, 1.0);
  var eKey = gr * u.diffuse.x * e0.r + u.diffuse.y * e1.r + (u.diffuse.z + (1.0 - gr) * u.diffuse.x) * e2.r;
  eKey = mix(eKey, max(L.z, 0.0), u.diffuse.w * (1.0 - smoothstep(0.0, 0.3, eKey)));
  let E = u.keyI * u.keyCol;
  let ang = 0.5 * atan2(B.g, B.r);
  var T = vec3f(cos(ang), sin(ang), 0.0);
  T = normalize(T - nSharp * dot(T, nSharp));
  let tl = dot(T, L);
  let tv = dot(T, V);
  let kk = max(0.0, sqrt(max(0.0, 1.0 - tl * tl)) * sqrt(max(0.0, 1.0 - tv * tv)) - tl * tv);
  let fres = 0.044 + 0.956 * pow(1.0 - max(dot(nSharp, V), 0.0), 5.0);
  let coverage = 1.0 - exp(-2.0 * A.a);
  let spec = gr * u.sheen * fres * pow(kk, 40.0) * B.b * coverage * e0.r;
  let rimDark = 1.0 - gr * u.rim * clamp(B.a, 0.0, 1.0);
  let ao = mix(1.0, e1.g, 0.8);
  let fill = u.fillI * ao * (0.6 + 0.4 * nSharp.z);
  var col = (Rd * (E * eKey + vec3f(fill)) + E * spec) * rimDark;
  {
    let H = normalize(L + V);
    let nh = max(dot(nSharp, H), 0.0);
    let a2 = INK_FACE_A * INK_FACE_A;
    let D = a2 / (3.14159265 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    let F = 0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    let face = INK_FACE_K * min(3.14159265 * D * F / (4.0 * max(dot(nSharp, L), 0.1) * max(dot(nSharp, V), 0.1)), 0.2);
    col += (face * E * eKey + 0.04 * vec3f(fill)) * rimDark;
  }
  // the sun's edge: the sunlit cards' part of the pixel lit where it has passed (by day, warm, a little brighter),
  // in its shade elsewhere (its own night and gain); the rest as the frame is
  let sc = sunCov.xy * (1.0 / max(1.0, sunCov.x + sunCov.y));
  let glow = u.front2.z * sunCov.z * (1.0 / max(1.0, sunCov.x + sunCov.y));
  let shadeN = select(u.look.x, u.sun.z, u.sun.z >= 0.0);
  let rest = 1.0 - sc.x - sc.y;
  let nightE = u.look.x * rest + sc.y * shadeN;
  // (蛤粉 in the shade kept near its white — a painter's white is white whatever the light: dimmed with the rest, the
  // white round her red flowers before 报 read as a grey ring round each, a cut-out's edge against the dawn)
  let paleS = smoothstep(0.5, 0.8, dot(col, vec3f(0.3, 0.55, 0.15)));
  let gain = rest + sc.x * u.sun.x + sc.y * mix(u.sun.w, max(u.sun.w, 0.85), paleS);
  let warm = sc.x * u.sun.y;
  // night: 墨染的夜 — the colour greyed as under a wash of ink, a little cool by the ink's own tint, the paper still
  // the paper (by the rods' light, a blue shift, the night read as a camera's blue hour: another film from the warm
  // paper of the dusk and the morning). A dyed red keeps more of itself: deep, greyed, but 胭脂, not purple (under the
  // moon 九九's petals read as charred black, then as clots of blood; the sun on 报 still turns them to their full red)
  if (nightE > 0.0) {
    let grey = vec3f(dot(col, vec3f(0.3, 0.59, 0.11)));
    let red = smoothstep(0.25, 0.55, (col.r - max(col.g, col.b)) / max(col.r, 1e-4));
    let keep = mix(NIGHT_KEEP, NIGHT_RED.x, red);
    let wash = exp(-NIGHT_WASH * (u.inkK - vec3f(dot(u.inkK, vec3f(1.0 / 3.0)))));
    let dark = mix(grey, col, keep) * mix(wash, vec3f(NIGHT_RED.y), red);
    col = mix(col, dark, nightE);
  }
  col *= gain * vec3f(1.0 + 0.07 * warm, 1.0 + 0.01 * warm, 1.0 - 0.08 * warm);
  // the first light over the sun's edge: rose-gold (日照金山), the blue taken most — on the white laid on (蛤粉: the
  // snow, the cloud), not on the colours (her red stays crimson, not orange), nor on the bare paper (the one paper of
  // the whole film: tinted, the sheet itself read as a photograph's golden hour)
  let pale = smoothstep(0.45, 0.85, dot(col, vec3f(0.3, 0.55, 0.15))) * (1.0 - exp(-3.0 * fen));
  col *= mix(vec3f(1.0), FIRST_LIGHT, clamp(glow * pale, 0.0, 1.0));
  // the bolt (wo.y): the light behind the picture let through what is thin — the paper and the pale ink go to white,
  // the thin edges of the cloud lit, the dark ink left dark (a little darker: a silhouette against the white), not the
  // frame washed out as a photograph's flash would. Measured against the bare paper's own light
  if (u.wo.y > 0.0) {
    let pb = km(K, u.paperS, mass);
    let Rb = pb.R + pb.T * pb.T * vec3f(u.backing) / (vec3f(1.0) - pb.R * vec3f(u.backing));
    let luma = vec3f(0.2126, 0.7152, 0.0722);
    let rel = dot(Rd, luma) / max(dot(Rb, luma), 1e-4);
    let b = u.wo.y;
    col *= (1.0 + 1.1 * b * smoothstep(0.22, 0.8, rel)) * (1.0 - 0.3 * b * (1.0 - smoothstep(0.08, 0.3, rel)));
  }
  // the grade: exposure; the flash (the eye taken by the sun on 报) a lift — the darks and the middle brought up toward
  // the light, the whites held under it (as a gain it clipped the dawn sky to white and the moon went out in it for
  // two frames); contrast, 烘托
  var out = col * u.exposure * u.tone.x;
  if (u.tone.w > 0.0) { out = pow(max(out, vec3f(0.0)), vec3f(1.0 / (1.0 + 0.8 * u.tone.w))); }
  out *= vec3f(1.0 + 0.02 * u.front2.y, 1.0 - 0.01 * u.front2.y, 1.0 - 0.075 * u.front2.y);
  if (u.tone.y != 0.0) { out = pow(max(out, vec3f(0.0)), vec3f(1.0 + u.tone.y)); }
  if (u.tone.z > 0.0) {
    let q = (pix / u.res - vec2f(0.5)) * vec2f(2.0, 2.0 * 0.82);
    out *= 1.0 - u.tone.z * smoothstep(0.3, 1.25, length(q));
  }
  // the end: the light let go (front2.w, 0 … 1), the whole frame at once, even to the eye (the display's γ), into
  // black — the frame's edges ahead of its middle and the paper's warmth balanced to grey read as a dirty grey
  // vignette before the black
  let dim = u.front2.w;
  if (dim > 0.0) { out *= pow(1.0 - dim, 2.2); }
  return vec4f(out, 1.0);
}
