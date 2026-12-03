// Paper lab: the procedural xuan paper photographed with a physical macro camera.
//
// Thin-lens camera (aperture sampled per sub-frame by the exporter, so depth of
// field converges by accumulation) → ray-marched fiber relief → Kubelka–Munk
// optics for the translucent fiber mat over a backing → key light from the
// texture-space transport (direct + two diffusion radii, see paper_light.wgsl),
// fiber sheen (Kajiya–Kay along the local fiber direction), refracting fiber
// rims, fill with occlusion, and light transmitted from behind.
//
// Ink in depth (opt-in: the pipeline constant INK_DEPTH, yongmei's labs): the finest level's ink comes with
// where in the sheet's thickness it sits (media/ink.ts `depth`, in binding 17 instead of the sea's lines),
// and the mat is three slabs — both pools of ink (coarse, fine) from the painted face down to the shallower
// one's depth, the deeper one's below that, bare fibre under both. Ink near the face is seen through no
// clean fibre (a dry brush's soot on the fibre tips, concentrated soot caught on the way in); ink soaked
// through is veiled by the fibres above it. Off, the mat holds the ink evenly through, as it always has.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"
#include "common/noise.wgsl"
#include "common/bspline.wgsl"

struct U {
  res: vec2f, jitter: vec2f,
  camPos: vec3f, focusDist: f32,
  camRight: vec3f, sensorW: f32,
  camUp: vec3f, sensorH: f32,
  camFwd: vec3f, imgDist: f32,
  lens: vec2f, aperture: f32, exposure: f32,
  keyDir: vec3f, keyI: f32,
  keyCol: vec3f, fillI: f32,
  backCol: vec3f, backing: f32,
  roiMin: vec2f, roiSize: vec2f,
  texel: vec2f, hScale: f32, hCap: f32,
  paperK: vec3f, paperS: f32,
  sheen: f32, view: f32, rim: f32, t: f32,
  diffuse: vec4f,   // weights of E, E1, E2 and the shadow lift
  simMin: vec2f, simSize: vec2f,     // ink sim domain, mm
  inkK: vec3f, inkOn: f32,           // ink absorption per unit amount
  inkCoarse: f32,                    // extra absorption of soot over the fine fraction
  waterOn: f32, waterMm: f32,        // standing water: on/off, mm of depth per sim water unit
  waterTop: f32,                     // highest the water can stand (mm), bounds the march
  envBox: f32, envGain: f32, envRoom: f32, ior: f32,   // studio seen in the water: softbox radius (rad), its gain, room level
  dropC: vec3f, dropOn: f32,                            // a drop falling through the shot: centre (mm)
  dropA: f32, dropCv: f32, dropConc: f32, sprayN: f32, // its semi-axes (horizontal, vertical), ink per water unit; spray droplets
  lv1: vec4f, lv2: vec4f,                               // coarser ink levels: domain min (mm), size (mm)
  lvOn: vec4f,                                          // per level: 0 off, 1 on, 2 on with caustics;
                                                        // w: level 1 is a copy of level 2's rain (crossfade)
  seaBox: vec4f,                                        // the sea's ink field (media/sea_draw.wgsl) over the sheet: min (mm), size (mm)
  seaOpt: vec4f,                                        // x: on; the lightning's negative (乌金拓): y the rubbing's
                                                        // ink on the ground 0–1, z the drawn lines' ink lifted 0–1,
                                                        // w the dabbing's seed
  bloomBox: vec4f,                                      // 镜 10's dawn wash (media/colour_bloom.wgsl) on the sheet: min,
                                                        // size (mm); size 0: none
  dawn: vec4f,                                          // 镜 10: x the sea's lines in metal paint (> 0.5), y its flakes'
                                                        // glint, z the silver's brightness, -
  spray: array<vec4f, 48>,                              // the splash's spray in the air: centre (mm), radius
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var paperA: texture_2d<f32>;
@group(0) @binding(2) var paperB: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var lightE: texture_2d<f32>;
@group(0) @binding(5) var lightE1: texture_2d<f32>;
@group(0) @binding(6) var lightE2: texture_2d<f32>;
@group(0) @binding(7) var inkTex: texture_2d<f32>;   // wetness, coarse ink, fine ink, water-mark coverage
@group(0) @binding(8) var waterTex: texture_2d<f32>; // standing water depth, its coarse / fine ink, solute
@group(0) @binding(9) var sampC: sampler;            // clamp-to-edge
@group(0) @binding(10) var causticTex: texture_2d<f32>; // key light through the beads: × on the direct key (1 = open)
// The ink is simulated on nested grids — level 0 (u.simMin/simSize, the finest) and two coarser
// ones over larger areas. Each drop lives in exactly one level, the finest that holds its whole
// stain, so the levels never double a stain: their ink adds (absorbances), their water is the
// higher of the two, their key-light factors multiply.
@group(0) @binding(11) var inkTex1: texture_2d<f32>;
@group(0) @binding(12) var inkTex2: texture_2d<f32>;
@group(0) @binding(13) var waterTex1: texture_2d<f32>;
@group(0) @binding(14) var waterTex2: texture_2d<f32>;
@group(0) @binding(15) var causticTex1: texture_2d<f32>;
@group(0) @binding(16) var causticTex2: texture_2d<f32>;
// the sea drawn in water lines: (0, coarse ink, fine ink, coverage) over u.seaBox, rows from the top;
// with INK_DEPTH instead the finest level's ink depth over its domain (as inkTex: coarse × depth,
// fine × depth, wettest, coverage)
@group(0) @binding(17) var seaInk: texture_2d<f32>;
override INK_DEPTH: bool = false;
// the thinnest an ink pool lies, as a share of the sheet's thickness: half a fibre of a ~5-fibre sheet
const INK_SKIN = 0.1;
// the sheet's face, for its own reflection: roughness (GGX α), and a scale set so that the blackest ink reads
// ~4% of the bare sheet's white under the lab's key (densitometry of carbon ink on uncoated paper: D ≈ 1.4;
// an assumption — no measurement of 墨 on 生宣 at hand)
const INK_FACE_A = 0.5;
const INK_FACE_K = 0.75;
// 镜 10's pigments over u.seaBox (the same frame): (cinnabar, ochre, glints, mist)
@group(0) @binding(18) var seaPaint: texture_2d<f32>;

// 朱砂 (cinnabar, HgS): a mineral pigment lying on the fibres — its K/S per channel (R∞ ≈ 0.64, 0.10, 0.06: a warm
// orange-red), its scattering per unit layer, and the layer a full wash lays (so that S·x ≈ 4: all but opaque)
const CINNABAR_KS = vec3f(0.10, 4.0, 7.4);
const CINNABAR_S = 8.0;
const CINNABAR_X = 0.5;
// 赭石 (ochre): an earth wash taken up by the fibres like the ink — its absorption per unit (blue most, red least)
const OCHRE_K = vec3f(0.006, 0.03, 0.11);
// 镜 10's dawn wash: (the backrun's frill, gold, rose, coverage) over u.bloomBox, premultiplied; the gold (藤黄 with
// 朱磦: R∞ ≈ 0.82, 0.48, 0.22 at half strength — apricot) and the rose (胭脂 with 赭石: ≈ 0.83, 0.60, 0.61 at a third —
// a dusty rose) as dyes in the fibres, absorption per unit
@group(0) @binding(19) var bloomTex: texture_2d<f32>;
const GOLD_K = vec3f(0.003, 0.12, 0.55);
const ROSE_K = vec3f(0.004, 0.09, 0.07);
// 镜 10's night before dawn, over u.seaBox: (the wash's amount, -, -, -) — 花青 with a little ink (a slate blue), its
// absorption per unit
@group(0) @binding(20) var seaPaint2: texture_2d<f32>;
const NIGHT_K = vec3f(0.50, 0.26, 0.10);
// the sea's lines in metal paint: 泥金 (gold powder in glue) and 泥银 (silver, a little tarnished) — their colour at
// normal incidence (linear)
const GOLD_F0 = vec3f(1.0, 0.71, 0.29);
// 镜 10's reef over u.seaBox: (its ink wash — and its people's, its planes' strokes in metal — 斧劈皴, the reef's own,
// how much the sun is on the plane there)
@group(0) @binding(21) var seaPaint3: texture_2d<f32>;
// (how much ink a plane's full stroke lays, against the sea's lines')
const ROCK_INK = 1.7;
// (墨青: the reef's ink has the night's indigo in it — the rock is the night that stays; how much, per unit of ink)
const ROCK_BLUE = 14.0;
// (and how much 赭石 its warm wash lays on the planes the dawn has come to: 浅绛)
const ROCK_WARM = 9.0;
const SILVER_F0 = vec3f(0.62, 0.64, 0.68);
// 入画 (镜 02's first two seconds, paper-lab.ts INHUA): the rain's last frame — its ink levels — on cards stood in the
// sea's world: from the shot's first camera (c0) each card shows the painting exactly; front to back, each lies over
// the ones behind by its masses' mask (the last, the ground, takes all the rest). The sea's ink comes in behind a front,
// far to near; water drawn hides what is behind it.
struct Cards {
  on: vec4f,                // x: on, y: the cards, z: the front's distance (m), w: the sea's fog distance (m)
  more: vec4f,              // x: how far the front has come, 0–1 (where no water is drawn); y: the cards nearer than
                            // this (m) drown as the front passes them; z: how far the ground's copy of the masses
                            // is taken out (0 at the first camera, where the cards make the painting exactly)
  cam: array<vec4f, 4>,     // the sea's camera now: (pos, tanX), (right, tanY), (up, -), (fwd, -)
  c0: array<vec4f, 4>,      // the shot's first camera, the same
  frame: vec4f,             // the painting on the sheet: its centre, half-size (mm)
  depth: array<vec4f, 2>,   // each card's distance along c0's axis (m)
};
@group(0) @binding(22) var<uniform> cards: Cards;
@group(0) @binding(23) var cardMask: texture_2d_array<f32>;   // per card: its masses' mask, rows from the top (the
                                                              // ground's: where any mass is)
@group(0) @binding(24) var seaG0: texture_2d<f32>;            // the sea's G-buffer: z the view depth of the water drawn (0: none)

fn lvBox(l: i32) -> vec4f {
  switch l {
    case 0: { return vec4f(u.simMin, u.simSize); }
    case 1: { return u.lv1; }
    default: { return u.lv2; }
  }
}
// p's coordinates in level l, or (-1, -1) outside it (or if it is off)
fn lvUv(l: i32, p: vec2f) -> vec2f {
  if (u.lvOn[l] < 0.5) { return vec2f(-1.0); }
  let b = lvBox(l);
  let uv = (p - b.xy) / b.zw;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec2f(-1.0); }
  return uv;
}
// how much level l's ink counts at p: all of it — levels hold different drops and their ink adds —
// except where level 1 runs a copy of level 2's rain at 4× the resolution: there the two crossfade,
// level 1 taking over 8–20 mm inside its edge (its copies stop short of the edge by their stains)
fn lvWeight(l: i32, p: vec2f) -> f32 {
  if (u.lvOn.w < 0.5 || l == 0) { return 1.0; }
  let b = u.lv1;
  let d = min(min(p.x - b.x, b.x + b.z - p.x), min(p.y - b.y, b.y + b.w - p.y));
  let w1 = smoothstep(8.0, 20.0, d);
  return select(1.0 - w1, w1, l == 1);
}
fn inkTexel(l: i32, uv: vec2f, lod: f32) -> vec4f {
  switch l {
    case 0: { return textureSampleLevel(inkTex, sampC, uv, lod); }
    case 1: { return textureSampleLevel(inkTex1, sampC, uv, lod); }
    default: { return textureSampleLevel(inkTex2, sampC, uv, lod); }
  }
}
fn waterTexel(l: i32, uv: vec2f) -> vec4f {
  switch l {
    case 0: { return bspline(waterTex, sampC, uv); }
    case 1: { return bspline(waterTex1, sampC, uv); }
    default: { return bspline(waterTex2, sampC, uv); }
  }
}
fn waterProbeTexel(l: i32, uv: vec2f) -> f32 {
  switch l {
    case 0: { return textureSampleLevel(waterTex, sampC, uv, 0.0).r; }
    case 1: { return textureSampleLevel(waterTex1, sampC, uv, 0.0).r; }
    default: { return textureSampleLevel(waterTex2, sampC, uv, 0.0).r; }
  }
}
fn causTexel(l: i32, uv: vec2f) -> f32 {
  switch l {
    case 0: { return textureSampleLevel(causticTex, sampC, uv, 0.0).r; }
    case 1: { return textureSampleLevel(causticTex1, sampC, uv, 0.0).r; }
    default: { return textureSampleLevel(causticTex2, sampC, uv, 0.0).r; }
  }
}
// sim cell size of level l, mm
fn lvCell(l: i32) -> f32 {
  switch l {
    case 0: { return u.simSize.x / f32(textureDimensions(inkTex).x); }
    case 1: { return u.lv1.z / f32(textureDimensions(inkTex1).x); }
    default: { return u.lv2.z / f32(textureDimensions(inkTex2).x); }
  }
}

// ---------------------------------------------------------------- paper fields

fn uvOf(p: vec2f) -> vec2f { return (p - u.roiMin) / u.roiSize; }

// surface height (mm): fiber thickness, compressed (sheets are pressed and wall-dried)
fn surf(p: vec2f, lod: f32) -> f32 {
  let h = textureSampleLevel(paperA, samp, uvOf(p), lod).g * u.hScale;
  return u.hCap * (1.0 - exp(-h / u.hCap));
}

fn normalAt(p: vec2f, lod: f32, e: f32) -> vec3f {
  let hx = surf(p + vec2f(e, 0.0), lod) - surf(p - vec2f(e, 0.0), lod);
  let hy = surf(p + vec2f(0.0, e), lod) - surf(p - vec2f(0.0, e), lod);
  return normalize(vec3f(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
}

// Kubelka–Munk slab: reflectance and transmittance of a layer with absorption K,
// scattering S (per unit thickness) and thickness x, per channel.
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

// ---------------------------------------------------------------- camera ray

struct Ray { o: vec3f, d: vec3f, };
fn cameraRay(pix: vec2f, lensOn: f32) -> Ray {
  let ndc = pix / u.res;
  let sx = (ndc.x - 0.5) * u.sensorW;
  let sy = (0.5 - ndc.y) * u.sensorH;
  let fp = u.camPos + u.focusDist * (u.camFwd + (sx / u.imgDist) * u.camRight + (sy / u.imgDist) * u.camUp);
  let lo = u.camPos + lensOn * u.aperture * (u.lens.x * u.camRight + u.lens.y * u.camUp);
  var r: Ray;
  r.o = lo;
  r.d = normalize(fp - lo);
  return r;
}

// first hit of the ray with the relief, by linear search + secant refinement
fn march(r: Ray, lod: f32) -> vec3f {
  let top = u.hCap;
  let tTop = (top - r.o.z) / r.d.z;
  let tBot = (0.0 - r.o.z) / r.d.z;
  let crossMm = (tBot - tTop) * length(r.d.xy);
  let texMm = u.roiSize.x * u.texel.x * exp2(lod);
  let n = i32(clamp(ceil(crossMm / texMm * 1.5), 2.0, 96.0));
  var tPrev = tTop;
  var dPrev = top - surf(r.o.xy + r.d.xy * tTop, lod);
  for (var i = 1; i <= n; i++) {
    let t = mix(tTop, tBot, f32(i) / f32(n));
    let p = r.o + r.d * t;
    let dz = p.z - surf(p.xy, lod);
    if (dz <= 0.0) {
      var a = tPrev; var b = t; var da = dPrev; var db = dz;
      for (var k = 0; k < 4; k++) {
        let m = a + (b - a) * da / max(da - db, 1e-9);
        let pm = r.o + r.d * m;
        let dm = pm.z - surf(pm.xy, lod);
        if (dm > 0.0) { a = m; da = dm; } else { b = m; db = dm; }
      }
      return r.o + r.d * (a + (b - a) * da / max(da - db, 1e-9));
    }
    tPrev = t;
    dPrev = dz;
  }
  return r.o + r.d * tBot;
}

// Bark-skin specks (树皮屑) embedded in the sheet: procedural on a jittered grid in
// world millimetres, so they never repeat with the fiber tile. Returns the
// speck's absorption density (0 outside).
fn speck(p: vec2f) -> f32 {
  let cell = 3.2;
  let c = floor(p / cell);
  var acc = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = c + vec2f(f32(i), f32(j));
      let h = pcg2(bitcast<vec2u>(vec2i(id)) ^ vec2u(0x9e37u, 0x79b9u));
      if (u01(h) > 0.12) { continue; }          // ~1 speck per 85 mm²
      let h2 = pcg(h);
      let h3 = pcg(h2);
      let ctr = (id + vec2f(u01(h2), u01(h3))) * cell;
      let ang = u01(pcg(h3)) * 6.2831853;
      let sz = 0.015 + 0.05 * pow(u01(pcg(h3 + 7u)), 2.0);      // half-length, mm
      let q = p - ctr;
      let qr = vec2f(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);
      let elong = 1.0 + 2.0 * u01(pcg(h3 + 11u));
      // ragged outline: radius modulated by angular noise
      let a = atan2(qr.y, qr.x);
      let rag = 1.0 + 0.35 * gnoise(vec2f(a * 2.0, f32(h & 255u)));
      let d = length(qr * vec2f(1.0, elong)) / (sz * rag);
      acc = max(acc, (1.0 - smoothstep(0.7, 1.0, d)) * (0.45 + 0.55 * u01(pcg(h3 + 13u))));
    }
  }
  return acc;
}

// ---------------------------------------------------------------- ink
// Ink fields at p: wetness, coarse, fine, water-mark coverage. Values are un-premultiplied by the
// coverage of a tent-filtered (2-cell) footprint, so they hold their inside value up to the edge.
// A pixel wider than a cell reads the mip whose texels are its width (the cells it covers, averaged).
fn inkAtL(l: i32, p: vec2f, pixMm: f32) -> vec4f {
  let b = lvBox(l);
  let lod = max(0.0, log2(pixMm / lvCell(l)));
  let cell = lvCell(l) * exp2(lod);
  var acc = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let o = (vec2f(f32(i), f32(j)) - 0.5) * cell * 0.5;
      acc += inkTexel(l, clamp((p + o - b.xy) / b.zw, vec2f(0.0), vec2f(1.0)), lod);
    }
  }
  acc *= 0.25;
  return vec4f(acc.rgb / max(acc.a, 1e-3), acc.a);
}

// the finest level's ink fields at p (debug views)
fn inkAt(p: vec2f, pixMm: f32) -> vec4f {
  for (var l = 0; l < 3; l++) {
    if (lvUv(l, p).x >= 0.0) { return inkAtL(l, p, pixMm); }
  }
  return vec4f(0.0);
}

// 入画: the painting's ink seen at sheet point p through the cards — (coarse, fine, wetness, inside the mark) — and
// how far the sea's ink has come in there (0–1); and the ground's point of the painting there and how much of it is
// seen (the 题画诗 is written on the ground, in the sky over the far chain)
struct CardsInk { ink: vec4f, rev: f32, ground: vec2f, groundW: f32 };
fn cardsInk(p: vec2f, pixMm: f32, fibN: f32) -> CardsInk {
  var o: CardsInk;
  o.ink = vec4f(0.0);
  o.groundW = 0.0;
  let sv = (p - u.seaBox.xy) / u.seaBox.zw;
  let ndc = 2.0 * sv - 1.0;
  let pos = cards.cam[0].xyz;
  // (the ray scaled to unit depth along the camera's axis: its parameter is the view depth)
  let d = cards.cam[3].xyz + ndc.x * cards.cam[0].w * cards.cam[1].xyz + ndc.y * cards.cam[1].w * cards.cam[2].xyz;
  // the water drawn here, stroke by stroke behind the front, far to near: the lines (iso-c of the still water) come in
  // as strokes along themselves (a = the still water's coordinate along the lines; a stroke a fifth of the frame
  // across, at any distance), each drawn from its start to its end as the front comes on, with its own delay; where a
  // stroke starts and how late it is vary from line to line (smoothly in c, at about a line's spacing at that
  // distance, ∝ vz² on water seen this low), so neighbours do not break together
  let dims = vec2f(textureDimensions(seaG0));
  let g0s = textureLoad(seaG0, vec2i(clamp(vec2f(sv.x, 1.0 - sv.y) * dims, vec2f(0.0), dims - 1.0)), 0);
  let vzSea = g0s.z;
  o.rev = cards.more.x;
  if (vzSea > 0.0) {
    let cl = g0s.x / (0.0047 * vzSea * vzSea);
    let sa = g0s.y / (0.3 * vzSea) + 3.0 * gnoise(vec2f(cl, 1.7));
    let late = 0.6 * (0.5 + 0.5 * gnoise(vec2f(floor(sa) * 1.37, cl)));
    let k = log(vzSea / cards.on.z) + 0.5 - late - 0.35 * fract(sa);
    o.rev = smoothstep(-0.05, 0.01, k);
  }
  // (the water hides what is behind it as much as it is drawn — wholly near, less far off, in its mist)
  let hide = o.rev * select(0.0, exp(-max(vzSea - 0.25 * cards.on.w, 0.0) / cards.on.w), vzSea > 0.0);
  let c0 = cards.c0[0].xyz;
  let f0 = cards.c0[3].xyz;
  let den = dot(d, f0);
  var through = 1.0;
  var behind = false;
  let n = i32(cards.on.y);
  for (var i = 0; i < n; i++) {
    if (den <= 1e-5) { break; }
    let vz = (cards.depth[i / 4][i % 4] - dot(pos - c0, f0)) / den;
    if (vz <= 0.0) { continue; }
    if (!behind && vzSea > 0.0 && vz > vzSea) {
      behind = true;
      through *= 1.0 - hide;
    }
    if (through < 1e-3) { break; }
    // where the first camera saw this point of the card: the painting there (frame mm from its centre)
    let v = pos + d * vz - c0;
    let z0 = dot(v, f0);
    if (z0 <= 0.0) { continue; }
    let q = vec2f(dot(v, cards.c0[1].xyz) / (z0 * cards.c0[0].w), dot(v, cards.c0[2].xyz) / (z0 * cards.c0[1].w)) * cards.frame.zw;
    let mu = vec2f(0.5 + 0.5 * q.x / cards.frame.z, 0.5 - 0.5 * q.y / cards.frame.w);
    let mk = select(0.0, textureSampleLevel(cardMask, sampC, mu, i, 0.0).r, all(mu >= vec2f(0.0)) && all(mu <= vec2f(1.0)));
    var m = 1.0;
    if (i < n - 1) {
      m = mk;
      // (a near card goes under as the front passes it, in the same strokes as the water comes in)
      if (vz < cards.more.y) {
        m *= 1.0 - smoothstep(-0.3, 0.3, log(vz / cards.on.z) + 0.7 * gnoise(vec2f(sv.x * 7.0, log2(vz) * 2.5)));
      }
    } else {
      // (the ground: the painting where no mass is — and, once the camera is off, not where one was)
      m = 1.0 - cards.more.z * mk;
    }
    let w = m * through;
    if (w > 1e-4) {
      // its ink as the rain's own frame reads it, at the card's footprint of this pixel
      let ps = cards.frame.xy + q;
      if (i == n - 1) {
        o.ground = ps;
        o.groundW = w;
      }
      let pix = pixMm * (vz / z0) * (cards.cam[1].w / cards.c0[1].w);
      var wet = 0.0;
      var ins0 = 0.0;
      for (var l = 0; l < 3; l++) {
        if (lvUv(l, ps).x < 0.0) { continue; }
        let ink = inkAtL(l, ps, pix);
        let nCell = pix / lvCell(l);
        let wE = clamp(0.7 * nCell, 0.03, 0.5);
        let ins = mix(smoothstep(0.5 - wE, 0.5 + wE, ink.a + 0.25 * (fibN - 1.0)), clamp(ink.a, 0.0, 1.0), smoothstep(1.0, 3.0, nCell));
        let wl = lvWeight(l, ps);
        o.ink.x += ink.g * ins * wl * w;
        o.ink.y += ink.b * ins * wl * w;
        wet = max(wet, clamp(ink.r, 0.0, 1.0) * ins);
        ins0 = max(ins0, ins);
      }
      o.ink.z += wet * w;
      o.ink.w += ins0 * w;
    }
    through *= 1.0 - m;
    if (through < 1e-3) { break; }
  }
  return o;
}

// A fiber through p that reaches the water mark within a few hundred µm draws water and the fine
// ink along itself (capillary flow in the lumen and along the surface). Trace the fiber both ways
// through the orientation field while the path stays on a mass ridge; returns (dist, fine, wet).
fn fur(p: vec2f, A: vec4f, B: vec4f, massCell: f32, lod: f32) -> vec3f {
  if (A.r / max(massCell, 0.5) < 1.05 || B.b < 0.2) { return vec3f(0.0); }
  // (a fiber-scale effect: level 0 only)
  let lb = lvBox(0);
  if (any(p < lb.xy + 0.5) || any(p > lb.xy + lb.zw - 0.5)) { return vec3f(0.0); }
  // only near the stain: one coarse probe ring
  var near = 0.0;
  for (var k = 0; k < 4; k++) {
    let a = f32(k) * 1.5707963;
    near = max(near, textureSampleLevel(inkTex, samp, (p + vec2f(cos(a), sin(a)) * 0.3 - u.simMin) / u.simSize, 0.0).a);
  }
  if (near <= 0.0) { return vec3f(0.0); }
  let ang0 = 0.5 * atan2(B.g, B.r);
  let stp = 0.016;
  var best = vec3f(0.0);
  for (var sg = 0; sg < 2; sg++) {
    var q = p;
    var dir = vec2f(cos(ang0), sin(ang0)) * select(1.0, -1.0, sg == 1);
    for (var s = 1; s <= 28; s++) {
      q += dir * stp;
      let I2 = textureSampleLevel(inkTex, samp, (q - u.simMin) / u.simSize, 0.0);
      if (I2.a > 0.5) {
        let d = f32(s) * stp;
        // wicking length varies fiber to fiber (lumen open or collapsed, surface fines)
        let L = 0.08 + 0.22 * u01(pcg2(bitcast<vec2u>(vec2i(floor(q / 0.05)))));
        let w = exp(-d / L);
        let v = I2.rgb / max(I2.a, 1e-3);
        if (w > best.x) { best = vec3f(w, w * v.b, w * clamp(v.r, 0.0, 1.0)); }
        break;
      }
      let a2 = textureSampleLevel(paperA, samp, uvOf(q), lod);
      if (a2.r / max(massCell, 0.5) < 0.85) { break; }        // fell off the fiber
      let b2 = textureSampleLevel(paperB, samp, uvOf(q), lod);
      let ang2 = 0.5 * atan2(b2.g, b2.r);
      var d2 = vec2f(cos(ang2), sin(ang2));
      if (dot(d2, dir) < 0.0) { d2 = -d2; }
      if (dot(d2, dir) < 0.85) { break; }                      // a crossing: the fiber is lost
      dir = d2;
    }
  }
  return vec3f(best.x, best.y, best.z);
}

// (INK_DEPTH) the finest level's ink depth at p, sampled as inkAtL samples its ink (and un-premultiplied
// alike): coarse × depth, fine × depth, the wettest it has been
fn inkDepth0(p: vec2f, pixMm: f32) -> vec3f {
  let b = lvBox(0);
  let lod = max(0.0, log2(pixMm / lvCell(0)));
  let cell = lvCell(0) * exp2(lod);
  var acc = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let o = (vec2f(f32(i), f32(j)) - 0.5) * cell * 0.5;
      acc += textureSampleLevel(seaInk, sampC, clamp((p + o - b.xy) / b.zw, vec2f(0.0), vec2f(1.0)), lod);
    }
  }
  acc *= 0.25;
  return acc.rgb / max(acc.a, 1e-3);
}

// two slabs, a over b: reflectance and transmittance of the pair (symmetric slabs)
fn kmPair(a: KM, b: KM) -> KM {
  let den = vec3f(1.0) - a.R * b.R;
  var o: KM;
  o.R = a.R + a.T * a.T * b.R / den;
  o.T = a.T * b.T / den;
  return o;
}

// (INK_DEPTH) the mat of thickness X with two pools of ink, each evenly through the top share d of it: the
// paper's K0, each pool's K (as if through all of X) kC, kF
fn inkStack(K0: vec3f, S: f32, X: f32, kC: vec3f, dC: f32, kF: vec3f, dF: f32) -> KM {
  let d1 = min(dC, dF);
  let d2 = max(dC, dF);
  let deep = select(kC / dC, kF / dF, dF > dC);
  let s1 = km(K0 + kC / dC + kF / dF, S, d1 * X);
  let s2 = km(K0 + deep, S, (d2 - d1) * X);
  let s3 = km(K0, S, (1.0 - d2) * X);
  return kmPair(kmPair(s1, s2), s3);
}

fn hue(a: f32) -> vec3f {
  return 0.5 + 0.5 * cos(6.2831853 * (a + vec3f(0.0, 0.333, 0.667)));
}

// ---------------------------------------------------------------- standing water

fn waterAt(p: vec2f) -> vec4f {
  var best = vec4f(0.0);
  for (var l = 0; l < 3; l++) {
    let uv = lvUv(l, p);
    if (uv.x < 0.0) { continue; }
    let w = waterTexel(l, uv);
    if (w.r > best.r) { best = w; }
  }
  return best;
}

fn waterProbe(p: vec2f) -> f32 {
  var m = 0.0;
  for (var l = 0; l < 3; l++) {
    let uv = lvUv(l, p);
    if (uv.x >= 0.0) { m = max(m, waterProbeTexel(l, uv)); }
  }
  return m;
}

// cell size of the finest level holding water at p (for surface normals)
fn waterCell(p: vec2f) -> f32 {
  for (var l = 0; l < 3; l++) {
    let uv = lvUv(l, p);
    if (uv.x >= 0.0 && waterProbeTexel(l, uv) > 0.0) { return lvCell(l); }
  }
  return lvCell(0);
}

// the key-light factor at p from the beads of every level
fn causAt(p: vec2f) -> f32 {
  var c = 1.0;
  for (var l = 0; l < 3; l++) {
    if (u.lvOn[l] < 1.5) { continue; }
    let uv = lvUv(l, p);
    if (uv.x >= 0.0) { c *= causTexel(l, uv); }
  }
  return c;
}

// height of the water surface above the paper plane (mm); films thinner than the fiber relief
// are wet paper, not a puddle
fn waterH(p: vec2f) -> f32 {
  let d = waterAt(p).r * u.waterMm;
  return select(0.0, d, d > 0.15 * u.hCap);
}

struct WHit { ok: bool, p: vec3f, n: vec3f, };

// first crossing of the ray with the water surface z = waterH(xy), by march + secant
fn waterHit(r: Ray) -> WHit {
  var h: WHit;
  h.ok = false;
  if (u.waterOn < 0.5 || u.waterTop <= 0.0 || r.d.z >= 0.0) { return h; }
  let t0 = (u.waterTop - r.o.z) / r.d.z;
  let t1 = (0.0 - r.o.z) / r.d.z;
  // cheap probes along the segment: no water anywhere near → no march
  var probe = 0.0;
  for (var k = 0; k <= 6; k++) {
    let q = r.o + r.d * mix(t0, t1, f32(k) / 6.0);
    probe = max(probe, waterProbe(q.xy));
  }
  if (probe * u.waterMm <= 0.1 * u.hCap) { return h; }
  let n = 56;
  var tPrev = t0;
  var dPrev = (r.o.z + r.d.z * t0) - waterH((r.o + r.d * t0).xy);
  for (var i = 1; i <= n; i++) {
    let t = mix(t0, t1, f32(i) / f32(n));
    let q = r.o + r.d * t;
    let wh = waterH(q.xy);
    let dz = q.z - wh;
    if (dz <= 0.0) {
      if (wh <= 0.0) { return h; }               // reached the paper first
      var a = tPrev; var b = t; var da = dPrev; var db = dz;
      for (var k = 0; k < 6; k++) {
        let m = a + (b - a) * da / max(da - db, 1e-9);
        let pm = r.o + r.d * m;
        let dm = pm.z - waterH(pm.xy);
        if (dm > 0.0) { a = m; da = dm; } else { b = m; db = dm; }
      }
      let tm = a + (b - a) * da / max(da - db, 1e-9);
      h.p = r.o + r.d * tm;
      let e = 0.6 * waterCell(h.p.xy);
      let hx = waterAt(h.p.xy + vec2f(e, 0.0)).r - waterAt(h.p.xy - vec2f(e, 0.0)).r;
      let hy = waterAt(h.p.xy + vec2f(0.0, e)).r - waterAt(h.p.xy - vec2f(0.0, e)).r;
      h.n = normalize(vec3f(-hx * u.waterMm / (2.0 * e), -hy * u.waterMm / (2.0 * e), 1.0));
      h.ok = true;
      return h;
    }
    tPrev = t;
    dPrev = dz;
  }
  return h;
}

// the studio, as the water sees it: the key is a softbox (a bright soft disc), the room is dim and
// a little brighter overhead
fn env(d: vec3f) -> vec3f {
  let L = normalize(u.keyDir);
  let c = dot(d, L);
  let box = smoothstep(cos(u.envBox * 1.25), cos(u.envBox * 0.8), c);
  let room = u.envRoom * mix(0.35, 1.0, clamp(d.z * 0.5 + 0.5, 0.0, 1.0));
  return u.keyI * u.keyCol * box * u.envGain + vec3f(room);
}

// ---------------------------------------------------------------- 题画诗 (T10)
// A recited line written into the frame's 留白 in Mao's hand (media/calligraphy.ts: its texture over cu.box, rows from
// the top): x the ink laid (the manuscript's own density), y wetness, z the fresh bead at the brush tip, w coverage.
// In ink it is pigment in the fibres like the rain's; in 泥金 it is metal on the surface like the sea's lines.
struct CalliU {
  box: vec4f,   // its rectangle on the sheet: min, size (mm)
  opt: vec4f,   // x on, y 泥金 (> 0.5) or ink, z amount at full density, -
};
@group(0) @binding(25) var<uniform> cu: CalliU;
@group(0) @binding(26) var calliTex: texture_2d<f32>;

fn calliAt(p: vec2f) -> vec4f {
  if (cu.opt.x < 0.5) { return vec4f(0.0); }
  let cv = (p - cu.box.xy) / cu.box.zw;
  if (any(cv < vec2f(0.0)) || any(cv > vec2f(1.0))) { return vec4f(0.0); }
  return textureSampleLevel(calliTex, sampC, vec2f(cv.x, 1.0 - cv.y), 0.0);
}

// ---------------------------------------------------------------- 天 (镜 02–04's sky)
// The storm's sky (storm-sky.ts): a sheet of its own over the sky's directions — yaw × elevation, sky.map.w mm a
// degree — inked by the rain's model in a time-lapse, drawn at each pixel by the direction of its ray: behind what the
// sea draws there (the water hides it wholly near, less far off in its mist, as it hides the cards), and veiled as
// 04's rain closes in.
struct SkyU {
  cam: array<vec4f, 4>,     // the sea's camera now: (pos, tanX), (right, tanY), (up, -), (fwd, -)
  map: vec4f,               // x: on, y: the sheet's corner yaw, z: its corner elevation (deg), w: mm a degree
  box: vec4f,               // its sim's domain on the sheet: min, size (mm)
  opt: vec4f,               // x: its cell (mm); y: the sea's fog distance (m); z: how much of it 04's rain leaves;
                            // w: its mm per mm of the frame at the centre
};
@group(0) @binding(27) var<uniform> sky: SkyU;
@group(0) @binding(28) var skyTex: texture_2d<f32>;   // its sim's ink fields (as inkTex)

// how much of the sky is seen at sheet point p past the water drawn there
fn skySeen(p: vec2f) -> f32 {
  let sv = (p - u.seaBox.xy) / u.seaBox.zw;
  let dims = vec2f(textureDimensions(seaG0));
  let vz = textureLoad(seaG0, vec2i(clamp(vec2f(sv.x, 1.0 - sv.y) * dims, vec2f(0.0), dims - 1.0)), 0).z;
  let fog = sky.opt.y;
  return select(1.0, 1.0 - exp(-max(vz - 0.25 * fog, 0.0) / fog), vz > 0.0);
}

// the sky's ink at sheet point p, × `seen`: (coarse, fine, wetness, inside the mark), as the levels' ink is read
fn skyInk(p: vec2f, pixMm: f32, fibN: f32, seen: f32) -> vec4f {
  let sv = (p - u.seaBox.xy) / u.seaBox.zw;
  let ndc = 2.0 * sv - 1.0;
  let d = normalize(sky.cam[3].xyz + ndc.x * sky.cam[0].w * sky.cam[1].xyz + ndc.y * sky.cam[1].w * sky.cam[2].xyz);
  let dir = vec2f(degrees(atan2(d.z, d.x)), degrees(asin(clamp(d.y, -1.0, 1.0))));
  let q = ((dir - sky.map.yz) * sky.map.w - sky.box.xy) / sky.box.zw;
  let w = seen * sky.opt.z;
  if (w < 1e-4 || any(q < vec2f(0.0)) || any(q > vec2f(1.0))) { return vec4f(0.0); }
  let pix = pixMm * sky.opt.w;
  let lod = max(0.0, log2(pix / sky.opt.x));
  let cell = sky.opt.x * exp2(lod);
  var acc = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let o = (vec2f(f32(i), f32(j)) - 0.5) * cell * 0.5 / sky.box.zw;
      acc += textureSampleLevel(skyTex, sampC, clamp(q + o, vec2f(0.0), vec2f(1.0)), lod);
    }
  }
  acc *= 0.25;
  let ink = vec4f(acc.rgb / max(acc.a, 1e-3), acc.a);
  let nCell = pix / sky.opt.x;
  let wE = clamp(0.7 * nCell, 0.03, 0.5);
  let ins = mix(smoothstep(0.5 - wE, 0.5 + wE, ink.a + 0.25 * (fibN - 1.0)), clamp(ink.a, 0.0, 1.0), smoothstep(1.0, 3.0, nCell));
  return vec4f(ink.g * ins, ink.b * ins, clamp(ink.r, 0.0, 1.0) * ins, ins) * w;
}

// ---------------------------------------------------------------- the sheet

// The sheet seen along ray r — the camera ray, or one refracted into it through standing water
// (`under` = 1: the fibers there are drowned: fully wet, no sheen).
// ---------------------------------------------------------------- 乌金拓: the rubbing
// The lightning turns the frame into its rubbing (the foreshadowing of 207's stone): ink dabbed onto the sheet's top
// from a silk pad, which takes it wherever the sheet stands on the stone; the drawn lines are the grooves the wet
// paper sank into and kept white. 乌金拓: dabbed over and over, an even glossy black with a faint mottle of the dabs;
// 蝉翼拓 (as the flash dies): a few thin layers, gray and translucent.

// the pad's dabs at p (mm): soft discs 7–13 mm across, heavier in the middle, each layer over the last; `layers` of
// them (乌金拓 many, 蝉翼拓 few) → the ink's cover 0–1 and its mottle
fn rubDabs(p: vec2f, seed: f32, layers: f32) -> vec2f {
  let cell = 9.0;
  var acc = 0.0;
  for (var k = 0; k < 3; k++) {
    let off = vec2f(f32(k) * 3.1 + seed * 17.0, f32(k) * 5.3 - seed * 11.0);
    let q = p / cell + off;
    let c = floor(q);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let id = c + vec2f(f32(i), f32(j));
        let h = pcg2(bitcast<vec2u>(vec2i(id)) ^ vec2u(0x51edu + u32(k) * 0x2c1bu, 0x3779u));
        let ctr = id + vec2f(u01(h), u01(pcg(h)));
        let rad = (0.38 + 0.34 * u01(pcg(h ^ 0x68e3u)));
        let d = length(q - ctr) / rad;
        // (the pad's rim pressed a little harder: a faint ring)
        let disc = (1.0 - smoothstep(0.55, 1.0, d)) * (0.75 + 0.25 * smoothstep(0.5, 0.9, d));
        acc += disc * (0.6 + 0.4 * u01(pcg(h ^ 0x1b56u)));
      }
    }
  }
  // the silk's weave and the paper's tooth break each dab into a fine mottle; the layers under them (the whole
  // stone was dabbed before these last ones) leave no gap
  let fine = 0.5 + 0.5 * gnoise(p * 1.7 + vec2f(seed * 31.0, 0.0));
  let cover = 1.0 - exp(-layers * (0.55 + 0.35 * acc) * (0.85 + 0.3 * fine));
  return vec2f(cover, acc * (0.85 + 0.3 * fine));
}

// how much of the drawn lines' ink at p makes a groove the paper sank into (the lines' ink amount → its depth;
// a hairline is too narrow for the stiff wet sheet to follow to the bottom: it comes out gray)
fn rubGroove(amt: f32) -> f32 {
  return smoothstep(0.08, 0.55, 1.0 - exp(-2.5 * amt));
}

fn shadePaper(r: Ray, lod: f32, pixMm: f32, under: f32) -> vec3f {
  let texMm = u.roiSize.x * u.texel.x;
  let hit = march(r, lod);
  let p = hit.xy;
  let uv = uvOf(p);
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let B = textureSampleLevel(paperB, samp, uv, lod);
  let e = max(texMm * exp2(lod), 0.5 * texMm);
  let nSharp = normalAt(p, lod, e);

  // optics of the mat: light diffuses sideways inside the sheet, so the mass that
  // sets reflectance is seen slightly blurred; impurities add brown absorption
  // (plus a broad non-periodic thickness drift so tiles never read as repeats)
  let drift = 1.0 + 0.10 * fbm(p / 11.0 + vec2f(3.7, 1.9), 3);
  let massBlur = textureSampleLevel(paperA, samp, uv, lod + 2.0).r * drift;
  let mass = mix(A.r * drift, massBlur, 0.5);
  // specks sit inside the mat: the fibers above them veil part of their colour
  let sp = speck(p) * (0.55 + 0.45 * exp(-0.4 * A.a));
  var K = u.paperK * u.paperS + sp * vec3f(0.9, 1.25, 1.7);
  // ink in the mat: carbon absorbs (amount per area spread through the sheet's
  // thickness), and water filling the pores cuts scattering — wet paper goes
  // darker and more transparent, then pales again as it dries
  var S = u.paperS;
  // (INK_DEPTH) the two pools: K as if through the whole mat, and the share of the thickness each fills
  var kC = vec3f(0.0);
  var kF = vec3f(0.0);
  var dC = 1.0;
  var dF = 1.0;
  var feltInk = 0.0;
  var cinnabar = 0.0;
  var ochre = 0.0;
  var mist = 0.0;
  var night = 0.0;
  var metal = 0.0;
  var goldness = 0.0;
  var flare = 0.0;
  var hull = 0.0;
  var rockInk = 0.0;
  var rockBlue = 0.0;
  var rockWarm = 0.0;
  var feltWet = 0.0;
  var groove = 0.0;
  var calliWet = 0.0;
  var calliGlint = 0.0;
  if (u.inkOn > 0.5) {
    let massCell = textureSampleLevel(paperA, samp, uv, lod + 2.0).r;
    let fibN = A.r / max(massCell, 0.5);
    // the water mark, contoured below each level's cell size; denser fiber carries it a little
    // further, so the edge follows the fibers you can see
    var coarse = 0.0;
    var fine = 0.0;
    // (under standing water the top fibers are drowned even where the mat below is still dry)
    var wetV = 0.35 * under;
    var inside = 0.0;
    // (INK_DEPTH) coarse and fine ink × their depth (the cards' and the sky's ink, without one, stay at 0)
    var zC = 0.0;
    var zF = 0.0;
    // (入画: the levels are the rain's, seen through the cards; and the sea's ink is only where the front has passed)
    var rev = 1.0;
    var cw = vec4f(0.0);
    // (how much of the painting's sky — the ground card — is seen here; outside 入画 the sky is behind the sea)
    var skyW = -1.0;
    if (cards.on.x > 0.5) {
      let ci = cardsInk(p, pixMm, fibN);
      coarse += ci.ink.x;
      fine += ci.ink.y;
      wetV = max(wetV, ci.ink.z);
      inside = max(inside, ci.ink.w);
      rev = ci.rev;
      if (ci.groundW > 1e-4) { cw = calliAt(ci.ground) * ci.groundW; }
      skyW = ci.groundW;
    } else {
      cw = calliAt(p);
      for (var l = 0; l < 3; l++) {
        if (lvUv(l, p).x < 0.0) { continue; }
        let ink = inkAtL(l, p, pixMm);
        let nCell = pixMm / lvCell(l);
        let wE = clamp(0.7 * nCell, 0.03, 0.5);
        // (a pixel over many cells sees how much of it the mark covers, not the mark's contour)
        let ins = mix(smoothstep(0.5 - wE, 0.5 + wE, ink.a + 0.25 * (fibN - 1.0)), clamp(ink.a, 0.0, 1.0), smoothstep(1.0, 3.0, nCell));
        let wl = lvWeight(l, p);
        coarse += ink.g * ins * wl;
        fine += ink.b * ins * wl;
        if (INK_DEPTH) {
          // (the coarser levels' ink, without a depth, counts as soaked evenly through)
          var dz = 0.5 * ink.gb;
          if (l == 0) { dz = inkDepth0(p, pixMm).rg; }
          zC += dz.x * ins * wl;
          zF += dz.y * ins * wl;
        }
        wetV = max(wetV, clamp(ink.r, 0.0, 1.0) * ins);
        inside = max(inside, ins);
      }
    }
    // 天: the storm's sky — where the spray flies in front of it, the paper's white (留白: the sea's mist channel)
    if (sky.map.x > 0.5) {
      let sk = skyInk(p, pixMm, fibN, select(skyW, skySeen(p), skyW < 0.0));
      let sv = (p - u.seaBox.xy) / u.seaBox.zw;
      let spr = select(0.0, textureSampleLevel(seaPaint, sampC, vec2f(sv.x, 1.0 - sv.y), 0.0).a, all(sv >= vec2f(0.0)) && all(sv <= vec2f(1.0)));
      coarse += sk.x * (1.0 - spr);
      fine += sk.y * (1.0 - spr);
      wetV = max(wetV, sk.z * (1.0 - spr));
      inside = max(inside, sk.w);
    }
    // the sea's water lines: ink laid by the brush, not a stain (no water mark)
    if (u.seaOpt.x > 0.5) {
      let sv = (p - u.seaBox.xy) / u.seaBox.zw;
      if (all(sv >= vec2f(0.0)) && all(sv <= vec2f(1.0))) {
        let si = textureSampleLevel(seaInk, sampC, vec2f(sv.x, 1.0 - sv.y), 0.0) * rev;
        let pt = textureSampleLevel(seaPaint, sampC, vec2f(sv.x, 1.0 - sv.y), 0.0);
        // (镜 10's mist: the water lines under it are left out — 留白; 镜 02–04's spray too, and the clouds behind it)
        mist = pt.a;
        let veil = 1.0 - mist;
        // (镜 10: the lines laid in metal paint on the surface, not ink in the fibres)
        let ink = select(1.0, 0.0, u.dawn.x > 0.5);
        coarse += si.g * veil * ink;
        fine += si.b * veil * ink;
        inside = max(inside, clamp(si.a, 0.0, 1.0) * veil * ink);
        metal = (1.0 - ink) * veil * clamp(5.0 * (u.inkCoarse * si.g + si.b), 0.0, 1.0);
        cinnabar = pt.r;
        ochre = pt.g;
        let pt2 = textureSampleLevel(seaPaint2, sampC, vec2f(sv.x, 1.0 - sv.y), 0.0);
        night = pt2.r;
        goldness = pt2.g;
        flare = pt2.b;
        hull = pt2.a;
        // (镜 10's reef: its planes' ink; its lines are gold only where the sun is on them — its rim against the sky,
        // the edges of its lit planes — and stay silver on its shadowed side)
        let pt3 = textureSampleLevel(seaPaint3, sampC, vec2f(sv.x, 1.0 - sv.y), 0.0);
        // (镜 02–04: the sea's 破墨 wash comes the same way — only where 入画's front has passed, lifted with the lines'
        // ink in the lightning's rubbing)
        rockInk = pt3.r * veil * rev * (1.0 - u.seaOpt.z);
        if (pt3.b > 0.25) {
          // (its lines in metal only where the light is on them; the rest in ink, dark on the dark rock)
          let lit = clamp(si.r / max(si.g, 1e-4), 0.0, 1.0);
          let dark = (1.0 - lit) * (1.0 - ink) * veil;
          coarse += si.g * dark;
          fine += si.b * dark;
          inside = max(inside, clamp(si.a, 0.0, 1.0) * dark);
          metal *= lit;
        }
        if (pt3.b > 0.75) {
          rockBlue = rockInk;
          // (the reef's warm wash where the dawn has come: its own ochre, not the sky's)
          rockWarm = ochre;
          ochre = 0.0;
          // (its planes' strokes are metal too: gold where the sun is on the plane)
          let mc = (1.0 - ink) * veil * pt3.g;
          let lt = (metal + mc * pt3.a) / max(metal + mc, 1e-4);
          metal = max(metal, mc);
          goldness *= lt;
          flare *= lt;
        }
        // the sun's glints: the water lines they fall on are drawn in cinnabar instead of ink — the lit stretch of a
        // line, not a dot: a glint lights its line for some way either side (a crest catches the light along itself);
        // between the lines only the brightest leave a speck
        let gx = 1.5 / max(u.res.x, 1.0);
        var gl = pt.b;
        for (var k = 1; k <= 8; k++) {
          let o = f32(k) * gx;
          gl = max(gl, (1.0 - f32(k) / 9.0) * max(textureSampleLevel(seaPaint, sampC, vec2f(sv.x - o, 1.0 - sv.y), 0.0).b,
            textureSampleLevel(seaPaint, sampC, vec2f(sv.x + o, 1.0 - sv.y), 0.0).b));
        }
        gl = clamp(gl, 0.0, 1.0);
        let line = clamp(2.5 * (u.inkCoarse * si.g + si.b), 0.0, 1.0);
        cinnabar = max(cinnabar, gl * line + 0.3 * smoothstep(0.5, 1.0, pt.b) * (1.0 - line));
        coarse -= gl * si.g * veil * ink;
        fine -= gl * si.b * veil * ink;
        metal *= 1.0 - gl;
      }
    }
    // (the lightning: the drawn lines' grooves before their ink is lifted)
    groove = rubGroove(u.inkCoarse * coarse + fine);
    coarse *= 1.0 - u.seaOpt.z;
    fine *= 1.0 - u.seaOpt.z;
    // the 题画诗: ink taken up by the fibres as the rain's is (mostly the soot, a little of the fine fraction), the
    // paper under it wet for a moment; or 泥金, gold powder in glue on the surface, a pure gold (入画: on the ground card)
    if (cw.w > 0.0) {
      if (cu.opt.y < 0.5) {
        let a = cu.opt.z * cw.x;
        coarse += a;
        fine += 0.25 * a;
        inside = max(inside, cw.w);
        wetV = max(wetV, cw.y);
      } else {
        let g = clamp(1.6 * cu.opt.z * cw.x, 0.0, 1.0);
        metal = max(metal, g);
        goldness = max(goldness, g);
        calliGlint = cw.z;
      }
      calliWet = cw.y;
    }
    // 毛边: water wicks along a fiber that crosses the edge and carries the fine ink out with it
    if (inside < 0.98 && cards.on.x < 0.5) {
      let f = fur(p, A, B, massCell, lod);
      if (INK_DEPTH) { zF += 0.5 * max(f.y - fine, 0.0); }
      fine = max(fine, f.y);
      wetV = max(wetV, f.z);
    }
    // ink sits on the fibers and in the pore water between them: per sim cell the amount is set,
    // within it denser fibers hold more, but thin spots are not clean — the ink filled them too,
    // and soaked through into the felt below (seen through the sheet)
    let amt = u.inkCoarse * coarse + fine;
    // the fibers at the surface catch most: individual fibers read dark against paler gaps
    // through every gradient, instead of a smooth tone under textured glass
    let top = 1.0 - exp(-1.5 * A.a);
    let onFiber = pow(max(fibN, 0.0), 1.6) * (0.55 + 0.45 * top);
    let onMat = 0.75 * onFiber + 0.25;
    if (INK_DEPTH) {
      // each pool evenly through twice its mean depth (at least a skin); what reaches the sheet's back
      // stains the felt
      dC = clamp(2.0 * zC / max(coarse, 1e-6), INK_SKIN, 1.0);
      dF = clamp(2.0 * zF / max(fine, 1e-6), INK_SKIN, 1.0);
      kC = u.inkK * u.inkCoarse * coarse * onMat / max(mass, 0.5);
      kF = u.inkK * fine * onMat / max(mass, 0.5);
      feltInk = u.inkCoarse * coarse * smoothstep(0.7, 1.0, dC) + fine * smoothstep(0.7, 1.0, dF);
    } else {
      K += u.inkK * amt * onMat / max(mass, 0.5);
      feltInk = amt;
    }
    K += OCHRE_K * ochre * (0.75 * onFiber + 0.25) / max(mass, 0.5);
    K += u.inkK * ROCK_INK * rockInk * (0.75 * onFiber + 0.25) / max(mass, 0.5);
    K += OCHRE_K * ROCK_WARM * rockWarm * (0.75 * onFiber + 0.25) / max(mass, 0.5);
    K += NIGHT_K * ROCK_BLUE * rockBlue * (0.75 * onFiber + 0.25) / max(mass, 0.5);
    // 镜 10: the night's wash as a hand lays it — in broad strokes of a flat brush side by side, thicker here and
    // thinner there
    if (night > 0.0) {
      let strokes = 1.0 + 0.08 * gnoise(vec2f(p.x / 260.0, p.y / 8.0) + vec2f(3.3, 1.7));
      let mott = 0.8 + 0.4 * clamp(0.5 + 0.7 * fbm(p / 40.0 + vec2f(-2.2, 6.1), 3), 0.0, 1.0);
      night *= strokes * mott;
    }
    if (u.bloomBox.z > 0.0) {
      let bv = (p - u.bloomBox.xy) / u.bloomBox.zw;
      if (all(bv >= vec2f(0.0)) && all(bv <= vec2f(1.0))) {
        let bl = textureSampleLevel(bloomTex, sampC, bv, 0.0);
        K += (GOLD_K * bl.g + ROSE_K * bl.b) * (1.0 - 0.85 * mist) * (0.75 * onFiber + 0.25) / max(mass, 0.5);
        // the backrun: the dawn's water pushed the night's wash out ahead of it — a little left behind in patches,
        // the rest piled at its edge, a darker frilled line round a paler inside
        let left = 0.004 + 0.02 * max(0.0, fbm(p / 14.0 + vec2f(7.7, -1.9), 3));
        // (a boat keeps its night: a silhouette against the glow)
        night *= 1.0 - clamp(bl.r, -1.5, 1.0) * (1.0 - left) * (1.0 - hull);
      }
    }
    K += NIGHT_K * night * (0.75 * onFiber + 0.25) / max(mass, 0.5);
    // water filling the pores cuts scattering: wet paper goes darker and more transparent
    // (cellulose n ≈ 1.53 against water 1.33 instead of air: index contrast falls ~2.5×, and
    // scattering with roughly its square), and the felt below soaks too and goes gray
    S = S * (1.0 - 0.75 * wetV);
    feltWet = wetV;
  }
  var slab = km(K, S, mass);
  if (INK_DEPTH) { slab = inkStack(K, S, mass, kC, dC, kF, dF); }
  let Rg = vec3f(u.backing) * exp(-u.inkK * 0.35 * feltInk) * (1.0 - 0.35 * feltWet);
  var Rd = slab.R + slab.T * slab.T * Rg / (vec3f(1.0) - slab.R * Rg);
  // 乌金拓: the rubbing's ink film on top — the light passes it twice; where the pad burnished it, it shines
  var rub = 0.0;
  var gloss = 0.0;
  if (u.seaOpt.y > 0.0) {
    let dab = rubDabs(p, u.seaOpt.w, 6.0);
    // the sheet's tooth: what stands highest takes the ink, the pits stay pale (the stone's pores: white specks)
    let tooth = smoothstep(-0.35, 0.25, gnoise(p * 2.3 + vec2f(7.1, u.seaOpt.w * 13.0)));
    let pit = step(0.9985, hash21(p * 2.4 + vec2f(u.seaOpt.w * 97.0, 3.0)));
    let full = dab.x * mix(0.93, 1.0, tooth) * (1.0 - groove) * (1.0 - 0.8 * pit);
    // 乌金拓 at full strength; thinner (蝉翼拓, as the flash dies) it is a gray veil of the same film, its dabs
    // showing only as a faint unevenness
    let veil = clamp(u.seaOpt.y * (1.0 + 0.25 * (1.0 - u.seaOpt.y) * (clamp(dab.y / 3.0, 0.0, 1.0) - 0.5)), 0.0, 1.0);
    rub = veil * full;
    let film = exp(-2.0 * u.inkK * 0.62 * full);
    Rd = mix(Rd, Rd * film + vec3f(0.0035, 0.0038, 0.0046) * full, veil);
    // (乌金拓 浓黑有光: the burnished film's faint sheen, heavier where the dabs piled up)
    gloss = 0.009 * rub * (0.4 + 0.6 * clamp(dab.y / 3.0, 0.0, 1.0)) * (0.75 + 0.25 * tooth);
  }

  // 镜 10: the cinnabar on the sheet's surface, a layer of its own over the paper (Kubelka–Munk's two layers: what
  // it reflects, and what it lets through to the paper and back); its grains settle unevenly in the sheet's tooth.
  // Where it lies, the fibres' sheen and the light from behind are covered.
  var cover = 0.0;
  if (cinnabar > 0.0) {
    let grain = 0.8 + 0.4 * clamp(0.5 + 0.6 * gnoise(p / 0.5) + 0.3 * gnoise(p / 1.4 + vec2f(5.1, -3.3)), 0.0, 1.0);
    let pl = km(CINNABAR_KS * CINNABAR_S, CINNABAR_S, cinnabar * grain * CINNABAR_X);
    Rd = pl.R + pl.T * pl.T * Rd / (vec3f(1.0) - pl.R * Rd);
    cover = 1.0 - dot(pl.T, vec3f(1.0 / 3.0));
  }

  // key light: sharp facet term + light that entered nearby and scattered here
  let e0 = textureSampleLevel(lightE, samp, uv, lod);
  let e1 = textureSampleLevel(lightE1, samp, uv, max(lod - 1.0, 0.0));
  let e2 = textureSampleLevel(lightE2, samp, uv, max(lod - 3.0, 0.0));
  let L = normalize(u.keyDir);
  let flat = max(L.z, 0.0);
  var eKey = u.diffuse.x * e0.r + u.diffuse.y * e1.r + u.diffuse.z * e2.r;
  eKey = mix(eKey, flat, u.diffuse.w * (1.0 - smoothstep(0.0, 0.3, eKey)));  // light leaking under fibers
  // the beads' shadows and the light they focus
  var caus = 1.0;
  if (u.waterOn > 0.5) { caus = causAt(p); }
  eKey *= caus;
  let E = u.keyI * u.keyCol;

  // fiber sheen: cellulose (n≈1.53, F0≈0.044) cylinders → Kajiya–Kay cone along the fiber axis
  let V = -r.d;
  let ang = 0.5 * atan2(B.g, B.r);
  var T = vec3f(cos(ang), sin(ang), 0.0);
  T = normalize(T - nSharp * dot(T, nSharp));
  let tl = dot(T, L);
  let tv = dot(T, V);
  let kk = max(0.0, sqrt(max(0.0, 1.0 - tl * tl)) * sqrt(max(0.0, 1.0 - tv * tv)) - tl * tv);
  let fres = 0.044 + 0.956 * pow(1.0 - max(dot(nSharp, V), 0.0), 5.0);
  let coverage = 1.0 - exp(-2.0 * A.a);
  // under standing water the fibers lose their sheen (no air–cellulose interface on top)
  let spec = u.sheen * fres * pow(kk, 40.0) * B.b * coverage * e0.r * (1.0 - under) * caus;

  // rims of transparent fibers bend light away from the lens
  let rimDark = 1.0 - u.rim * clamp(B.a, 0.0, 1.0);
  let ao = mix(1.0, e1.g, 0.8);
  let fill = u.fillI * ao * (0.6 + 0.4 * nSharp.z);

  // light from behind: transmitted through the clouded sheet (fibers scatter it)
  let tX = mix(A.r, massBlur, 0.7);
  var tSlab = km(K, S, tX);
  if (INK_DEPTH) { tSlab = inkStack(K, S, tX, kC, dC, kF, dF); }
  let trans = tSlab.T * u.backCol * (1.0 - 1.5 * u.rim * clamp(B.a, 0.0, 1.0));

  // 镜 10: the sea's lines in metal paint on the surface — 泥银 before dawn, 泥金 where the dawn's water has come. The
  // powdered metal scatters its own colour back, brighter toward the key light's mirror direction; its larger flakes,
  // tilted every way, glint where one mirrors the key light into the lens (as the light rises, others take over)
  var metalL = vec3f(0.0);
  if (metal > 0.0) {
    // (goldness under 1 away from the sun: a dimmer gold, not a silver)
    let F0 = mix(SILVER_F0 * u.dawn.z, GOLD_F0 * mix(0.55, 1.0, goldness), smoothstep(0.0, 0.3, goldness));
    let H = normalize(L + V);
    let lobe = exp(-pow(acos(clamp(dot(nSharp, H), -1.0, 1.0)) / 0.5, 2.0));
    let fc = floor(p / 0.35);
    let hf = hash22(fc + vec2f(3.7, 11.1));
    let tl2 = 0.5 * sqrt(hf.x);
    let az = 6.2831853 * hf.y;
    let nf = vec3f(sin(tl2) * cos(az), sin(tl2) * sin(az), cos(tl2));
    let big = step(0.82, hash21(fc + vec2f(-5.3, 2.9)));
    let glint = big * pow(max(dot(nf, H), 0.0), 900.0);
    metalL = metal * F0 * (E * (0.6 * eKey + (0.25 * lobe + u.dawn.y * glint) * flat) + vec3f(0.55 * fill)) * (1.0 + 2.5 * flare);
    // (the 题画诗's fresh gold at the brush tip, still wet with its glue, shines)
    metalL += metal * F0 * E * flat * 1.5 * calliGlint;
  }
  let bare = 1.0 - metal;
  // the 题画诗 while wet: a film of water over the stroke, following the fibres' relief a little — the studio in it,
  // by Fresnel, as in the rain's standing water
  var film = vec3f(0.0);
  if (calliWet > 0.0) {
    let nF = normalize(mix(vec3f(0.0, 0.0, 1.0), nSharp, 0.45));
    film = calliWet * fresnelSchlick(dot(nF, V), u.ior) * env(reflect(r.d, nF));
  }
  var col = ((Rd * (E * eKey + vec3f(fill)) + E * (spec * (1.0 - cover) + gloss * flat)) * rimDark + trans * (1.0 - rub) * (1.0 - cover)) * bare + metalL + film;
  if (INK_DEPTH) {
    // the face's own reflection: light that never enters the mat — glue and cellulose, n ≈ 1.5, rough at the
    // fibre scale (GGX, α 0.5): ~2% of a white's with the key at 35°, every wavelength alike. On bare paper
    // it is lost in the white; on the blackest ink it is what is seen, the fibres' glints with it. (Under
    // standing water there is no such face: the water's own is drawn by shadeScene.)
    let H = normalize(L + V);
    let nh = max(dot(nSharp, H), 0.0);
    let a2 = INK_FACE_A * INK_FACE_A;
    let D = a2 / (3.14159265 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    let F = 0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    let face = INK_FACE_K * min(3.14159265 * D * F / (4.0 * max(dot(nSharp, L), 0.1) * max(dot(nSharp, V), 0.1)), 0.2);
    col += (face * E * eKey + 0.04 * vec3f(fill)) * (1.0 - under) * rimDark;
  }
  return col;
}

fn debugView(r: Ray, lod: f32, pixMm: f32) -> vec3f {
  let texMm = u.roiSize.x * u.texel.x;
  let hit = march(r, lod);
  let p = hit.xy;
  let uv = uvOf(p);
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let B = textureSampleLevel(paperB, samp, uv, lod);
  let e = max(texMm * exp2(lod), 0.5 * texMm);
  let nSharp = normalAt(p, lod, e);
  {
    var c = vec3f(0.0);
    if (u.view < 1.5) { c = vec3f(A.r / 8.0); }
    else if (u.view < 2.5) { c = vec3f(surf(p, lod) / u.hCap); }
    else if (u.view < 3.5) { c = hue(atan2(B.g, B.r) / 6.2831853) * B.b; }
    else if (u.view < 4.5) { c = vec3f(B.a, A.a / 3.0, speck(p)); }
    else if (u.view < 5.5) { c = nSharp * 0.5 + 0.5; }
    else if (u.view > 7.5) {
      // fur debug: water mark (gray), fur reach (red), fiber ridge candidates (green)
      let I = inkAt(p, pixMm);
      let massCell = textureSampleLevel(paperA, samp, uv, lod + 2.0).r;
      let f = fur(p, A, B, massCell, lod);
      let ridge = select(0.0, 0.3, A.r / max(massCell, 0.5) >= 1.05 && B.b >= 0.2);
      c = vec3f(0.35 * I.a) + vec3f(f.x, ridge * (1.0 - I.a), 0.0);
    }
    else if (u.view > 6.5) {
      let I = inkAt(p, pixMm);
      c = vec3f(I.r * 0.5, I.g * 2.0, I.b * 10.0) * I.a + vec3f(0.0, 0.0, 0.08) * (1.0 - I.a);
    }
    else { c = vec3f(textureSampleLevel(lightE, samp, uv, lod).r, textureSampleLevel(lightE1, samp, uv, 0.0).r, textureSampleLevel(lightE2, samp, uv, 0.0).r); }
    return srgb_to_linear(clamp(c, vec3f(0.0), vec3f(1.0)));
  }

}

// the sheet and the beads standing on it, along ray r
fn shadeScene(r: Ray, lod: f32, pixMm: f32) -> vec3f {
  let w = waterHit(r);
  if (!w.ok) { return shadePaper(r, lod, pixMm, 0.0); }
  // a puddle / bead: Fresnel reflection of the studio (or of the sheet around it) over the sheet seen
  // through the water, which the ink in it tints by Beer–Lambert along the refracted path
  let F = fresnelSchlick(dot(w.n, -r.d), u.ior);
  let rdir = reflect(r.d, w.n);
  var refl = env(rdir);
  if (rdir.z < 0.0) { refl = shadePaper(Ray(w.p, rdir), lod, pixMm, 0.0); }
  let rd = refract(r.d, w.n, 1.0 / u.ior);
  var through = vec3f(0.0);
  if (dot(rd, rd) > 0.0) {
    let paperCol = shadePaper(Ray(w.p, rd), lod, pixMm, 1.0);
    let path = w.p.z / max(-rd.z, 0.05);                       // mm of water travelled
    let wa = waterAt(w.p.xy);
    let cInk = (u.inkCoarse * wa.g + wa.b) / max(wa.r, 1e-4);   // ink per water unit
    through = paperCol * exp(-u.inkK * cInk * path / u.waterMm);
  }
  return F * refl + (1.0 - F) * through;
}

// ---------------------------------------------------------------- a falling drop
// An ellipsoid (a drop at terminal speed is a little flattened, and rings slowly in slow motion).
// A ball lens: the sheet appears in it upside down and shrunk, the studio and the paper around
// it are reflected, and light caught inside bounces until it can leave.

fn dropT(o: vec3f, d: vec3f, far: bool) -> vec2f {
  let s = vec3f(u.dropA, u.dropA, u.dropCv);
  let oo = (o - u.dropC) / s;
  let dd = d / s;
  let A = dot(dd, dd);
  let B = dot(oo, dd);
  let C = dot(oo, oo) - 1.0;
  let disc = B * B - A * C;
  if (disc < 0.0) { return vec2f(0.0, 0.0); }
  let sq = sqrt(disc);
  let t = select((-B - sq) / A, (-B + sq) / A, far);
  return vec2f(t, select(0.0, 1.0, t > 0.0));
}

fn dropN(p: vec3f) -> vec3f {
  let s = vec3f(u.dropA, u.dropA, u.dropCv);
  return normalize((p - u.dropC) / (s * s));
}

fn shadeDrop(r: Ray, lod: f32, pixMm: f32) -> vec3f {
  let h = dropT(r.o, r.d, false);
  let p = r.o + r.d * h.x;
  // (striking the sheet it sinks into it: nothing of it below the paper)
  if (h.y < 0.5 || p.z < 0.0) { return shadeScene(r, lod, pixMm); }
  let n = dropN(p);
  let F = fresnelSchlick(dot(n, -r.d), u.ior);
  let rdir = reflect(r.d, n);
  var col = F * select(env(rdir), shadePaper(Ray(p, rdir), lod, pixMm, 0.0), rdir.z < 0.0);
  var T = 1.0 - F;
  var d1 = refract(r.d, n, 1.0 / u.ior);
  var q = p;
  var path = 0.0;
  for (var b = 0; b < 4; b++) {
    let ex = dropT(q + d1 * 1e-5, d1, true);
    var pe = q + d1 * ex.x;
    if (pe.z < 0.0) {
      // it reaches the wetted sheet under the drop first
      let tz = q.z / max(-d1.z, 1e-4);
      path += tz;
      col += T * exp(-u.inkK * u.dropConc * path / u.waterMm) * shadePaper(Ray(q + d1 * tz, d1), lod, pixMm, 1.0);
      break;
    }
    path += ex.x;
    let ne = dropN(pe);
    let d2 = refract(d1, -ne, u.ior);
    let absorb = exp(-u.inkK * u.dropConc * path / u.waterMm);
    if (dot(d2, d2) > 1e-8) {
      let Fo = fresnelSchlick(dot(d2, ne), u.ior);
      // the sheet seen through the ball: rays cross at its focus (≈ 2R from the centre) and
      // spread again, so one pixel covers |D − f|/f of its footprint down there
      let D = length(u.dropC - (pe + d2 * (pe.z / max(-d2.z, 1e-3))));
      let f = 2.0 * max(u.dropA, u.dropCv);
      let pm = pixMm * max(abs(D - f) / f, 0.25);
      let lodT = max(0.0, log2(pm / (u.roiSize.x * u.texel.x)));
      let beyond = select(env(d2), shadeScene(Ray(pe, d2), lodT, pm), d2.z < 0.0);
      col += T * (1.0 - Fo) * absorb * beyond;
      T *= Fo;                    // the rest reflects inside and goes round again
      if (T < 0.01) { break; }
    }
    d1 = reflect(d1, -ne);
    q = pe;
  }
  return col;
}

// ---------------------------------------------------------------- the splash's spray
// Droplets of 10–70 µm thrown off the sheet's edge: tiny ball lenses — the studio and the sheet
// reflected, and the world behind seen through them upside down (their inner reflections are lost
// at this size).

fn sphereT(r: Ray, c: vec3f, rad: f32) -> f32 {
  let oc = r.o - c;
  let a = dot(r.d, r.d);
  let b = dot(oc, r.d);
  let disc = b * b - a * (dot(oc, oc) - rad * rad);
  if (disc < 0.0) { return -1.0; }
  return (-b - sqrt(disc)) / a;
}

fn shadeSpray(r: Ray, s: vec4f, t: f32, lod: f32, pixMm: f32) -> vec3f {
  let rd = normalize(r.d);
  let p = r.o + r.d * t;
  let n = normalize(p - s.xyz);
  let F = fresnelSchlick(dot(n, -rd), u.ior);
  let rdir = reflect(rd, n);
  var col = F * select(env(rdir), shadePaper(Ray(p, rdir), lod + 2.0, pixMm * 4.0, 0.0), rdir.z < 0.0);
  let d1 = refract(rd, n, 1.0 / u.ior);
  let chord = -2.0 * dot(p - s.xyz, d1);
  let pe = p + d1 * chord;
  let ne = normalize(pe - s.xyz);
  let d2 = refract(d1, -ne, u.ior);
  if (dot(d2, d2) > 1e-8) {
    let Fo = fresnelSchlick(dot(d2, ne), u.ior);
    let absorb = exp(-u.inkK * u.dropConc * chord / u.waterMm);
    let beyond = select(env(d2), shadeScene(Ray(pe, d2), lod + 3.0, pixMm * 8.0), d2.z < 0.0);
    col += (1.0 - F) * (1.0 - Fo) * absorb * beyond;
  }
  return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let pix = in.pos.xy + u.jitter;
  let r = cameraRay(pix, 1.0);
  // pinhole footprint of one pixel on the paper plane → mip level
  let r0 = cameraRay(pix, 0.0);
  let tPlane = -r0.o.z / r0.d.z;
  let dist = tPlane * length(r0.d);
  let pixMm = dist * (u.sensorW / u.res.x) / u.imgDist / max(abs(r0.d.z), 0.05);
  let texMm = u.roiSize.x * u.texel.x;
  let lod = max(0.0, log2(pixMm / texMm));

  if (INK_DEPTH && u.view > 13.5) {
    // the ink's depth (where the camera ray meets the paper plane): white on the face, black evenly through
    let q = r.o + r.d * (-r.o.z / r.d.z);
    let I = inkAt(q.xy, pixMm);
    let z = inkDepth0(q.xy, pixMm);
    let a = 2.2 * I.g + I.b;
    let d = clamp(2.0 * (2.2 * z.r + z.g) / max(a, 1e-6), 0.0, 1.0);
    return vec4f(srgb_to_linear(vec3f(select(0.85, 1.0 - d, a > 0.01))), 1.0);
  }
  if (u.view > 10.5) {
    // the finest level's ink fields where the camera ray meets the paper plane: coarse (11), fine (12),
    // wetness (13) — gray, scaled to read in a rain's dots
    let q = r.o + r.d * (-r.o.z / r.d.z);
    let I = inkAt(q.xy, pixMm);
    let v = select(select(0.5 * I.r, 10.0 * I.b, u.view < 12.5), 2.0 * I.g, u.view < 11.5) * I.a;
    return vec4f(srgb_to_linear(vec3f(clamp(1.0 - v, 0.0, 1.0))), 1.0);
  }
  if (u.view > 9.5) {
    // caustic debug: the factor on the key light where the camera ray meets the paper plane (0.5 = open)
    let q = r.o + r.d * (-r.o.z / r.d.z);
    return vec4f(vec3f(0.5 * causAt(q.xy)), 1.0);
  }
  if (u.view > 8.5) {
    // water debug: surface normal (rgb), black where the ray misses the water
    let w = waterHit(r);
    return vec4f(select(vec3f(0.0), w.n * 0.5 + 0.5, w.ok), 1.0);
  }
  if (u.view > 0.5) { return vec4f(debugView(r, lod, pixMm), 1.0); }

  var col: vec3f;
  var tS = 1e30;
  var iS = -1;
  for (var i = 0; i < i32(u.sprayN); i++) {
    let t = sphereT(r, u.spray[i].xyz, u.spray[i].w);
    if (t > 0.0 && t < tS) { tS = t; iS = i; }
  }
  var tD = 1e30;
  if (u.dropOn > 0.5) {
    let h = dropT(r.o, r.d, false);
    if (h.y > 0.5 && (r.o + r.d * h.x).z >= 0.0) { tD = h.x; }
  }
  if (iS >= 0 && tS < tD) {
    col = shadeSpray(r, u.spray[iS], tS, lod, pixMm);
  } else if (u.dropOn > 0.5) {
    col = shadeDrop(r, lod, pixMm);
  } else {
    col = shadeScene(r, lod, pixMm);
  }
  col *= u.exposure;
  return vec4f(col, 1.0);
}
