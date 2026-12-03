// The things that fly (films/busuanzi-yongmei/src/flights.ts; films/busuanzi-yongmei/docs/paint/flights.md): snow and petals drawn as brush marks into
// a layer at the screen's pixels, which painting.wgsl lays over every card — its channels are pigment amounts, not
// light: r 淡墨 in the paper (a reflection's strokes), g 蛤粉 on the face, b 墨 drawn over the white, a 胭脂 over it.
// Marks add (more powder where two overlap); the light, the paper and the night are the compositor's.
//
// Each mark is a tile of the 弹粉 atlas (films/busuanzi-yongmei/src/paintings/tanfen.ts: drops of 蛤粉 and painted petals, baked), placed where
// the camera sees it (stage.ts: the cards' projection) and drawn in the brush's terms:
//   fast   a dry-brush streak along its own motion (not the camera's), its hairs from the brush relief measured on
//          邹复雷《春消息图》 (packages/engine/assets/brush/relief.bin): the streak carries a share of the mark's powder, so a long one
//          is thin and broken (飞白) and a slowing one gathers back into its dot
//   near   洇: the drop spreads into a wet blot of the same powder (tanfen's 洇 row), thinner as it spreads
//   small  below a pixel the mark's powder lands in the pixels it covers (energy kept: no sparkle, no popping)
// The snow is made here, from hashes: octaves of a lattice of cells in the world, each octave's cell twice the last
// one's, moving with the mean wind (a table from the host, per octave scaled with it) and through eddies (curl of a
// noise, bounded); the two octaves at the camera's scale (its focus distance) are drawn, crossfading by count (a
// flake appears or goes at its own threshold) — so the snow's density on the screen does not change with the
// camera's scale, and a push through it passes only a few flakes a second (rule 9). Each flake keeps its own clock
// (the restart's wave).
#include "common/noise.wgsl"

struct G {
  res: vec2f, pixMm: f32, aPx: f32,            // target px; screen mm a pixel; focal length (px)
  ox: f32, oy: f32, ax: f32, ay: f32,          // px of the lens axis (view and jitter in); the lens shift
  eye: vec3f, focus: f32,                      // camera (m); the distance it frames at (m)
  tauNow: f32, tauThen: f32, amount: f32, density: f32,   // snow clock now and an exposure ago; amount; cells filled
  wave: vec4f,                                 // restart: its world point, its speed (m/s; 0: none)
  waveFrom: f32, waveEase: f32, size: f32, sigma: f32,     // the clock it starts from; flake ease; flake/cell; cell/focus
  farK: f32, nearK: f32, yinNear: f32, yinFar: f32,        // snow drawn to farK·focus, from nearK·focus; 洇 full / none
  eddyA: f32, eddyL: f32, eddyW: f32, clumpL: f32,         // eddies: amplitude, scale (× F_k), rate; clumps' scale
  windDt: f32, windN: f32, seed: f32, fMax: f32,           // wind table step (s) and length; seed; streak share max
  roll: f32, time: f32, nClear: f32, dropShare: f32,       // camera roll (rad); film time; clear ellipses; drops
  exposure: f32, petalStreak: f32, nMarks: f32, clumpLo: f32,   // ...; the share of the cells kept in the voids
  oct: array<vec4f, 2>,                        // per octave: k, weight, cell (m), F_k (m)
  box0: array<vec4i, 2>,                       // per octave: its first cell (lattice frame)
  box1: array<vec4u, 2>,                       // per octave: nx, ny, nz, its first instance
  clear: array<vec4f, 4>,                      // screen ellipses kept clear (px): centre, radii
  fam: array<vec4f, 5>,                        // per family: level (0 dian, 1 ban), row, tile / mark size, mark / tile area
  atlas: vec4f,                                // dian cols, rows; ban cols, rows
  rainP: vec4f,                                // the rain: how far it has gone (focus distances), amount
  rainQ: vec4f,                                // ... an exposure ago; cells filled
  rainA: vec4f,                                // cell / focus, a streak's width at the focus (px), far, near (× focus)
  rainB: vec4f,                                // 淡墨, 蛤粉 a streak lays; the curtains' scale (× focus), their contrast
  rainC: vec4f,                                // the curtains' drift (focus distances), seed
  rainD: vec4f,                                // the brush (px), the share of its hairs inked; 傅抱石's rain (0 … 1)
  rainE: vec4f,                                // a streak's slant varied (rad, ±); held back (0 … 1: beads); the storm's variety (0 … 1), its gusts' clock (s)
  rainF: vec4f,                                // a ring: the rings' clock (s), how long one lasts (s), its ink, how many show
  rainOct: array<vec4f, 2>,                    // per octave: k, weight, cell (m), F_k (m)
  rainBox0: array<vec4i, 2>,                   // per octave: its first cell
  rainBox1: array<vec4u, 2>,                   // per octave: nx, ny, nz, its first instance
  ringAt: vec4f,                               // the rings on the water: round where (m; y the water), how far (m)
  ringK: vec4f,                                // a source's cell (m), how often it rings (s), -, how wide a ring spreads (× cell)
  ringN: vec4u,                                // cells across, its first cell (x, z: i32)
  rainClear: vec4f,                            // the title's paper, the rain kept off it (px): centre, radii (0: none)
  snowB: vec4f,                                // the storm's snow: its curtains' direction in the world, their stretch, how much (0 … 1)
  snowC: vec4f,                                // ...: the share of flakes let come near (large, 洇), its streak share, how drawn out (×), the curtains' depth (×)
  bloomP: vec4f,                               // 她's 胭脂 run into the paper: where it starts (world m), how much (0: none)
  bloomR: vec4f,                               // ...: how far it has run (frame heights), its seed; how far the morning has come through it; unused
};

struct Mark {
  p: vec4f,   // world position (m), size (m)
  v: vec4f,   // world velocity (m/s), family
  n: vec4f,   // plate normal, seed
  a: vec4f,   // in-plane axis (the petal's length), amount
  r: vec4f,   // reflection: water's height (m), strength (0: none), cup, defocus scale
};

@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<storage, read> wind: array<vec4f>;
@group(0) @binding(2) var<storage, read> marks: array<Mark>;
@group(0) @binding(3) var dian: texture_2d<f32>;
@group(0) @binding(4) var ban: texture_2d<f32>;
@group(0) @binding(5) var relief: texture_2d<f32>;
@group(0) @binding(6) var sampC: sampler;
@group(0) @binding(7) var sampR: sampler;

const TILE = 128.0;
const FAM_DOT = 0u;
const FAM_DROP = 1u;
const FAM_BLOT = 2u;
const FAM_PETAL = 3u;
const FAM_RED = 4u;
// a leaf (the year in the wind): painted here from its shape, no tile — its 蛤粉 and 墨 / 胭脂 in the layer's top half,
// its 花青, 赭石, 藤黄 in the bottom half (flights.ts: the layer is two frames tall)
const FAM_LEAF = 5u;
// a petal's 圈: the gain on its ink (the atlas's line is 淡 beside the sheet's flowers once seen through a mip) and
// the most it may reach, in tile means (a line ~3.5 % of its tile: 1 / 0.035 ≈ 29 × the mean is the line's own)
const RIM_GAIN = 3.0;
const RIM_CAP = 160.0;
// the pale wash on a petal's shadowed half, in tile means of its ink (~10 % absorbance at most)
const WASH = 25.0;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) c: vec4f,   // head (px), rotation (cos, sin) for a drop
  @location(1) @interpolate(flat) ab: vec4f,  // petal: A, B (px, the tile's half extents along its axis / across)
  @location(2) @interpolate(flat) cs: vec4f,  // petal: cup C (px); the streak: head → tail (px)
  @location(3) @interpolate(flat) k: vec4f,   // family, variant, amount, 洇 (0 … 1)
  @location(4) @interpolate(flat) m: vec4f,   // size (px, the mark across), streak share, hair seed, reflection strength
  @location(5) @interpolate(flat) bend: f32,  // the streak's sag off its chord at the middle (px; + toward e2)
  @location(6) @interpolate(flat) sn: vec4f,  // the snow's: its tail wet (0 a dry brush's hairs … 1 one soft wisp), its head drawn out (×)
};

// ------------------------------------------------------------------------------------------------ projection

// world → target px (y down) and the distance in front of the camera; as stage.ts Card.onScreen, then turned about
// the frame's centre by the camera's roll (+ counter-clockwise, as painting.wgsl turns the paper)
fn project(X: vec3f) -> vec3f {
  let D = g.eye.z - X.z;
  let q = (X.xy - g.eye.xy) / max(D, 1e-6) - vec2f(g.ax, g.ay);
  let s = vec2f(g.ox + g.aPx * q.x, g.oy - g.aPx * q.y) - 0.5 * g.res;
  let cr = cos(g.roll);
  let sr = sin(g.roll);
  return vec3f(0.5 * g.res + vec2f(cr * s.x + sr * s.y, cr * s.y - sr * s.x), D);
}
fn clipOf(px: vec2f) -> vec4f {
  return vec4f(px.x / g.res.x * 2.0 - 1.0, 1.0 - px.y / g.res.y * 2.0, 0.0, 1.0);
}
const NOWHERE = vec4f(4.0, 4.0, 4.0, 1.0);

// a quad round a mark: from the head back along its streak s, R px round both
fn corner(vi: u32, head: vec2f, s: vec2f, R: f32) -> vec2f {
  let L = length(s);
  let e1 = select(vec2f(1.0, 0.0), s / L, L > 1e-3);
  let e2 = vec2f(-e1.y, e1.x);
  let cx = array<f32, 6>(0.0, 1.0, 1.0, 0.0, 1.0, 0.0);
  let cy = array<f32, 6>(0.0, 0.0, 1.0, 0.0, 1.0, 1.0);
  let along = mix(-R, L + R, cx[vi]);
  let across = mix(-R, R, cy[vi]);
  return head + e1 * along + e2 * across;
}

// ------------------------------------------------------------------------------------------------ the wind

// the mean wind's displacement (in focus distances) at clock τ: the host's table, read linearly, held past its ends
// with its last speed
fn windAt(tau: f32) -> vec3f {
  let n = i32(g.windN);
  let x = max(tau, 0.0) / g.windDt;
  let i = min(i32(floor(x)), n - 2);
  let f = x - f32(i);
  return mix(wind[i].xyz, wind[i + 1].xyz, f);
}

// eddies: the curl of a noise (in the picture's plane) — one coherent field, its scale and amplitude the octave's
fn eddy(X: vec3f, tau: f32, Fk: f32) -> vec3f {
  let L = g.eddyL * Fk;
  let q = vec3f(X.x / L, X.y / L, X.z / L * 0.5 + tau * g.eddyW);
  let e = 0.15;
  let dx = vnoise3(q + vec3f(e, 0.0, 0.0)) - vnoise3(q - vec3f(e, 0.0, 0.0));
  let dy = vnoise3(q + vec3f(0.0, e, 0.0)) - vnoise3(q - vec3f(0.0, e, 0.0));
  return g.eddyA * Fk * vec3f(dy, -dx, 0.0) / (2.0 * e);
}

// a flake's own clock: held at the restart's clock until the wave from its point reaches it, then easing in
fn flakeClock(tauG: f32, X: vec3f) -> f32 {
  // (before the stop, the film's clock: the hold and the wave come only once the clock has reached `from` — taken as
  // a hold from the start, every flake stood where it would stop, and the snow before 冰 did not fly)
  if (g.wave.w <= 0.0 || tauG <= g.waveFrom) { return tauG; }
  let d = length(X - g.wave.xyz) / g.wave.w;
  let x = tauG - g.waveFrom - d;
  let e = max(g.waveEase, 1e-3);
  let run = select(select(x - 0.5 * e, x * x / (2.0 * e), x < e), 0.0, x <= 0.0);
  return g.waveFrom + run;
}

// ------------------------------------------------------------------------------------------------ the atlas

fn famOf(f: u32) -> vec4f { return g.fam[min(f, 4u)]; }

// a tile's (fen, fine) at uv in it ([0, 1]², outside: none) at mip lod
fn tile(f: u32, v: u32, uv: vec2f, lod: f32) -> vec2f {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec2f(0.0); }
  let F = famOf(f);
  let l = min(lod, 6.5);
  if (F.x < 0.5) {
    let a = (vec2f(f32(v % 8u), F.y) + uv) / g.atlas.xy;
    return textureSampleLevel(dian, sampC, a, l).gb;
  }
  let a = (vec2f(f32(v % 8u), F.y) + uv) / g.atlas.zw;
  return textureSampleLevel(ban, sampC, a, l).gb;
}
// a tile's mean (fen, fine): its texel at mip 7, a tile being 128 cells
fn tileMean(f: u32, v: u32) -> vec2f {
  let F = famOf(f);
  let at = vec2i(i32(v % 8u), i32(F.y));
  if (F.x < 0.5) { return textureLoad(dian, at, 7).gb; }
  return textureLoad(ban, at, 7).gb;
}
// ------------------------------------------------------------------------------------------------ a white petal

// A white petal is painted as the bridge's plum is (白云 on its side, one dab of 蛤粉 the petal's shape; 白描 in 淡墨
// after): a plum petal — round and broad at its edge, narrowing to a short claw, about as wide as long — its powder
// thick and even in the middle and thin in a band round it, where the brush's hairs part (侧锋 strokes fanning out
// from the claw, wandering, finer hairs in them: some carry the white out to the edge, the paper and the water show
// between them), the powder's grain; one long side laid into damp paper — the white feathered out past its edge,
// thinning into the damp as far as the water went (wandering), a faint tide line there — the other on dry paper,
// crisp, a hair ragged, a hair of powder gathered at the edge where the brush stopped; a line of 淡墨 along part of
// the edge (most of the dry side, broken once, the white spilling past it here and there; a stub at the claw on the
// wet side), not a ring; a touch of 胭脂 at the claw. All of it made here from the shape and noise in the petal's own
// coordinates, so it holds however large it comes on the screen (悬's petal is a fifth of the frame): each finer
// layer comes in only once it spans a few pixels.
// Coordinates: petal lengths from its middle, x along it (the claw at −0.5, the edge's top at +0.5), y across.

/** the line's ink at full width (墨 over the white: 淡墨) */
const P_LINE = 0.18;
/** the line's width over the petal's length */
const P_LINE_W = 1.0 / 36.0;
/** the thin band round the middle (petal lengths in from the edge, ±25 % along it) */
const P_BAND = 0.2;

// signed distance (petal lengths) to petal v's outline: a round cone — the claw's small circle and the edge's big
// one — leaned a little, its edge waved, nicked at the top on some
fn petalSd(p0: vec2f, v: u32, form: f32) -> f32 {
  let h0 = pcg(v * 7919u + 101u);
  let wr = 0.9 + 0.18 * u01(h0) - 0.1 * form;
  let lean = 0.14 * (u01(pcg(h0 + 1u)) - 0.5);
  // (drawn out (form): the plum petal's notch at its top plain to see, a little off its middle)
  let nick = max(select(0.0, 0.035 + 0.03 * u01(pcg(h0 + 2u)), (v % 4u) == 3u), 0.075 * form);
  let r1 = 0.11;
  let r2 = 0.45 * wr;
  let x1 = -0.5 + r1;
  let x2 = 0.5 - r2;
  let hh = x2 - x1;
  let y = p0.y - lean * (p0.x + 0.5);
  let q = vec2f(abs(y), p0.x - x1);
  let b = (r1 - r2) / hh;
  let a = sqrt(max(1.0 - b * b, 1e-4));
  let k = dot(q, vec2f(-b, a));
  var d: f32;
  if (k < 0.0) { d = length(q) - r1; }
  else if (k > a * hh) { d = length(q - vec2f(0.0, hh)) - r2; }
  else { d = dot(q, vec2f(a, b)) - r1; }
  // the broad edge: a faint wave, and on some a nick at its top
  let th = atan2(y, p0.x - x2);
  let outer = smoothstep(x2 - 0.2, x2 + 0.1, p0.x);
  let yn = y - 0.05 * form;
  d += outer * ((0.007 + 0.008 * form) * sin(5.0 * th + 6.2831853 * u01(pcg(h0 + 3u))) + nick * exp(-(yn * yn) / (0.004 + 0.003 * form)));
  return d;
}

// the sr units (half tiles) a pixel spans at most, for the plate's A, B (px)
fn petalSt(A: vec2f, B: vec2f) -> f32 {
  let An = A / max(length(A), 1e-4);
  let Ap = vec2f(-An.y, An.x);
  let bp = dot(B, Ap);
  let bpU = select(bp, sign(bp + 1e-6) * 0.6, abs(bp) < 0.6);
  let Bu = B + Ap * (bpU - bp);
  let det = A.x * Bu.y - A.y * Bu.x;
  return max(length(vec2f(Bu.y, -A.y) / det), length(vec2f(-Bu.x, A.x) / det));
}

// how much of a noise of fq cycles a petal length shows at pxL petal lengths a pixel: all of it while a cycle spans
// 6 px or more, none under 2
fn octOf(fq: f32, pxL: f32) -> f32 { return smoothstep(0.5, 0.17, fq * pxL); }

// a white petal at tile uv q (petalUv's): its 蛤粉 (over the tile's mean density), its 墨 over the white (the line, a
// breath of wash), its 胭脂; pxL the petal lengths a pixel spans; sz its size as on a 1080-line frame (its line comes
// in from ~5 px); soft its defocus (0 … 1: 洇, near the lens — the edge spread, the detail gone, the line lost); shade
// how far its seen face is turned from the light (0 … 1: greyer)
// form (0 … 1): the petal drawn out — up to a half its shape (its notch, no white feathered out past its edge, its
// line and veins of 淡墨 plain: seen big over the dusk water, a petal and not a pale disc); past a half the storm's
// petal against the black: its edge thin (the dark through it: on the black the full powder read as a glow, the petal
// as a lit egg), its powder laid flat, its line of 淡墨 all round, a pale 胭脂 through it — painted, not lit
fn whitePetal(q: vec2f, v: u32, tz: f32, pxL: f32, sz: f32, soft: f32, shade: f32, form0: f32) -> vec3f {
  let form = min(1.0, 2.0 * form0);
  let thin = max(0.0, 2.0 * form0 - 1.0);
  let p = vec2f(2.0 * q.y - 1.0, 2.0 * q.x - 1.0) * (0.5 * tz);
  let h0 = pcg(v * 7919u + 101u);
  let o = 64.0 * vec2f(u01(pcg(h0 + 31u)), u01(pcg(h0 + 32u)));
  let aa = max(pxL, 0.004);
  let det = 1.0 - soft;
  let d0 = petalSd(p, v, form);
  // the wet side (one long side, its own), not at the claw (where the brush came down on dry paper)
  let side = select(-1.0, 1.0, u01(pcg(h0 + 9u)) > 0.5);
  let wet = smoothstep(-0.08, 0.22, side * p.y) * smoothstep(-0.5, -0.28, p.x) * (1.0 - form);
  // (slow wandering: how far the water went, how much the edge feathered, how far in the thin band reaches)
  let nb = 0.5 + 0.5 * gnoise(p * 3.5 + o);
  let nb2 = 0.5 + 0.5 * gnoise(p * 9.0 + o.yx);
  // the outline: on the dry side a hair ragged; on the wet side the white feathered out a little past it
  let rag = (1.0 - wet) * 0.006 * gnoise(p * 44.0 + o.yx) * octOf(44.0, pxL);
  let feather = wet * (0.01 + 0.03 * nb2) * det;
  let d = d0 + rag - 0.5 * feather;
  let fw = max(max(aa, feather), 0.22 * soft);
  let inside = smoothstep(0.5 * fw, -0.5 * fw, d);
  let depth = max(-d0, 0.0);
  // the brush: strokes fanning out from below the claw, wandering (the fan's angle warped), broad bands and finer
  // hairs in them
  let cb = p - vec2f(-0.8, 0.0);
  let fan = vec2f(atan2(cb.y, cb.x), length(cb));
  let fa = fan.x + 0.06 * gnoise(vec2f(fan.y * 3.0, fan.x * 4.0) + o);
  let br = 0.65 * gnoise(vec2f(fa * 13.0, fan.y * 1.6) + o) + 0.35 * gnoise(vec2f(fa * 41.0, fan.y * 3.5) + o.yx) * octOf(41.0, pxL);
  let stroke = smoothstep(-0.5, 0.5, br);
  // its load: the middle thick (a little above it, where the brush pressed) and even; the band round it thin, the
  // hairs parting there — some carrying the white out to the edge, paper between them; wet, soaked thinner and even
  let mid = (0.9 + 0.3 * exp(-(pow((p.x - 0.06) / 0.38, 2.0) + pow(p.y / 0.32, 2.0)))) * (1.0 - 0.3 * thin);
  let r = smoothstep(0.0, P_BAND * (0.75 + 0.5 * nb2) * (1.0 + 0.7 * thin), depth + 0.05 * (stroke - 0.5) * det);
  var th = mix(mix((0.08 + 0.62 * stroke * stroke) * (1.0 - 0.45 * thin), 0.38, soft), mid * (0.96 + 0.08 * stroke), r);
  // (the storm's: the white laid flat, as a painted petal is — a thick middle and a thin band round it read as a lit
  // solid, popcorn against the black)
  th = mix(th, 0.5 + 0.08 * stroke, 0.75 * thin);
  th = mix(th, 0.55 * th + 0.06, wet * (1.0 - r));
  // the powder's grain
  let grn = 0.6 * gnoise(p * 70.0 + o) * octOf(70.0, pxL) + 0.4 * gnoise(p * 150.0 + o.yx) * octOf(150.0, pxL);
  th *= 1.0 + 0.25 * grn * det;
  // the dry edge: a hair of powder gathered where the brush stopped
  let rim = 0.22 * (1.0 - wet) * det * stroke * exp(-pow((d0 + 0.7 * aa) / max(aa, 0.005), 2.0));
  // the wet side: the white run out into the damp, thinning as it goes, to where the water stopped (a faint tide)
  let reach = (0.015 + 0.07 * nb * nb) * wet;
  let ow = clamp(d0 / max(reach, 1e-3), 0.0, 1.0);
  let halo = wet * det * 0.09 * pow(1.0 - ow, 1.5) * smoothstep(reach + 0.5 * aa, reach - 0.5 * aa, d0) * smoothstep(-0.02, 0.0, d0);
  let tide = 0.05 * wet * det * exp(-pow((d0 - reach) / max(0.6 * aa, 0.004), 2.0)) * smoothstep(0.01, 0.03, reach);
  // near the lens the same powder over more paper; the face turned from the light greyer
  let fen = (inside * th + rim + halo + tide) * (1.0 - 0.35 * soft) * (1.0 - 0.3 * shade);

  // the line: 淡墨 along the outline as it was before the white bled (in the bleed on the wet side), wandering a hair
  // in and out of the powder's edge; along the dry side from past the edge's top (or short of it) to near the claw,
  // broken once; on most a stub at the claw on the wet side. Thin at its ends, swelling along; its hairs
  let th0 = atan2(p.y, p.x);
  let sd = -side * th0;
  let s0 = -0.2 + 0.4 * u01(pcg(h0 + 41u));
  let s1 = 2.5 + 0.35 * u01(pcg(h0 + 42u));
  let u = clamp((sd - s0) / (s1 - s0), 0.0, 1.0);
  let g1 = s0 + (s1 - s0) * (0.3 + 0.45 * u01(pcg(h0 + 43u)));
  let runD = smoothstep(s0, s0 + 0.15, sd) * smoothstep(s1 + 0.05, s1 - 0.15, sd) * (1.0 - 0.92 * exp(-pow((sd - g1) / (0.07 + 0.08 * u01(pcg(h0 + 44u))), 2.0)));
  let sw = side * th0;
  let runW = smoothstep(2.2, 2.4, sw) * smoothstep(2.95, 2.75, sw) * step(0.3, u01(pcg(h0 + 45u)));
  let wl = P_LINE_W * select(mix(0.45, 1.2, sin(3.14159265 * u)), 0.75, runW > runD);
  let hw = max(0.5 * wl, 0.55 * aa);
  let dl = d0 + 0.003 + 0.008 * gnoise(vec2f(th0 * 2.5, 1.7) + o);
  let hair = 0.75 + 0.25 * gnoise(vec2f(th0 * 9.0, 3.1) + o.yx);
  // (kept as ink when thinner than a pixel: spread over the pixel, a little more than its share so it still reads)
  let keep = pow(min(0.5 * wl / hw, 1.0), 0.55);
  // (none on the storm's: a grey line all round it was a sticker's outline; it parts from the dark by its 胭脂)
  let line = P_LINE * (1.0 + 0.8 * form) * keep * max(runD, runW) * (1.0 - thin) * hair * exp(-(dl * dl) / (hw * hw)) * smoothstep(5.0, 9.0, sz) * det * det;
  // (drawn out: three or four veins of 淡墨 fanning from the claw, gone before the edge; not on the storm's, which is
  // painted flat)
  let vein = form * (1.0 - thin) * 0.035 * smoothstep(0.86, 0.99, cos(fa * 11.0 + 2.0)) * smoothstep(-0.42, -0.1, p.x) * smoothstep(0.08, -0.04, d0 + 0.12) * octOf(11.0, pxL);
  // 胭脂 at the claw (put in while the white was damp: soft, uneven), and a breath of 淡墨 under it (so it cups)
  let bp = vec2f(p.x + 0.44, p.y - 0.06 * (u01(pcg(h0 + 47u)) - 0.5));
  // (the storm's: a pale 胭脂 through all of it, deeper toward the claw — 淡粉, not a lit white)
  // (and toward its edge a 胭脂 晕, uneven, soaked a little way in: what parts it from the storm's black)
  let yun = thin * 0.06 * smoothstep(-0.2, -0.01, d0) * (0.55 + 0.45 * gnoise(p * 5.0 + o)) * (1.0 - 0.5 * soft);
  let rouge = inside * (thin * (0.02 + 0.02 * smoothstep(0.3, -0.5, p.x)) + yun) + inside * 0.06 * exp(-(pow(bp.x / 0.17, 2.0) + pow(bp.y / 0.24, 2.0))) * (0.6 + 0.4 * gnoise(p * 9.0 + o.yx)) * (1.0 - 0.5 * soft);
  // (drawn out: its cupped half in a breath of 淡墨, so it has a side turned from the light)
  let wash = inside * (0.02 * exp(-pow((p.x + 0.5) / 0.3, 2.0)) + 0.04 * shade + form * (1.0 - thin) * 0.03 * smoothstep(-0.1, 0.35, side * p.y)) * (1.0 - 0.7 * thin);
  return vec3f(fen, line + vein + wash, rouge);
}

// ------------------------------------------------------------------------------------------------ a leaf

// A leaf in the wind is painted 没骨, one stroke a leaf: the brush laid on its side (侧锋) from the stalk to the tip, so
// one edge — the tip's — is crisp and full and the other, the heel's, paler and broken into dry hairs (飞白); full at
// the end the brush came down, thinning toward the other; a hair of the wash gathered along the crisp edge where it
// dried. No veins. All of it pale, the colours thinned as the storm's ink is: a spring leaf 淡汁绿 (花青 and 藤黄),
// summer's 花青 deeper, then 藤黄 and 淡赭, 赭石 with a breath of 胭脂 last; a breath of 蛤粉 under it so it shows on
// the storm's black. Its underside paler, the
// colour thinner and the white more. Edge on, its plate is a line (petalUv).
// Coordinates: leaf lengths from its middle, x along it (the stalk at −0.5, the tip at +0.5), y across.

struct LeafPaint {
  top: vec4f,   // (淡墨 in the paper, 蛤粉, 墨, 胭脂): the layer's top half
  dye: vec4f,   // (花青, 赭石, 藤黄, -): its bottom half
};

// its colour by the year (0 … 1): 花青, 藤黄, 赭石, 胭脂, 墨 at the stroke's full load
fn leafHue(h: f32) -> array<f32, 5> {
  // (pale: 花青, 藤黄, 淡赭 thinned with water, as the storm's ink is — at full load, an orange autumn leaf and a
  // grass-green spring one were the only saturated things in a grey frame, cut out of another picture)
  let k0 = array<f32, 5>(0.26, 0.36, 0.02, 0.0, 0.05);
  let k1 = array<f32, 5>(0.38, 0.24, 0.06, 0.0, 0.1);
  let k2 = array<f32, 5>(0.1, 0.4, 0.16, 0.0, 0.05);
  let k3 = array<f32, 5>(0.02, 0.16, 0.34, 0.04, 0.07);
  let k4 = array<f32, 5>(0.0, 0.06, 0.3, 0.1, 0.12);
  var o: array<f32, 5>;
  let x = clamp(h, 0.0, 1.0) * 4.0;
  let i = min(u32(floor(x)), 3u);
  let f = smoothstep(0.0, 1.0, x - f32(i));
  for (var j = 0u; j < 5u; j++) {
    var a: f32;
    var b: f32;
    switch (i) {
      case 0u: { a = k0[j]; b = k1[j]; }
      case 1u: { a = k1[j]; b = k2[j]; }
      case 2u: { a = k2[j]; b = k3[j]; }
      default: { a = k3[j]; b = k4[j]; }
    }
    o[j] = mix(a, b, f);
  }
  return o;
}

// leaf v at tile uv q (petalUv's); pxL the leaf lengths a pixel spans; soft its defocus (0 … 1); shade its seen face
// turned from the light; face +1 its upper side seen, −1 its under; hue its year; rho 蛤粉's density in a painted petal
fn leafPaint(q: vec2f, v: u32, pxL: f32, soft: f32, shade: f32, face: f32, hue: f32, rho: f32) -> LeafPaint {
  var r: LeafPaint;
  r.top = vec4f(0.0);
  r.dye = vec4f(0.0);
  let p = vec2f(q.y - 0.5, q.x - 0.5);
  let h0 = pcg(v * 6151u + 17u);
  let o = 64.0 * vec2f(u01(pcg(h0 + 1u)), u01(pcg(h0 + 2u)));
  let aa = max(pxL, 0.004);
  let det = 1.0 - soft;
  let u = p.x + 0.5;
  // its shape: broadest a little below the middle, a rounded wedge at the stalk, drawn out to a point; the midrib
  // bowed a little, the two halves not alike
  let wd = 0.17 + 0.07 * u01(pcg(h0 + 3u));
  let bow = 0.05 * (2.0 * u01(pcg(h0 + 4u)) - 1.0);
  let yc = bow * sin(3.14159265 * clamp(u, 0.0, 1.0));
  let y = p.y - yc;
  let side = select(-1.0, 1.0, u01(pcg(h0 + 5u)) > 0.5);
  let uc = clamp(u, 0.0, 1.0);
  var hw = wd * pow(max(sin(3.14159265 * pow(uc, 0.8)), 0.0), 0.72) * (1.0 + 0.12 * side * sign(y) * (1.0 - uc));
  hw *= 1.0 + 0.05 * gnoise(vec2f(u * 9.0, sign(y) * 3.0) + o) * octOf(9.0, pxL);
  let ends = smoothstep(-aa, aa, u) * smoothstep(1.0 + aa, 1.0 - aa, u);
  let edge = abs(y) - hw;
  let fw = max(aa, 0.1 * soft);
  let inside = smoothstep(0.5 * fw, -0.5 * fw, edge) * ends;
  // (its stalk: a short stroke of the same colour below the leaf, deeper)
  let stalk = exp(-pow(p.y / max(0.012, 0.6 * aa), 2.0)) * smoothstep(-0.62, -0.56, p.x) * smoothstep(-0.46, -0.5, p.x);
  if (inside <= 0.0 && stalk <= 0.001) { return r; }
  let yn = clamp(y / max(hw, 1e-4), -1.0, 1.0);
  // the side stroke: full along the brush's tip side, paler toward its heel; full where it came down
  let along = select(mix(1.0, 0.5, smoothstep(0.05, 1.0, uc)), mix(0.62, 1.0, smoothstep(0.0, 0.8, uc)), (h0 & 4u) == 0u);
  // (evened: one load across, not a modelled shading)
  var dens = mix(0.75, 1.0, smoothstep(-0.9, 0.85, side * yn)) * mix(1.0, along, 0.4);
  // 飞白 at the heel's edge: the hairs (along the stroke) parted, the paper between
  let hair = gnoise(vec2f(yn * 7.0, uc * 1.4) + o) + 0.5 * gnoise(vec2f(yn * 19.0, uc * 3.0) + o.yx);
  let dry = smoothstep(0.1, 0.95, -side * yn) * (0.6 + 0.4 * u01(pcg(h0 + 6u))) * octOf(19.0 / max(wd, 0.1), pxL) * det;
  dens *= mix(1.0, smoothstep(-0.35, 0.25, hair), 0.85 * dry);
  // the wash gathered along the crisp edge as it dried
  dens += 0.3 * det * smoothstep(0.2, 0.9, side * yn) * exp(-pow(edge / max(0.014, aa), 2.0));
  // its grain
  dens *= 1.0 + 0.18 * det * gnoise(p * 60.0 + o) * octOf(60.0, pxL);
  let body = inside * max(dens, 0.0) + 1.3 * stalk;
  // (没骨: no veins drawn after it — with its midrib and ribs it was a botanical drawing, not a stroke)
  // the colour: the year's, its underside paler (the colour thinner, the white more)
  let c = leafHue(hue);
  let under = face < 0.0;
  let kc = select(1.0, 0.6, under) * (1.0 - 0.35 * soft);
  let fenK = select(0.36, 0.55, under) * (1.0 - 0.3 * soft);
  r.top = vec4f(0.0, rho * fenK * body * (1.0 - 0.25 * shade), c[4] * kc * body + 0.03 * shade * inside, c[3] * kc * body);
  r.dye = vec4f(c[0] * kc * body, c[2] * kc * body, c[1] * kc * body, 0.0);
  return r;
}

// ------------------------------------------------------------------------------------------------ the snow

@vertex
fn vs_snow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  o.pos = NOWHERE;
  let oc = select(0u, 1u, ii >= g.box1[1].w);
  let bx = g.box1[oc];
  let i = ii - bx.w;
  if (i >= bx.x * bx.y * bx.z) { return o; }
  let O = g.oct[oc];
  let k = i32(O.x);
  let cellI = g.box0[oc].xyz + vec3i(i32(i % bx.x), i32((i / bx.x) % bx.y), i32(i / (bx.x * bx.y)));
  let h = pcg3(bitcast<vec3u>(cellI) ^ vec3u(u32(k + 4096) * 0x9e3779b9u, u32(g.seed), 0x85ebca6bu));
  let c = O.z;
  let Fk = O.w;
  // 疏密: the cells filled thin out where a slow noise on the lattice is low (clumps and voids, moving with the snow);
  // in the storm (snowB.w) the clumps drawn out along the wind into curtains and streamers, and a broader swell over
  // them (the gusts' sheets, thick and thin)
  let st = g.snowB.w;
  let Xc = vec3f(cellI) * c;
  let wd = g.snowB.xy;
  // (the curtains deep as well as long: seen down the camera's axis a sheet of them stays a band, not averaged out)
  let Xa = mix(Xc, vec3f(dot(Xc.xy, wd) / max(g.snowB.z, 1.0), dot(Xc.xy, vec2f(-wd.y, wd.x)), Xc.z / max(g.snowC.w, 1.0)), st);
  let cw = Xa / (g.clumpL * Fk);
  var clump = mix(g.clumpLo, 1.0, smoothstep(0.3, 0.75, vnoise3(cw + vec3f(f32(k) * 7.31, 3.1, 1.7))));
  clump *= mix(1.0, 0.12 + 1.5 * smoothstep(0.3, 0.68, vnoise3(cw * 0.4 + vec3f(2.9, f32(k) * 1.9, 8.3))), st);
  let fill = g.density * g.amount * clump;
  if (u01(h) >= fill) { return o; }
  let h2 = pcg(h);
  let h3 = pcg(h2);
  let h4 = pcg(h3);
  let h5 = pcg(h4);
  // an octave coming in or going: a flake shows while its octave's weight is over its own threshold
  let th = 0.06 + 0.88 * u01(h2);
  let on = smoothstep(th - 0.06, th + 0.06, O.y);
  if (on <= 0.0) { return o; }
  let X0 = (vec3f(cellI) + vec3f(0.15) + 0.7 * vec3f(u01(h3), u01(h4), u01(h5))) * c;
  // its clock (the wave from its place when frozen), now and an exposure ago
  let Xf = X0 + Fk * windAt(g.waveFrom);
  // each flake its own exposure (0.5 … 1.5 ×): streaks of different lengths in one gust; in the storm, by a slow
  // swell on the lattice besides (moving with the snow), longer where a gust is driving it, short where it is slack
  let gz = smoothstep(0.2, 0.8, vnoise3(cw * 0.3 + vec3f(6.1, f32(k) * 3.7, 2.2)));
  let ex = (0.5 + u01(pcg(h5 + 3u))) * mix(1.0, 0.4 + 1.4 * gz, st);
  let tN = flakeClock(g.tauNow, Xf);
  let tT = flakeClock(g.tauNow + (g.tauThen - g.tauNow) * ex, Xf);
  let bN = X0 + Fk * windAt(tN);
  let bT = X0 + Fk * windAt(tT);
  let pN = bN + eddy(bN, tN, Fk);
  let pT = bT + eddy(bT, tT, Fk);
  let hd = project(pN);
  let tl = project(pT);
  let D = hd.z;
  // near, far by the octave's own focus (each octave a picture at its scale)
  let F = Fk;
  let h6 = pcg(h5);
  let h7 = pcg(h6);
  // (its size its own: in the storm more small ones and a few large)
  let sf = mix(0.65 + 0.9 * u01(h6) * u01(h6), 0.45 + 1.4 * pow(u01(h6), 3.0), st);
  // near: a flake is never let grow much past a flake at the focus (≤ ~2.5 ×, then gone): a big soft round flake
  // in front of the lens is the camera's bokeh, not a painter's mark — but in the storm a few (snowC.x of them) come
  // nearer, large, each a wet drop spreading (洇: the blot) — not too near: one 70 px across, round and bright, read
  // as a second moon
  let few = st * step(u01(pcg(h6 + 5u)), g.snowC.x);
  let dNear = mix(0.4, 0.13, few) * sf * F;
  if (D < dNear * 0.8 || tl.z <= 0.0) { return o; }
  var amt = on * smoothstep(dNear * 0.8, dNear * 1.25, D) * (1.0 - smoothstep(0.55 * g.farK * F, g.farK * F, D));
  // kept clear (soft ellipses on the screen)
  for (var j = 0; j < i32(g.nClear); j++) {
    let e = g.clear[j];
    let r = length((hd.xy - e.xy) / e.zw);
    amt *= smoothstep(0.75, 1.25, r);
  }
  // (in the storm each flake its own load of powder: 弹粉 flicked from a brush, some heavy, some a breath)
  amt *= mix(1.0, 0.55 + 0.6 * u01(pcg(h7 + 11u)), st);
  let size = g.size * c * sf * g.aPx / D;
  let fam = select(FAM_DOT, FAM_DROP, u01(h7) < g.dropShare);
  // (洇 only for the storm's few near ones: the others are gone before they could spread; and those paler, a breath
  // of wet white going by)
  let yin = few * smoothstep(0.4 * sf * F, 0.12 * sf * F, D);
  amt *= 1.0 - 0.45 * yin * st;
  if (amt <= 0.002) { return o; }
  // (a near one's tail kept short: a large soft dot going by, not a smear across the frame — but in the storm a near
  // one is fast, its whole way kept: a broad pale stroke flashing by. In the storm a flake shows its way by a short
  // tail at least — a dot and a flick, not a line: drawn out 3 … 6 × its size every flake was a white dash, the
  // storm a game's rain of particles; it is the wind, where it drives hard, that draws them out)
  let s0 = (tl.xy - hd.xy) * (1.0 - 0.6 * yin * (1.0 - st));
  let L0 = length(s0);
  let Lmin = st * (1.0 - yin) * (0.4 + 0.8 * u01(pcg(h7 + 13u))) * size * smoothstep(2.5, 4.5, size);
  let s = select(s0, s0 * (max(L0, Lmin) / max(L0, 1e-4)), L0 > 0.05);
  let F2 = famOf(fam);
  // the path bent: a flake in a gust is turned by the eddy it is in — the sag a share of the streak's length, its
  // sign and size from a slow noise round the flake (neighbours bend alike, not all the same way); in the storm's
  // wind hardly at all (its lines straight along the wind: bent, they curled into commas)
  let kv = vnoise3(pN / (g.eddyL * Fk) * 1.7 + vec3f(5.3, 1.1, tN * 0.4)) * 2.0 - 1.0;
  let bend = 0.18 * kv * length(s) * (1.0 - 0.8 * st);
  // in the storm most heads are drawn out along their way (flicked aslant, 弹粉 in the wind: up to snowC.z × as long
  // as wide, its area kept), the rest round or a splash turned any way; the near, spreading ones drawn out along it
  // too, never a round disc
  let hs = u01(pcg(h7 + 9u));
  let along = st * max(step(0.2, hs) * (1.0 - yin) * smoothstep(0.8, 2.0, length(s) / max(size, 0.5)), yin);
  let el = max(mix(1.0, mix(1.1, max(g.snowC.z, 1.0), hs), along), mix(1.0, 1.4, st * yin));
  // some of the larger ones a little clump of two or three dots (flakes stuck together, 弹粉 flicked off in a lump):
  // fs_mark
  let lump = select(0.0, 2.0 + step(0.5, u01(pcg(h7 + 23u))), u01(pcg(h7 + 21u)) < 0.35 * smoothstep(2.0, 4.0, size) * (1.0 - yin));
  // the quad: the tile's reach round the head (the blot's, spreading; a drawn-out head's; a clump's), and the streak
  // behind it (and its sag)
  let R = max(0.5 * size * F2.z * 0.75, 1.5) * (1.0 + 2.2 * yin) * sqrt(el) * (1.0 + 0.7 * step(0.5, lump)) + abs(bend);
  let ang = select(6.2831853 * u01(pcg(h7)), atan2(s.y, s.x) + 0.25 * (u01(pcg(h7)) - 0.5), along > 0.01);
  o.c = vec4f(hd.xy, cos(ang), sin(ang));
  o.ab = vec4f(0.0);
  o.cs = vec4f(0.0, 0.0, s);
  o.k = vec4f(f32(fam), f32(pcg(h7 + 1u) % 8u), amt, yin);
  // (in the storm a flake keeps more of its powder in its dot: 弹粉, a dot with a short tail, not a dry streak — but
  // the tail comes in sooner, so that every flake shows which way it goes; and the tail wet, one soft wisp tapering
  // off it, not a dry brush's hairs: thin powder in a few hairs is not seen, and a broad one's hairs part into
  // parallel lines)
  // In the storm each a line: its tail at least lineK of its head's own density (not its powder spread thin over its
  // length, a dot with a breath behind it), the far ones' fine and firm (实), a near one's a pale broad wisp (虚), most
  // of its powder gone into it
  // (but in the storm a small one is a dot: a tail on a flake of two or three pixels is a white dash, and the far ones,
  // many, a game's rain of particles)
  // (and out of the storm a flake keeps more of its powder in its dot, its tail a dry flick: the snow before the cliff,
  // still in the wind, was a screen of white dashes)
  let fS = mix(0.6 * g.fMax, g.snowC.y * smoothstep(2.5, 4.5, size), st) * smoothstep(mix(1.0, 0.5, st), mix(7.0, 2.5, st), length(s) / max(size, 0.5));
  o.m = vec4f(size, mix(fS * (1.0 - 0.6 * yin), max(fS, 0.8 * yin), st), f32(h6 & 1023u), 0.0);
  // (the tail a dry brush's flick, its hairs parting: 飞白, not a soft white wisp)
  o.sn = vec4f(st * mix(0.3, 0.6, yin), el, st * mix(0.35, 0.2, yin), lump);
  o.bend = bend;
  o.pos = clipOf(corner(vi, hd.xy, s, R));
  return o;
}

// ------------------------------------------------------------------------------------------------ the rain

// a drop: a straight streak from where it is (the head) back to where it was an exposure ago (its own: 0.6 … 1.4 ×),
// its width the focus's scaled by the distance (nearer, wider — and paler, so a near one is a soft grey sweep, not a
// rod), thinned where the curtains are thin (a slow noise in the world, carried across with the rain, stretched
// upright: sheets of rain), gone near and far as the snow's flakes are
@vertex
fn vs_rain(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  o.pos = NOWHERE;
  let oc = select(0u, 1u, ii >= g.rainBox1[1].w);
  let bx = g.rainBox1[oc];
  let i = ii - bx.w;
  if (i >= bx.x * bx.y * bx.z) { return o; }
  let O = g.rainOct[oc];
  let k = i32(O.x);
  let cellI = g.rainBox0[oc].xyz + vec3i(i32(i % bx.x), i32((i / bx.x) % bx.y), i32(i / (bx.x * bx.y)));
  let h = pcg3(bitcast<vec3u>(cellI) ^ vec3u(u32(k + 4096) * 0x9e3779b9u, u32(g.rainC.w), 0x27d4eb2fu));
  let c = O.z;
  let Fk = O.w;
  if (u01(h) >= g.rainQ.w * g.rainP.w) { return o; }
  let h2 = pcg(h);
  let h3 = pcg(h2);
  let h4 = pcg(h3);
  let h5 = pcg(h4);
  let th = 0.06 + 0.88 * u01(h2);
  let on = smoothstep(th - 0.06, th + 0.06, O.y);
  if (on <= 0.0) { return o; }
  let X0 = (vec3f(cellI) + vec3f(0.1) + 0.8 * vec3f(u01(h3), u01(h4), u01(h5))) * c;
  let ex = 0.6 + 0.8 * u01(pcg(h5 + 9u));
  let pN = X0 + Fk * g.rainP.xyz;
  let pT = X0 + Fk * mix(g.rainP.xyz, g.rainQ.xyz, ex);
  let hd = project(pN);
  let tl = project(pT);
  let D = hd.z;
  if (D < g.rainA.w * Fk * 0.8 || tl.z <= 0.0) { return o; }
  // the curtains: in the lattice's own frame across (they go with the rain), the world's up and down (they do not
  // fall with it)
  let L = g.rainB.z * Fk;
  let cq = vec3f((X0.x + Fk * (g.rainP.x - g.rainC.x)) / L, pN.y / (2.5 * L), (X0.z + Fk * (g.rainP.z - g.rainC.z)) / L);
  // (in the storm's wind the sheets sharper, the air between them clear: rain in gusts, not a screen)
  let sheet = smoothstep(mix(0.32, 0.5, g.rainE.z), mix(0.72, 0.64, g.rainE.z), vnoise3(cq + vec3f(f32(k) * 3.7, 0.0, 0.0)));
  let near = smoothstep(g.rainA.w * Fk * 0.8, g.rainA.w * Fk * 2.0, D);
  var amt = on * near * (1.0 - smoothstep(0.5 * g.rainA.z * Fk, g.rainA.z * Fk, D)) * mix(1.0 - g.rainB.w, 1.0, sheet);
  // (the title's paper, which the painted rain keeps off: few drops over it, finer and fainter, so the title reads
  // clean)
  let s0 = tl.xy - hd.xy;
  var cl = 0.0;
  if (g.rainClear.z > 0.0) {
    cl = 1.0 - smoothstep(0.75, 1.15, length((hd.xy + 0.5 * s0 - g.rainClear.xy) / g.rainClear.zw));
    if (u01(pcg(h5 + 17u)) < 0.8 * cl) { return o; }
    amt *= 1.0 - 0.5 * cl;
  }
  if (amt <= 0.002) { return o; }
  // its width: the focus's, wider nearer (as the distance's 0.9th power: a near drop is a soft broad sweep, few and
  // fast), finer farther (dense, a hair); paler as it is wider, but not all the way — paled as much as it widened,
  // every depth read as one even screen of lines
  // (傅抱石's rain, the storm's: each stroke its own width — most fine, a few broad — and its own ink, 浓 and 淡)
  let fu = g.rainD.z;
  // (the storm's, from 风: no two strokes alike, and the gusts in it — a slow field over the frame sweeping across
  // with their clock: where it is high the rain leans further over and bunches, where low it stands straighter and
  // thins out; an even screen of parallel lines read as a filter laid over the picture)
  let vr = g.rainE.z;
  let va = max(fu, vr);
  let gq = hd.xy / g.res.y;
  let gc = g.rainE.w;
  let gust = gnoise(vec2f(1.3 * gq.x - 0.8 * gc, 0.6 * gq.y + 0.1 * gc) + vec2f(3.1, 7.7)) + 0.5 * gnoise(vec2f(3.1 * gq.x - 1.7 * gc, 2.2 * gq.y) + vec2f(11.3, 2.9));
  if (u01(pcg(h5 + 31u)) < 0.85 * vr * smoothstep(0.4, -0.4, gust)) { return o; }
  // (a few near the lens broad and dark, not paled as they widen: the brush's heavy strokes across the front)
  let heavy = vr * select(0.0, 1.0, u01(pcg(h5 + 33u)) < 0.16) * smoothstep(0.5 * Fk, 0.2 * Fk, D);
  // (in the storm a dry brush's strokes, fine and broad: 飞白 — a broad one's hairs parted, the paper between: fs_rain)
  let wF = g.rainA.y * (0.8 + 0.4 * u01(pcg(h5 + 11u))) * (1.0 - 0.4 * cl) * mix(mix(1.0, 0.5 + 2.2 * pow(u01(pcg(h5 + 23u)), 5.0), fu), 1.2 + 5.5 * pow(u01(pcg(h5 + 23u)), 1.3), vr) * (1.0 + 1.2 * heavy);
  amt *= mix(1.0, 0.3 + 1.4 * u01(pcg(h5 + 25u)), va);
  // (in the storm never broader than a dry brush's stroke: a near one twenty pixels across, its hairs in lanes, was a
  // grey ladder laid over the frame)
  let w0 = min(max(wF * pow(Fk / D, 0.9), 0.6), mix(1e4, 7.0 * g.res.y / 540.0, vr));
  // (in the storm most of the hair-fine ones let go: a field of needles is the screen of rain it was; the dry brush's
  // strokes carry it)
  if (u01(pcg(h5 + 41u)) < 0.6 * vr * smoothstep(1.8, 1.0, w0)) { return o; }
  amt *= mix(mix(1.0, min(1.0, wF / w0), 0.4), 1.6, heavy) * mix(0.75, 1.0, smoothstep(1.2 * Fk, 0.6 * Fk, D));
  // (held back, a bead: a short dash, a little broader)
  let w = w0 * (1.0 + 0.7 * g.rainE.y);
  // (its slant a little its own: the wind is not one line; in the storm more so, and turned with the gusts)
  let sa = g.rainE.x * (2.0 * u01(pcg(h5 + 15u)) - 1.0) * (1.0 + 3.0 * vr) - 0.5 * vr * gust;
  // (and its own length: long slanting strokes, a few of them very long; in the storm short and long)
  // (in the storm's wind short and long, none across the frame: drawn the frame's height, the rain read as lines
  // ruled over it)
  let s = vec2f(cos(sa) * s0.x - sin(sa) * s0.y, sin(sa) * s0.x + cos(sa) * s0.y) * (1.0 + fu * mix(0.9 + 2.8 * pow(u01(pcg(h5 + 21u)), 2.0), 0.2 + 1.6 * pow(u01(pcg(h5 + 21u)), 2.0), vr))
    * mix(1.0, max(0.3 + 1.1 * u01(pcg(h5 + 35u)) + 0.4 * gust, 0.2), vr);
  o.c = vec4f(hd.xy, 0.0, 0.0);
  o.ab = vec4f(0.0);
  o.cs = vec4f(0.0, 0.0, s);
  o.k = vec4f(0.0, 0.0, amt, 0.0);
  // (the dry brush: a share of its hairs of its own, some strokes all but dry)
  o.m = vec4f(w, g.rainD.y * mix(1.0, 0.3 + 0.75 * u01(pcg(h5 + 27u)), va) * mix(1.0, 0.8 - 0.35 * smoothstep(1.5, 5.0, w), vr), f32(pcg(h5 + 13u) & 1023u), va);
  o.bend = 0.0;
  o.pos = clipOf(corner(vi, hd.xy, s, 0.5 * w + 1.0));
  return o;
}

// the rain's rings on the water round the subject: a lattice of sources on the water's plane (fixed in the world),
// each ringing every so often (its own period and phase), each ring at its own place in its cell — a level circle
// spreading (fast, then slower) and fading, drawn as fs_rain's arcs; fewer toward the edge of the reach
@vertex
fn vs_ring(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  o.pos = NOWHERE;
  let n = g.ringN.x;
  let ci = vec2i(i32(ii % n), i32(ii / n)) + vec2i(bitcast<i32>(g.ringN.z), bitcast<i32>(g.ringN.w));
  let cell = g.ringK.x;
  let h = pcg3(vec3u(bitcast<u32>(ci.x), bitcast<u32>(ci.y), 0x51ed27u));
  let T = g.ringK.y * (0.6 + 0.8 * u01(h));
  let x = g.rainF.x / T + u01(pcg(h));
  let cyc = floor(x);
  let age = (x - cyc) * T;
  let life = g.rainF.y;
  if (age > life) { return o; }
  let hc = pcg3(vec3u(bitcast<u32>(ci.x), bitcast<u32>(ci.y), u32(cyc + 65536.0)));
  let X = vec3f((f32(ci.x) + 0.15 + 0.7 * u01(hc)) * cell, g.ringAt.y, (f32(ci.y) + 0.15 + 0.7 * u01(pcg(hc))) * cell);
  let reach = 1.0 - smoothstep(0.55, 1.0, length(X.xz - g.ringAt.xz) / g.ringAt.w);
  if (reach <= 0.0 || u01(pcg(hc + 3u)) > 0.85) { return o; }
  let u = age / life;
  let r = g.ringK.w * cell * (0.2 + 0.8 * (1.0 - (1.0 - u) * (1.0 - u))) * (0.75 + 0.5 * u01(pcg(hc + 5u)));
  let ct = project(X);
  if (ct.z < 1e-3) { return o; }
  // (a level circle seen from the camera: its half-widths on the screen across and up and down)
  let rx = length(project(X + vec3f(r, 0.0, 0.0)).xy - ct.xy);
  let ry = max(abs(project(X + vec3f(0.0, 0.0, r)).y - ct.y), 0.6);
  let fade = g.rainF.w * reach * (1.0 - u) * (1.0 - u) * smoothstep(0.0, 0.08, u);
  if (fade <= 0.002) { return o; }
  o.c = vec4f(ct.xy, 0.0, 0.0);
  o.ab = vec4f(rx, ry, 0.0, 0.0);
  o.cs = vec4f(0.0);
  o.k = vec4f(1.0, f32(pcg(hc + 7u) % 64u), fade, 0.0);
  o.m = vec4f(max(1.5 * g.res.y / 540.0 * (1.0 - 0.4 * u), 0.8), 0.0, 0.0, 0.0);
  o.bend = 0.0;
  let cx = array<f32, 6>(-1.0, 1.0, 1.0, -1.0, 1.0, -1.0);
  let cy = array<f32, 6>(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);
  o.pos = clipOf(ct.xy + vec2f(cx[vi] * (rx + 2.0), cy[vi] * (ry + 2.0)));
  return o;
}

// a drop's streak: a dry hair of the brush dragged down it — even across (its edge a pixel soft), broken along by the
// brush relief (the drop's own column of it), coming in at the tail and going at the head. Or its ring on the water:
// the ellipse drawn as two or three arcs of 淡墨 (the painted water's 水纹), thinning as it spreads
@fragment
fn fs_rain(v: VO) -> @location(0) vec4f {
  let d = v.pos.xy - v.c.xy;
  if (v.k.x > 0.5) {
    let R = v.ab.xy;
    let q = d / R;
    let rho = length(q);
    let gr = length(d / (R * R)) / max(rho, 1e-4);
    let dist = (rho - 1.0) / max(gr, 1e-4);
    let w = v.m.x;
    // (and a second ring inside it, trailing: the rings open one after another)
    let dist2 = (rho - 0.58) / max(gr, 1e-4);
    let line = max(1.0 - smoothstep(0.5 * w - 0.5, 0.5 * w + 0.7, abs(dist)), 0.6 * (1.0 - smoothstep(0.5 * w - 0.5, 0.5 * w + 0.7, abs(dist2))));
    // (the arcs: the near half fuller than the far, broken where a slow wave round it is low)
    let th = atan2(q.y, q.x);
    let ph = 6.2831853 * f32(u32(v.k.y)) / 64.0;
    let arcs = smoothstep(-0.2, 0.35, sin(2.0 * th + ph) + 0.5 * sin(3.0 * th + 2.0 * ph)) * (0.6 + 0.4 * smoothstep(-0.3, 0.3, q.y));
    return vec4f(g.rainF.z * v.k.z * line * arcs * min(w, 1.0), 0.0, 0.0, 0.0);
  }
  let s = v.cs.zw;
  let L = max(length(s), 1e-3);
  let e1 = s / L;
  let e2 = vec2f(-e1.y, e1.x);
  let t = dot(d, e1) / L;
  let fu = v.m.w;
  // (the dry brush lifting as it goes: narrower toward the tail)
  let w = v.m.x * (1.0 - 0.4 * fu * clamp(t, 0.0, 1.0));
  let a = abs(dot(d, e2)) / (0.5 * w);
  if (t < -0.02 || t > 1.02 || a > 1.0 + 2.0 / w) { return vec4f(0.0); }
  // (a broad near one soft across, out of focus: 虚)
  let prof = 1.0 - smoothstep(1.0 - max(1.0 / w, min(0.12 * w, 0.75)), 1.0 + 1.0 / w, a);
  let ends = smoothstep(-0.02, 0.08, t) * (1.0 - smoothstep(0.55, 1.02, t));
  // (a broad one in the storm a bundle of hairs side by side, each broken along by its own column of the relief: 飞白
  // across it, not one dash broken all the way across at once)
  let nl = select(1.0, clamp(round(w / 1.4), 1.0, 6.0), fu > 0.0);
  let lx = (0.5 * dot(d, e2) / (0.5 * w) + 0.5) * nl;
  let ln = clamp(floor(lx), 0.0, nl - 1.0);
  let hr = hairRun((v.m.z + 37.0 * ln) % 256.0, L * t + 7.0 * v.m.z + 13.0 * ln, g.rainD.x);
  let cov = v.m.y;
  let lanes = mix(1.0, 1.0 - 0.55 * smoothstep(0.55, 1.0, abs(2.0 * (lx - ln) - 1.0)), fu * smoothstep(1.5, 3.0, nl));
  let hairs = mix(smoothstep(1.0 - cov - 0.07, 1.0 - cov + 0.07, hr.x), cov, hr.y) * lanes;
  // (thinner than a pixel: its ink spread over the pixel; held back, a bead of water: whole, not broken by the
  // hairs, and heavy with 蛤粉 — silver against the grey)
  let b = g.rainE.y;
  // (傅抱石's: a broad stroke's hairs parting at its foot, where the brush left the paper — 散锋 — and kept broken
  // along however broad)
  let ac = dot(d, e2) / (0.5 * w);
  let lane = smoothstep(0.3, 0.75, 0.5 + 0.5 * cos(3.14159265 * (ac + 1.0) * 1.5 + 0.7 * (v.m.z % 7.0)));
  let split = fu * (1.0 - smoothstep(0.0, 0.5, t)) * smoothstep(2.0, 4.5, w);
  let k = v.k.z * prof * ends * mix(mix(hairs, 1.0, smoothstep(3.0, 8.0, w) * (1.0 - g.rainE.z) * (1.0 - fu)), 1.0, b) * mix(1.0, lane, split) * min(w, 1.0);
  return vec4f(g.rainB.x * k * (1.0 + 0.5 * b) * (1.0 + 0.5 * fu), g.rainB.y * k * (1.0 + 5.0 * b) * (1.0 + 0.6 * fu), 0.0, 0.0);
}

// ------------------------------------------------------------------------------------------------ 她's red over the frame

// her petal, come to the lens, runs out as a drop of 胭脂 runs into damp paper: from where it is, deep there and
// thinning out, its edge lobed and fingered and hairy (the water going along the fibres, pooling here, held there),
// mottled inside as a wash is, a little gathered where its edge dries; over a part of the frame — then the morning
// comes up through it in patches. (Run out past the frame's corners, an even pink over the whole frame read as a lens
// fogging, a cheap transition)
@vertex
fn vs_bloom(@builtin(vertex_index) vi: u32) -> VO {
  var o: VO;
  o.pos = NOWHERE;
  if (g.bloomP.w <= 0.0 || vi > 2u) { return o; }
  let hd = project(g.bloomP.xyz);
  o.c = vec4f(hd.xy, g.bloomR.x * g.res.y, g.bloomP.w);
  let cx = array<f32, 3>(-1.0, 3.0, -1.0);
  let cy = array<f32, 3>(-1.0, -1.0, 3.0);
  o.pos = vec4f(cx[vi], cy[vi], 0.0, 1.0);
  return o;
}

@fragment
fn fs_bloom(v: VO) -> @location(0) vec4f {
  let d = v.pos.xy - v.c.xy;
  let R = max(v.c.z, 1.0);
  let L = max(length(d), 1e-3);
  let dir = d / L;
  let sd = g.bloomR.y;
  let H = g.res.y;
  // (its reach by the direction: broad lobes, fingers, the finer wander of a wet edge)
  let rag = 1.0 + 0.36 * gnoise(dir * 1.7 + vec2f(sd, 3.1)) + 0.2 * gnoise(dir * 4.8 + vec2f(7.7, sd)) + 0.08 * gnoise(dir * 13.0 + vec2f(sd, 1.9));
  // its edge's hairs: the water run out along the paper's fibres past it — short fibres every way, two crossed sets of
  // stretched noise, soft (a fine isotropic noise there read as a sensor's grain, a digital fibre); a wide fringe of
  // them, the 毛 of a wash on raw paper
  let q = v.pos.xy / H;
  let f1 = gnoise(vec2f(dot(q, vec2f(0.8, 0.6)) / 0.005, dot(q, vec2f(-0.6, 0.8)) / 0.035) + vec2f(sd, 5.1));
  let f2 = gnoise(vec2f(dot(q, vec2f(0.28, -0.96)) / 0.005, dot(q, vec2f(0.96, 0.28)) / 0.035) + vec2f(2.3, sd));
  let hair = smoothstep(0.3, 0.8, max(f1, f2));
  let e = L / (R * max(rag, 0.4)) - 0.14 * hair;
  let inside = 1.0 - smoothstep(0.78, 1.0, e);
  // the pigment where it came down, deep there and thinning fast out from it as the water carried it, unevenly in
  // broad soft patches; the tide line where the water stopped, thin, darker, its strength broken along it
  let core = exp(-pow(L / (0.4 * R + 0.03 * H), 1.5));
  let depth = 0.18 + 0.82 * core;
  let mott = 0.85 + 0.2 * gnoise(q / 0.16 + vec2f(sd, 1.3)) + 0.1 * gnoise(q / 0.07 + vec2f(4.2, sd));
  let tide = 0.3 * exp(-pow((e - 0.86) / 0.03, 2.0)) * (0.45 + 0.55 * gnoise(dir * 6.0 + vec2f(sd, 9.0)));
  // (the morning coming up through it in patches as it sinks into the paper — not the whole of it fading evenly, a
  // pink filter lifted: g.bloomR.z, 0 … 1)
  let pch = 0.5 + 0.35 * gnoise(q / 0.09 + vec2f(sd, 6.2)) + 0.15 * gnoise(q / 0.035 + vec2f(3.3, sd));
  let keep = smoothstep(1.25 * g.bloomR.z - 0.15, 1.25 * g.bloomR.z + 0.05, pch + 0.2 * (1.0 - core));
  let a = v.c.w * keep * (inside * depth * mott + tide * (1.0 - smoothstep(0.92, 1.02, e)));
  // (胭脂 sunk with a breath of ink: a crimson, not a pink)
  return vec4f(0.0, 0.0, 0.09 * a, a);
}

// ------------------------------------------------------------------------------------------------ marks (petals)

// a mark's head and how it lies on the screen; `mirror`: its reflection in the water (the plane y = r.x)
fn markVO(vi: u32, M: Mark, mirror: bool) -> VO {
  var o: VO;
  o.pos = NOWHERE;
  let fam = u32(M.v.w);
  var P = M.p.xyz;
  var n = M.n.xyz;
  var a = M.a.xyz;
  if (mirror) {
    P.y = 2.0 * M.r.x - P.y;
    n.y = -n.y;
    a.y = -a.y;
  }
  let hd = project(P);
  if (hd.z <= 1e-3) { return o; }
  let F2 = famOf(fam);
  let half = 0.5 * M.p.w * select(F2.z, 1.0, fam == FAM_LEAF);
  let b = normalize(cross(n, a));
  let A = project(P + a * half).xy - hd.xy;
  let B = project(P + b * half).xy - hd.xy;
  // (the storm's petal (drawn out past a half: whitePetal) lies flat: cupped, edge-on it opened into two parallel white
  // needles, and its fold read as a lit solid)
  let flat = select(1.0, 1.0 - clamp(4.0 * fract(M.v.w) - 1.0, 0.0, 1.0), fam >= FAM_PETAL && !mirror);
  let C = project(P + n * half * M.r.z * flat).xy - hd.xy;
  let tl = project(P - M.v.xyz * g.exposure);
  var s = select(tl.xy - hd.xy, vec2f(0.0), mirror || tl.z <= 0.0);
  let size = 2.0 * length(project(P + vec3f(0.5 * M.p.w, 0.0, 0.0)).xy - hd.xy);
  // too near: a mark going past the lens is let go before it fills the frame — its head over a third of the frame's
  // height, or its streak over half of it (in the one frame it is there, a white bar across the picture)
  let gone = max(smoothstep(0.3, 0.45, size / g.res.y), smoothstep(0.45, 0.75, length(s) / g.res.y));
  if (gone >= 1.0) { return o; }
  let D = hd.z;
  let nf = select(1.0, 0.25, fam >= FAM_PETAL);
  let yin = (1.0 - smoothstep(g.yinNear * g.focus * nf, g.yinFar * g.focus * nf, D)) * M.r.w;
  var R = max(length(A) + length(B) + length(C), 1.5) * (1.0 + 0.6 * yin);
  if (mirror) { R = R * 1.4 + 4.0; }
  // (a petal's seen face turned from the light — the storm's sky, above and before it — is greyer: fs_mark)
  var shade = 0.0;
  if (fam >= FAM_PETAL && !mirror) {
    let nf = select(n, -n, dot(n, g.eye - P) < 0.0);
    shade = smoothstep(0.2, -0.4, dot(nf, normalize(vec3f(-0.2, 0.85, 0.5)))) * flat;
  }
  o.c = vec4f(hd.xy, 1.0, shade);
  o.ab = vec4f(A, B);
  o.cs = vec4f(C, s);
  o.k = vec4f(f32(fam), M.n.w, M.a.w * (1.0 - gone), yin);
  let share = select(select(g.fMax, g.petalStreak, fam >= FAM_PETAL), 0.0, fam == FAM_LEAF);
  // (a reflection's strength is M.r.y's fraction, the wind's shake of it the fiftieths above: flights.ts)
  o.m = vec4f(size, share * smoothstep(1.0, 7.0, length(s) / max(size, 0.5)), f32(u32(M.n.w) * 37u % 1024u), fract(M.r.y));
  o.bend = select(0.0, floor(M.r.y) / 50.0, mirror);
  // (a petal's form drawn out: the family's fraction, twice — flights.ts)
  o.sn = vec4f(0.0, 0.0, 0.0, select(0.0, 2.0 * fract(M.v.w), fam >= FAM_PETAL));
  // (a leaf: which face we see (+1 its upper), its year (r.x: 0 a spring leaf … 1 autumn's crimson))
  if (fam == FAM_LEAF) { o.sn = vec4f(select(-1.0, 1.0, dot(n, g.eye - P) >= 0.0), M.r.x, 0.0, 0.0); }
  o.pos = clipOf(corner(vi, hd.xy, s, R));
  return o;
}

@vertex
fn vs_mark(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  return markVO(vi, marks[ii], false);
}

// the leaves again, into the layer's bottom half (their dyes): the pass's viewport puts them there
@vertex
fn vs_leaf(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let M = marks[ii];
  var o = markVO(vi, M, false);
  if (u32(M.v.w) != FAM_LEAF) { o.pos = NOWHERE; }
  return o;
}

@vertex
fn vs_refl(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let M = marks[ii];
  var o = markVO(vi, M, true);
  // only a mark above its water, while it is near it
  if (M.r.y <= 0.0 || M.p.y <= M.r.x) { o.pos = NOWHERE; }
  return o;
}

// ------------------------------------------------------------------------------------------------ the brush

// a petal's tile at the pixel offset d from its head: the plate's projection inverted — d = A s + B r + C κ(s, r)
// for a cupped plate (κ: deeper across than along), solved by two fixed-point turns of the linear solve; a plate
// nearly edge-on is kept a line ≥ 0.6 px wide. Returns the tile uv and the mip, and in .w the energy kept.
fn petalUv(d: vec2f, A: vec2f, B: vec2f, C: vec2f) -> vec4f {
  let An = A / max(length(A), 1e-4);
  let Ap = vec2f(-An.y, An.x);
  let bp = dot(B, Ap);
  let wmin = 0.6;
  let bpU = select(bp, sign(bp + 1e-6) * wmin, abs(bp) < wmin);
  let Bu = B + Ap * (bpU - bp);
  let det = A.x * Bu.y - A.y * Bu.x;
  var sr = vec2f(0.0);
  for (var it = 0; it < 3; it++) {
    let cup = 0.75 * sr.y * sr.y + 0.25 * sr.x * sr.x - 0.3;
    let e = d - C * cup;
    sr = vec2f(e.x * Bu.y - e.y * Bu.x, A.x * e.y - A.y * e.x) / det;
  }
  // texels a pixel: the inverse's largest stretch
  let iA = vec2f(Bu.y, -A.y) / det;
  let iB = vec2f(-Bu.x, A.x) / det;
  let st = max(length(iA), length(iB));
  let lod = max(0.0, log2(st * 0.5 * TILE));
  let keep = max(abs(bp) / abs(bpU), 0.5);
  return vec4f(0.5 + 0.5 * sr.y, 0.5 + 0.5 * sr.x, lod, keep);
}

// the relief along one hair of a mark's brush: column col, `along` px from its start, for a mark `size` px across —
// the mark taken as a brush about a millimetre wide (relief.json: 32 columns, 8 rows a millimetre), so the hairs
// break as often for a small flake as for a big one; the mip by the rows a pixel spans, and how blurred that is
fn hairRun(col: f32, along: f32, size: f32) -> vec2f {
  let rowsPx = 8.0 / max(size, 0.5);
  let lod = max(0.0, log2(rowsPx));
  let h = textureSampleLevel(relief, sampR, vec2f((col + 0.5) / 256.0, along * rowsPx / 1024.0), lod).r;
  return vec2f(h, clamp(lod / 3.0, 0.0, 1.0));
}

// a dry-brush streak from the head (t = 0) back to the tail (t = 1), as a bundle of hairs side by side (as many as
// its width holds), each broken along by its own column of the relief: the mark's share f of powder M (amount ×
// px²) spread over it — where that is too thin to cover, only the relief's highest stretches take it (飞白), each
// at the head's density rho. Its width the head's, narrowing to a point at the tail (起 light, 收 at the dot).
// wet (0 … 1): the same powder as one soft wisp instead, thin and even across, fading off toward its end (the
// relief only a breath of unevenness along it)
fn streak(d: vec2f, s: vec2f, w: f32, f: f32, M: f32, rho: f32, seed: f32, size: f32, bend: f32, wet: f32, line: f32) -> f32 {
  let L = length(s);
  if (L < 0.5 || f <= 0.0) { return 0.0; }
  let e1 = s / L;
  let e2 = vec2f(-e1.y, e1.x);
  let t = dot(d, e1) / L;
  if (t < -0.03 || t > 1.0) { return 0.0; }
  let tc = clamp(t, 0.0, 1.0);
  // (wet, a wisp thinner than a pixel spread over the pixel it crosses, its powder kept: drawn a hair wide it fell
  // between the pixels' centres, a row of dots)
  let hw0 = 0.5 * w * (1.0 - 0.75 * pow(tc, 1.2));
  let hw = max(hw0, mix(0.4, 0.75, wet));
  let thin = mix(1.0, clamp(hw0 / hw, 0.25, 1.0), wet);
  let a = (dot(d, e2) - bend * 4.0 * tc * (1.0 - tc)) / hw;
  if (abs(a) > 1.0) { return 0.0; }
  let n = clamp(round(w / 1.3), 1.0, 6.0);
  let x = (0.5 * a + 0.5) * n;
  let lane = min(floor(x), n - 1.0);
  let lp = abs(2.0 * (x - lane) - 1.0);
  let prof = mix(select(1.0 - smoothstep(0.55, 1.0, abs(a)), 1.0 - smoothstep(0.5, 1.0, lp), n > 1.5), 1.0 - smoothstep(0.2, 1.0, abs(a)), wet);
  // its mean density and the share of the hairs that carries it (a line: at least `line` × the head's own density —
  // its painted powder's, or a sub-pixel one's in its pixel)
  let mean = max(f * M / max(0.55 * w * L, 1e-3), line * min(rho, M / max(0.55 * w * w, 1.0)));
  let cov = clamp(mean / max(rho, 1e-4), 0.03, 1.0);
  let hr = hairRun(fract((lane * 7.0 + seed * 13.0) / 256.0) * 256.0, L * tc + seed * 5.0, size);
  let dry = mix(smoothstep(1.0 - cov - 0.06, 1.0 - cov + 0.06, hr.x), cov, hr.y);
  // (wet: the mean itself, a little more at the head where it left the dot; × 1.3 for the narrower profile)
  let hairs = mix(dry, min(1.3 * cov * (0.85 + 0.3 * hr.x), 1.0), wet);
  let along = mix(1.0, mix(0.55, 0.15, wet), tc) * smoothstep(-0.03, 0.04, t);
  return rho * hairs * prof * along * thin;
}

// a 洇 blot: the wet drop's tile as water spreading on paper leaves it — out to where it reached (its own edge, soft
// as wet powder's is, not a blur), the powder thin and even inside, a little gathered toward the edge as a drying
// drop leaves it; rho its middle's density. (The edge from the tile at its own mip: thresholded at a coarser one,
// magnified, it was a polygon)
fn blotAt(v: u32, uv: vec2f, lod: f32, rho: f32) -> f32 {
  let r = 1.0 / max(rho, 1e-4);
  let a = tile(FAM_BLOT, v, uv, lod).x * r;
  let inside = smoothstep(0.04, 0.3, a);
  let rim = inside * (1.0 - smoothstep(0.25, 0.7, a));
  return rho * (inside * (0.42 + 0.2 * min(a, 1.5)) + 0.3 * rim);
}

@fragment
fn fs_mark(v: VO) -> @location(0) vec4f {
  // (the leaves' second pass draws in the layer's bottom half: their dyes)
  let lower = v.pos.y >= g.res.y;
  let d = v.pos.xy - v.c.xy - select(vec2f(0.0), vec2f(0.0, g.res.y), lower);
  let fam = u32(v.k.x);
  let vr = u32(v.k.y);
  let size = v.m.x;
  let f = v.m.y;
  if (fam == FAM_LEAF) {
    let q = petalUv(d, v.ab.xy, v.ab.zw, v.cs.xy);
    let rho = tileMean(FAM_PETAL, vr).x / max(famOf(FAM_PETAL).w, 1e-3);
    let L = leafPaint(q.xy, vr, petalSt(v.ab.xy, v.ab.zw) * 0.5, v.k.w, v.c.w, v.sn.x, v.sn.y, rho);
    return select(L.top, L.dye, lower) * v.k.z * q.w;
  }
  let F = famOf(fam);
  let mean = tileMean(fam, vr);
  // near: the blot comes in early, while it is still the drop's size, then spreads (×1 … 3) with the same powder
  let kb = smoothstep(0.0, 0.35, v.k.w);
  // (in the storm's snow (v.sn.x) to twice, not three times: a near flake's blot a hand's breadth, not a moon)
  let sp = 1.0 + 2.0 * v.k.w * (1.0 - 0.5 * v.sn.x);
  var head = vec2f(0.0);
  var total = 0.0;
  var wp = vec3f(0.0);
  if (fam >= FAM_PETAL) {
    let q = petalUv(d, v.ab.xy, v.ab.zw, v.cs.xy);
    head = tile(fam, vr, q.xy, q.z) * q.w;
    total = mean.x * 4.0 * abs(v.ab.x * v.ab.w - v.ab.y * v.ab.z);
    if (fam == FAM_PETAL) {
      // a white petal: painted from its shape (whitePetal), at the atlas petal's density; near the lens 洇, its seen
      // face turned from the light greyer (markVO)
      let rhoW = mean.x / max(F.w, 1e-3);
      let pxL = petalSt(v.ab.xy, v.ab.zw) * 0.5 * F.z;
      wp = whitePetal(q.xy, vr, F.z, pxL, size * 1080.0 / g.res.y, v.k.w, v.c.w, v.sn.w);
      head = vec2f(rhoW * wp.x * q.w, 0.0);
    } else if (v.sn.w > 0.0) {
      // a red petal drawn out (她's, coming to the lens): the white petal's shape — its claw, its notch, its thin
      // edge — dyed through below (seen big, its tile's soft round blot read as a red ball)
      let rhoW = mean.x / max(F.w, 1e-3);
      let pxL = petalSt(v.ab.xy, v.ab.zw) * 0.5 * F.z;
      let wr = whitePetal(q.xy, vr, F.z, pxL, size * 1080.0 / g.res.y, 0.0, v.c.w, v.sn.w);
      head = mix(head, vec2f(rhoW * wr.x * q.w, 0.0), smoothstep(0.0, 0.3, v.sn.w));
    }
    // near: the petal's powder spread (its tile at coarser mips: a wet edge, not a blur of the picture)
    if (v.k.w > 0.0 && fam != FAM_PETAL) {
      let wet = tile(fam, vr, q.xy, q.z + 2.5 * v.k.w) * q.w;
      head = mix(head, wet, kb);
    }
  } else {
    // a drop: its tile turned, at the mark's size (smaller as its streak takes its powder; drawn out along its way by
    // v.sn.y, its area kept); near, the 洇 tile; below a pixel, its powder in the pixels it covers
    let el = sqrt(max(v.sn.y, 1.0));
    let rd = vec2f((v.c.z * d.x + v.c.w * d.y) / el, (-v.c.w * d.x + v.c.z * d.y) * el);
    let R = 0.5 * size * F.z * (1.0 - 0.5 * f);
    let lod = max(0.0, log2(TILE / (2.0 * R)));
    var crisp = tile(fam, vr, 0.5 + 0.5 * rd / R, lod);
    // (a clump: two or three smaller dots round it, each its own tile, touching)
    let nc = u32(v.sn.w);
    if (nc > 0u && fam < FAM_PETAL) {
      crisp *= 0.8;
      for (var j = 0u; j < nc; j++) {
        let hj = pcg(vr * 131u + j * 7919u + u32(v.m.z));
        let a = 6.2831853 * (f32(j) / f32(nc) + 0.25 * u01(hj));
        let sj = 0.5 + 0.25 * u01(pcg(hj + 3u));
        let off = (0.75 + 0.3 * u01(pcg(hj + 5u))) * R * vec2f(cos(a), sin(a));
        crisp += tile(fam, (vr + j + 1u) % 8u, 0.5 + 0.5 * (rd - off) / (R * sj), lod + log2(1.0 / sj));
      }
    }
    total = mean.x * size * size * F.z * F.z;
    // a drop seen big: its edge (the sim's bleed along the fibres, a fraction of a millimetre) kept as fine as it was
    // painted, not magnified into a halo
    let rhoF = mean.x / max(F.w, 1e-3);
    crisp.x = mix(crisp.x, rhoF * smoothstep(0.1, 0.5, crisp.x / max(rhoF, 1e-4)), smoothstep(4.0, 12.0, size));
    if (kb > 0.0) {
      let Fb = famOf(FAM_BLOT);
      let Rb = 0.5 * size * Fb.z * sp;
      let mb = tileMean(FAM_BLOT, vr);
      // (its powder thinned as it spreads, but as its reach grows, not its area: a near flake is a large soft dot of
      // white, not a breath of grey — the eye takes the wet blot for the flake)
      let norm = sp * total / max(mb.x * 4.0 * Rb * Rb, 1e-6);
      let lodb = max(0.0, log2(TILE / (2.0 * Rb)));
      crisp = mix(crisp, vec2f(blotAt(vr, 0.5 + 0.5 * rd / Rb, lodb, mb.x / max(Fb.w, 1e-3)) * norm, 0.0), kb);
    }
    let tent = max(0.0, 1.0 - abs(d.x)) * max(0.0, 1.0 - abs(d.y));
    let tiny = vec2f(total, mean.y * size * size * F.z * F.z) * tent;
    head = mix(tiny, crisp, smoothstep(0.8, 1.6, size));
  }
  // fast: part of the powder drawn out along the motion as a dry streak
  let rho = mean.x / max(F.w, 1e-3);
  // (a near one in the storm: its wisp as broad as its spreading head)
  let body = streak(d, v.cs.zw, max(size * 0.9 * (1.0 + 0.6 * kb * v.sn.x), 1.0), f, total, rho, v.m.z, size, v.bend, v.sn.x, v.sn.z);
  var fen = (head.x * (1.0 - f) + body) * v.k.z;
  var fine = head.y * (1.0 - f) * v.k.z;
  var rouge = 0.0;
  if (fam >= FAM_PETAL) {
    // the outline as the painted flowers' 圈: 中墨 to 浓墨, and kept a line as the petal gets small (the tile's thin
    // line, averaged into a coarse mip, would go grey: what it loses to the mip is given back, up to the line's own
    // density — so a 10 px petal is still a dark ring round its white)
    let q = petalUv(d, v.ab.xy, v.ab.zw, v.cs.xy);
    let back = clamp(exp2(0.8 * max(q.z - 0.7, 0.0)), 1.0, 6.0);
    let cap = RIM_CAP * mean.y;
    if (fam == FAM_RED) {
      // 胭脂 the whole petal (the drop at its root alone averages into pink when it is small: a spark of red); large,
      // the same red through it, its tile's own red at the edge over it — a red petal, not a white one with a red
      // ring (seen big, white on the white it read as a ring)
      let small = smoothstep(18.0, 6.0, size);
      let rr = mean.y / max(mean.x, 1e-4);
      fine = fine * mix(3.0, 6.0, small) + fen * rr * mix(12.0, 16.0, small);
      fen = fen * 0.7;
    } else {
      // a white petal: its 双勾 (whitePetal), and the breath of 胭脂 at its claw
      fine = wp.y * (1.0 - f) * v.k.z;
      rouge = wp.z * (1.0 - f) * v.k.z;
    }
  }
  if (fam == FAM_RED) { return vec4f(0.0, fen, 0.0, fine); }
  return vec4f(0.0, fen, fine, rouge);
}

// a petal's reflection: its own shape (the mirrored tile: the 圈 and a little of the white as grey) cut into 4 … 6
// thin level slices, each pushed sideways by the ripple and a little shorter or longer — a broken mirror, about a
// third of the petal's ink, all of it 淡墨 in the paper
@fragment
fn fs_refl(v: VO) -> @location(0) vec4f {
  let d = v.pos.xy - v.c.xy;
  let A = v.ab.xy;
  let B = v.ab.zw;
  let C = v.cs.xy;
  let ext = abs(A) + abs(B) + abs(C);
  let fam = u32(v.k.x);
  let vr = u32(v.k.y);
  // slices over the reflection's height: five (four … six with the seed), each 55 % ink, the rest the water's gap
  let nS = 4.0 + f32(vr % 3u);
  let hs = max(2.0 * ext.y / nS, 1.2);
  let si = floor(d.y / hs);
  let vb = d.y / hs - si;
  let hb2 = pcg((u32(i32(si) + 64) * 2654435761u) ^ (vr * 0x9e3779b9u));
  // (the wind: each slice thrown sideways and shivering, cut short, some gone)
  let shk = v.bend;
  let rip = (0.12 + 0.1 * u01(pcg(hb2 + 3u))) * ext.x * (1.0 + 3.0 * shk);
  let dx = rip * sin(6.2831853 * (g.time * (0.9 + 6.0 * shk) + u01(hb2))) + shk * 0.5 * ext.x * (u01(pcg(hb2 + 5u)) - 0.5);
  let ln = (0.85 + 0.3 * u01(pcg(hb2))) * (1.0 - 0.45 * shk);
  let gone = select(1.0, 0.0, u01(pcg(hb2 + 7u)) < 0.4 * shk);
  let p = vec2f((d.x - dx) / ln, d.y);
  let q = petalUv(p, A, B, C);
  if (fam == FAM_PETAL) {
    // a white petal's: its line as broken level strokes of 淡墨, a little of its white as grey
    let F = famOf(fam);
    let wr = whitePetal(q.xy, vr, F.z, petalSt(A, B) * 0.5 * F.z, max(v.m.x, 12.0) * 1080.0 / g.res.y, 0.0, 0.0, 0.0);
    let band0 = smoothstep(0.0, 0.1, vb) * (1.0 - smoothstep(0.45, 0.55, vb));
    let fade0 = 1.0 - 0.5 * clamp((si + 0.5 * nS) / nS, 0.0, 1.0);
    return vec4f(v.m.w * (0.07 * wr.y / P_LINE + 0.012 * wr.x) * band0 * fade0 * q.w * gone, 0.0, 0.0, 0.0);
  }
  let t = tile(fam, vr, q.xy, q.z) * q.w;
  let mean = tileMean(fam, vr);
  let back = clamp(exp2(0.8 * max(q.z - 0.7, 0.0)), 1.0, 6.0);
  let cap = RIM_CAP * mean.y;
  let ink = cap * (1.0 - exp(-t.y * back * RIM_GAIN / max(cap, 1e-5)));
  let rhoF = mean.x / max(famOf(fam).w, 1e-3);
  let grey = 0.06 * cap * clamp(t.x / max(rhoF, 1e-4), 0.0, 1.0);
  let band = smoothstep(0.0, 0.1, vb) * (1.0 - smoothstep(0.45, 0.55, vb));
  // farther down the water, paler
  let fade = 1.0 - 0.5 * clamp((si + 0.5 * nS) / nS, 0.0, 1.0);
  return vec4f(0.2 * v.m.w * (ink + grey) * band * fade * gone, 0.0, 0.0, 0.0);
}
