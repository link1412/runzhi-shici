// 镜 10: the dawn painted wet-in-wet (host: media/ink-flood.ts ColourBloom). Colour dropped where the sun rises — 藤黄
// with 朱磦, gold — spreads out through the wet sheet along its arrival-time field, thinning as it goes (the same
// colour over more and more paper); the rose (胭脂 with 赭石) carries furthest. Its edge is the paper's: the colour's
// grains caught in the flocs, sparse where it has only just come and thickening behind, a hair of water carried ahead
// along the fibres. The colour's water pushes the wash already on the sheet (the night's) out ahead of it, to pile up at
// its edge (a backrun). Out: (the night taken away — negative where the frill piles it up, gold, rose, coverage),
// premultiplied by the coverage.
#include "common/noise.wgsl"

struct B {
  tau: f32, cell: f32, reach: f32, base: f32,  // the front (T units), the field's cell (mm), how far the fibres carry
                                               // the water ahead (mm), the wash of both laid everywhere it has come
  colour: vec4f,                             // gold: amount, fall-off (T units); rose: amount, fall-off (T units)
  fringe: vec4f,                             // the fringe's width (mm), the grain of its edge (0–1); the backrun's
                                             // frill: its width (mm), how rough its lobes (mm)
  box: vec4f,                                // the field on the sheet: min, size (mm)
  src: vec4f,                                // the source (sheet mm)
};
@group(0) @binding(0) var<uniform> b: B;
@group(0) @binding(1) var field: texture_2d<f32>;                        // T, the front's speed there (mm per unit)
@group(0) @binding(2) var stain: texture_storage_2d<rgba16float, write>;

// the paper's flocs that catch the pigment at p (mm): a speckle, 0 … 1
fn grains(p: vec2f) -> f32 {
  return clamp(0.5 + 0.55 * gnoise(p / 0.45) + 0.35 * gnoise(p / 1.3 + vec2f(3.1, -7.7)), 0.0, 1.0);
}

// the mat's fibres at p (mm): thin streaks along slowly turning directions, two layers crossing — 1 on one
fn fibres(p: vec2f) -> f32 {
  var acc = 0.0;
  for (var k = 0; k < 2; k++) {
    let th = 3.14159 * gnoise(p / 35.0 + vec2f(f32(k) * 7.3, 2.1));
    let c = cos(th);
    let s = sin(th);
    let q = vec2f(c * p.x + s * p.y, -s * p.x + c * p.y);
    let n = gnoise(vec2f(q.x / 2.6, q.y / 0.45) + vec2f(f32(k) * 31.7, 0.0));
    acc = max(acc, pow(1.0 - abs(n), 4.0));
  }
  return acc;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let dim = textureDimensions(field);
  if (id.x >= dim.x || id.y >= dim.y) { return; }
  let q = vec2i(id.xy);
  let tv = textureLoad(field, q, 0).xy;
  // how far behind the front this cell lies (mm)
  let d = (b.tau - tv.x) * tv.y;
  if (d < -b.reach - b.cell) {
    textureStore(stain, q, vec4f(0.0));
    return;
  }
  let p = b.box.xy + (vec2f(id.xy) + 0.5) * b.cell;
  let hair = pow(fibres(p), 1.5) * max(0.0, 0.4 + gnoise(p / 1.3));
  let dF = d + b.reach * hair;
  let a = clamp(dF / b.cell + 0.5, 0.0, 1.0);
  if (a <= 0.0) {
    textureStore(stain, q, vec4f(0.0));
    return;
  }
  // in the order a dawn sky has them, from the front in: the night thinning (where what is left of it and the rose
  // meet, a mauve), the rose, then the gold toward the sun — thinned as it spreads; the base wash everywhere it has come
  let T = tv.x;
  let s = clamp(dF / max(b.fringe.x, 0.5), 0.0, 1.0);
  let caught = smoothstep(1.02 - 1.1 * s, 1.16 - 1.1 * s, grains(p));
  let grain = mix(1.0, 0.25 + 0.75 * caught, b.fringe.y * (1.0 - s));
  let pushed = smoothstep(0.0, 1.0, s) * grain;
  let gold = (b.colour.x * exp(-T / max(b.colour.y, 1e-3)) * smoothstep(0.2, 0.85, s) + b.base * s) * grain;
  let rose = (b.colour.z * exp(-T / max(b.colour.w, 1e-3)) * smoothstep(0.0, 0.45, s) * (1.0 - 0.75 * smoothstep(0.45, 0.95, s)) + b.base * s) * grain;
  // the wash uneven as washes are: thicker here, thinner there
  let mott = 0.75 + 0.5 * clamp(0.5 + 0.7 * fbm(p / 28.0 + vec2f(5.7, -2.3), 3), 0.0, 1.0);
  // the backrun's frill: where the water stopped, the night's wash it pushed out ahead of it piled up — a line just
  // inside the front, its lobes the paper's
  let rough = dF + b.fringe.w * fbm(p / 3.0 + vec2f(2.3, -8.1), 3);
  let frill = select(0.0, smoothstep(-0.5 * b.fringe.z, 0.2 * b.fringe.z, rough) * exp(-max(rough - 0.2 * b.fringe.z, 0.0) / max(b.fringe.z, 0.1)), b.fringe.z > 0.0);
  // (out: how much of the night is taken away, less where the frill piles it up)
  textureStore(stain, q, vec4f(pushed - frill, gold * mott, rose * mott, 1.0) * a);
}
