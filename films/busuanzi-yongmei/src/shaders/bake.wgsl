// A level painted ahead (paint/frame/baked.ts): kept as it ends, with when things came to each cell; and played back
// by developing that end cell by cell as the level's clock passes those times (显影).
//
// Per cell (k = y · W + x), three buffers:
//   fin  the end: out's (wet, coarse, fine, reached) and depth's (coarse × depth, fine × depth, wettest, reached),
//        each pair as two halves (pack2x16float)
//   tim  when its coarse + fine first reached lo and hi of their end, when the water first reached it (out's a), when
//        it first was wet (out's r ≥ wetIn); −1: never
//   wet  the last time it was at least half its wettest, the last time it was wet at all (r ≥ 0.05), as halves; its
//        wettest
//
//   capture   the sim's end into fin; tim and wet cleared            (bake, once the sim has run to its end)
//   time      a pack of the sim at b.t noted into tim and wet         (bake, the second run, after each pack)
//   develop   out and depth's base levels at b.t                      (playback, a frame)
//
// Played back, a cell's clock may be taken back (painted.ts: the wind that blows the dusk off the paper, the light
// leaving the cliff): fronts — lines on the level's sheet moving along their direction — take each cell they have
// passed back along its own clock, k s for every mm it lies behind them, so the painting comes off in the order it
// went on (the last layer first), cell by cell as each front reaches it.

#include "common/noise.wgsl"

struct B {
  t: f32,
  end: f32,
  lo: f32,
  hi: f32,
  eps: f32,
  wetIn: f32,
  cell: f32,                 // the grid's cell (mm) and its corner on the sheet (mm): where a cell is, for the fronts
  dryBack: f32,              // > 0.5: a cell taken back shows no water (light leaving, not rain)
  origin: vec2f,
  rag: f32,                  // how ragged the fronts are (mm) and the scale of their rag (mm)
  ragScale: f32,
  f0: vec4f,                 // a front: its direction (unit), where it is (mm along it), s taken back per mm behind it
  f1: vec4f,                 //   (k = 0: none)
};

@group(0) @binding(0) var ink: texture_2d<f32>;
@group(0) @binding(1) var dep: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> fin: array<vec4u>;
@group(0) @binding(3) var<storage, read_write> tim: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> wet: array<vec2u>;
@group(0) @binding(5) var outInk: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var outDep: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var<uniform> b: B;

@compute @workgroup_size(16, 16)
fn capture(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(ink);
  if (id.x >= n.x || id.y >= n.y) { return; }
  let p = vec2i(id.xy);
  let k = id.y * n.x + id.x;
  let o = textureLoad(ink, p, 0);
  let d = textureLoad(dep, p, 0);
  fin[k] = vec4u(pack2x16float(o.rg), pack2x16float(o.ba), pack2x16float(d.rg), pack2x16float(d.ba));
  tim[k] = vec4f(-1.0);
  wet[k] = vec2u(pack2x16float(vec2f(-1.0)), 0u);
}

@compute @workgroup_size(16, 16)
fn time(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(ink);
  if (id.x >= n.x || id.y >= n.y) { return; }
  let p = vec2i(id.xy);
  let k = id.y * n.x + id.x;
  let t = b.t;
  let o = textureLoad(ink, p, 0);
  let f = fin[k];
  let F = unpack2x16float(f.x).y + unpack2x16float(f.y).x;
  let v = o.g + o.b;
  var a = tim[k];
  if (F > b.eps) {
    if (a.x < 0.0 && v >= b.lo * F) { a.x = t; }
    if (a.y < 0.0 && v >= b.hi * F) { a.y = t; }
  }
  if (a.z < 0.0 && o.a >= 0.5) { a.z = t; }
  let r = min(o.r, 1.0);
  if (a.w < 0.0 && r >= b.wetIn) { a.w = t; }
  tim[k] = a;
  let w = wet[k];
  var hd = unpack2x16float(w.x);
  let pk = max(unpack2x16float(w.y).x, r);
  if (pk > 0.05 && r >= 0.5 * pk) { hd.x = t; }
  if (r >= 0.05) { hd.y = t; }
  wet[k] = vec2u(pack2x16float(hd), pack2x16float(vec2f(pk, 0.0)));
}

fn ramp(a: f32, c: f32, x: f32) -> f32 {
  return clamp((x - a) / max(c - a, 1e-4), 0.0, 1.0);
}

// how far the fronts have taken a cell at p (sheet mm) back along its clock (s)
fn takenBack(p: vec2f) -> f32 {
  if (b.f0.w <= 0.0 && b.f1.w <= 0.0) { return 0.0; }
  let rag = b.rag * (gnoise(p / b.ragScale + vec2f(3.1, 7.7)) + 0.5 * gnoise(p / (0.37 * b.ragScale) + vec2f(5.3, 1.7)));
  var k = 0.0;
  if (b.f0.w > 0.0) { k = max(k, b.f0.w * (b.f0.z - dot(p, b.f0.xy) + rag)); }
  if (b.f1.w > 0.0) { k = max(k, b.f1.w * (b.f1.z - dot(p, b.f1.xy) + rag)); }
  return k;
}

// a cell at b.t (less what the fronts have taken back): its ink on the straight line through lo at its lo time and hi
// at its hi time; its water mark from when the water came; its wetness up as it came (over 50 ms), held, eased to half
// by its half-dry time, down to a trace by its dry time, gone 0.2 s after; at the end, the end
@compute @workgroup_size(16, 16)
fn develop(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(outInk);
  if (id.x >= n.x || id.y >= n.y) { return; }
  let k = id.y * n.x + id.x;
  let back = takenBack(b.origin + (vec2f(id.xy) + 0.5) * b.cell);
  let t = b.t - max(back, 0.0);
  let f = fin[k];
  let o0 = unpack2x16float(f.x);
  let o1 = unpack2x16float(f.y);
  let d0 = unpack2x16float(f.z);
  let d1 = unpack2x16float(f.w);
  let a = tim[k];
  let w = wet[k];
  let hd = unpack2x16float(w.x);
  let pk = unpack2x16float(w.y).x;
  let done = t >= b.end;
  var c = select(0.0, 1.0, done);
  if (a.x >= 0.0 && !done) {
    c = clamp(b.lo + (b.hi - b.lo) * (t - a.x) / max(max(a.y, a.x) - a.x, 1e-3), 0.0, 1.0);
    // (into the end over the clock's last half second, so the end does not jump — nor a front's first touch)
    c = mix(c, 1.0, smoothstep(b.end - 0.5, b.end, t));
  }
  let reached = select(0.0, o1.y, done || (a.z >= 0.0 && t >= a.z));
  var r = 0.0;
  var soak = 0.0;
  if (a.w >= 0.0 && t >= a.w) {
    let tW = a.w;
    let tH = max(hd.x, tW);
    let tD = max(hd.y, tH);
    soak = ramp(tW, tW + 0.05, t);
    if (t < tH) {
      let e = ramp(tW + 0.7 * (tH - tW), tH, t);
      r = pk * soak * (1.0 - 0.5 * e * e * (3.0 - 2.0 * e));
    } else if (t < tD) {
      r = mix(0.5 * pk, 0.05, ramp(tH, tD, t));
    } else {
      r = 0.05 * (1.0 - ramp(tD, tD + 0.2, t));
    }
  }
  if (done) {
    r = o0.x;
    soak = 1.0;
  }
  if (back > 0.0 && b.dryBack > 0.5) {
    r = 0.0;
  }
  let p = vec2i(id.xy);
  textureStore(outInk, p, vec4f(r, o0.y * c, o1.x * c, reached));
  textureStore(outDep, p, vec4f(d0.x * c, d0.y * c, d1.x * soak, reached));
}
