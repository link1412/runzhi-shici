// Xuan paper fiber mat (tileable).
//
// Pass 1 (compute `gen`): every fiber is a random walk with slowly varying
// curvature, started inside one periodic tile; it is emitted as SEGS straight
// segments into a storage buffer. Where fibers land follows the floc field
// (fibers clump in the vat) and the bamboo screen (fewer fibers settle over the
// strips → laid lines appear by themselves in transmitted light).
// Pass 2 (render `vs_seg`/`fs_seg`): each segment is expanded to a quad and
// splatted additively into two float targets covering the region of interest
// (ROI, mm). Every segment is drawn in the 3×3 neighbouring tiles so fibers
// crossing a tile edge wrap around and the result tiles seamlessly.
//   target 0: r = fiber mass (sum of coverage)   g = height (fiber profile, mm)
//             b = cos(2θ)·mass                   a = sin(2θ)·mass
//   target 1: r = rims of transparent fibers, weighted by nearness to the top surface
//             g = top mass (coverage weighted by nearness to the top)   b = fibril mass   a = 0
// Each fiber gets a depth in the sheet: deep fibers still add mass and
// thickness, but only fibers near the surface show crisp rims and sheen.
#include "common/noise.wgsl"

const SEGS: u32 = 24u;

struct Gen {
  domain: vec2f, tex: vec2f,       // tile size (mm), target size (texels)
  roiMin: vec2f, roiSize: vec2f,   // splat window (mm)
  flocCells: vec2f, seed: u32, count: u32,
  laidSpacing: f32, chainSpacing: f32, laidStrength: f32, flocStrength: f32,
};

struct Seg {
  a: vec2f, b: vec2f,       // endpoints, mm
  wa: f32, wb: f32,         // apparent widths, mm
  ha: f32, hb: f32,         // thickness (height), mm
  op: f32, typ: f32,        // opacity (mass weight), fiber type
  depth: f32, _p: f32,      // 0 = top surface … 1 = underside
};

@group(0) @binding(0) var<uniform> G: Gen;
@group(0) @binding(1) var<storage, read_write> segs: array<Seg>;

fn rnd(h: ptr<function, u32>) -> f32 {
  *h = pcg(*h);
  return u01(*h);
}
fn gauss(h: ptr<function, u32>) -> f32 {
  let u = max(rnd(h), 1e-7);
  let v = rnd(h);
  return sqrt(-2.0 * log(u)) * cos(6.2831853 * v);
}

// low-frequency flocculation: fibers clump into soft clouds (periodic with the tile)
fn floc(p: vec2f) -> f32 {
  let n = fbmP(p / G.domain * G.flocCells, G.flocCells, 3);
  return clamp(0.5 + 0.9 * n, 0.0, 1.0);
}

// bamboo screen: strips every laidSpacing (paper slightly thinner over them),
// tied by chain threads every chainSpacing
fn screen(p: vec2f) -> f32 {
  let wob = 0.25 * gnoiseP(p / G.domain * vec2f(16.0, 8.0), vec2f(16.0, 8.0));
  let y = fract(p.y / G.laidSpacing + wob * 0.05);
  let laid = exp(-pow((y - 0.5) / 0.16, 2.0));
  let x = fract(p.x / G.chainSpacing + 0.01 * gnoiseP(p / G.domain * 4.0, vec2f(4.0))) - 0.5;
  let chain = exp(-pow(x * G.chainSpacing / 0.25, 2.0));
  return clamp(0.7 * laid + chain, 0.0, 1.0);
}

fn acceptP(p: vec2f) -> f32 {
  let f = floc(p);
  let fl = mix(1.0, 0.15 + 0.85 * f * f, G.flocStrength);
  return fl * (1.0 - 0.3 * G.laidStrength * screen(p));
}

@compute @workgroup_size(64)
fn gen(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= G.count) { return; }
  var h = pcg(i * 9781u + G.seed * 6271u + 17u);

  // families: 0 bark (青檀皮, long stiff ribbons), 1 straw (沙田稻草, short), 2 parenchyma / fines,
  // 3 fibrils (hairs broomed off the bark by the pounding, 打浆). Impurity specks are
  // not part of the tile (they would repeat); the renderer scatters them procedurally.
  let r0 = rnd(&h);
  var typ = 0u;
  if (r0 > 0.34) { typ = 1u; }
  if (r0 > 0.62) { typ = 2u; }
  if (r0 > 0.76) { typ = 3u; }
  // fibrils stand off the surfaces; everything else is spread through the sheet
  var depth = rnd(&h);
  if (typ == 3u) { depth = select(0.0, 1.0, rnd(&h) < 0.5) * 0.9 + 0.05 * rnd(&h); }

  // rejection-sample the start point against floc × screen
  var p = vec2f(rnd(&h), rnd(&h)) * G.domain;
  for (var k = 0; k < 6; k++) {
    if (rnd(&h) < acceptP(p)) { break; }
    p = vec2f(rnd(&h), rnd(&h)) * G.domain;
  }

  // sizes in mm; curl in rad per sqrt(mm) (bark is stiff: long gentle bends)
  var len: f32; var w: f32; var thick: f32; var curl: f32; var op: f32; var mom = 0.85;
  if (typ == 0u) {
    // measured 青檀皮: length 2.18–2.73 mm, width 9.8–12.0 µm (北京林业大学学报)
    len = exp(log(2.45) + 0.40 * gauss(&h));
    w = 0.0085 + 0.0045 * rnd(&h);
    thick = 0.0035 + 0.0015 * rnd(&h);
    curl = 0.10 + 0.16 * rnd(&h);
    op = 1.0;
  } else if (typ == 1u) {
    len = exp(log(0.75) + 0.40 * gauss(&h));
    w = 0.006 + 0.006 * rnd(&h);
    thick = 0.8 * w;
    curl = 0.08 + 0.10 * rnd(&h);
    op = 0.9;
  } else if (typ == 2u) {
    len = 0.03 + 0.09 * rnd(&h);
    w = 0.012 + 0.028 * rnd(&h);
    thick = 0.003 + 0.002 * rnd(&h);
    curl = 1.2;
    mom = 0.5;
    op = 0.5;
  } else {
    len = 0.04 + 0.22 * rnd(&h);
    w = 0.0012 + 0.0020 * rnd(&h);
    thick = w;
    curl = 1.6 + 1.5 * rnd(&h);
    mom = 0.6;
    op = 0.35;
  }
  // a weak preferred direction from the mould shake, mostly isotropic
  var ang = rnd(&h) * 6.2831853;
  if (rnd(&h) < 0.18) { ang = 0.25 * gauss(&h); }
  var dAng = 0.0;
  let segLen = len / f32(SEGS);
  let twist = rnd(&h) * 6.28;
  let twistRate = 1.5 + 3.0 * rnd(&h);

  for (var s = 0u; s < SEGS; s++) {
    // curvature itself wanders (smooth bends, occasional kinks: 青檀's 横节纹), plus a
    // fine waviness: pounded fibers are never straight at the 100 µm scale
    dAng = dAng * mom + gauss(&h) * curl * sqrt(segLen) * (1.0 - mom * 0.5);
    if (typ == 0u && rnd(&h) < 0.006) { dAng += gauss(&h) * 0.45; }
    ang += dAng;
    let wav = 0.06 * sin(f32(s) * 1.7 + twist * 3.0) * select(0.4, 1.0, typ == 0u);
    let q = p + vec2f(cos(ang + wav), sin(ang + wav)) * segLen;
    let t0 = f32(s) / f32(SEGS);
    let t1 = f32(s + 1u) / f32(SEGS);
    let taper0 = smoothstep(0.0, 0.08, t0) * smoothstep(1.0, 0.92, t0) * 0.7 + 0.3;
    let taper1 = smoothstep(0.0, 0.08, t1) * smoothstep(1.0, 0.92, t1) * 0.7 + 0.3;
    // ribbon twist: a bark fiber shows its face (wide, thin) then its edge (narrow, tall)
    var face0 = 1.0; var face1 = 1.0;
    if (typ == 0u) {
      face0 = abs(cos(twist + t0 * len * twistRate));
      face1 = abs(cos(twist + t1 * len * twistRate));
    }
    var sg: Seg;
    sg.a = p; sg.b = q;
    sg.wa = taper0 * mix(thick, w, face0);
    sg.wb = taper1 * mix(thick, w, face1);
    sg.ha = taper0 * mix(w * 0.8, thick, face0);
    sg.hb = taper1 * mix(w * 0.8, thick, face1);
    sg.op = op; sg.typ = f32(typ); sg.depth = depth;
    segs[i * SEGS + s] = sg;
    p = q;
  }
}

// ---------------------------------------------------------------- splat

@group(0) @binding(2) var<storage, read> segsR: array<Seg>;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) p: vec2f,       // mm (tile-shifted)
  @location(1) @interpolate(flat) a: vec2f,
  @location(2) @interpolate(flat) b: vec2f,
  @location(3) @interpolate(flat) w: vec2f,
  @location(4) @interpolate(flat) hgt: vec2f,
  @location(5) @interpolate(flat) op: f32,
  @location(6) @interpolate(flat) typ: f32,
  @location(7) @interpolate(flat) depth: f32,
};

@vertex
fn vs_seg(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let nseg = G.count * SEGS;
  let copy = ii / nseg;
  let s = segsR[ii % nseg];
  let shift = vec2f(f32(copy % 3u) - 1.0, f32(copy / 3u) - 1.0) * G.domain;
  let a = s.a + shift;
  let b = s.b + shift;
  let texel = G.roiSize.x / G.tex.x;
  let hw = 0.5 * max(max(s.wa, s.wb), texel) + 1.5 * texel;
  var o: VO;
  // cull copies that miss the ROI
  let lo = min(a, b) - vec2f(hw);
  let hi = max(a, b) + vec2f(hw);
  if (any(hi < G.roiMin) || any(lo > G.roiMin + G.roiSize)) {
    o.pos = vec4f(2.0, 2.0, 0.0, 1.0);
    return o;
  }
  let d = b - a;
  let L = max(length(d), 1e-6);
  let t = d / L;
  let n = vec2f(-t.y, t.x);
  var c = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let k = c[vi];
  let ext = 1.5 * texel;
  let p = a - t * ext + t * (L + 2.0 * ext) * k.x + n * hw * k.y;
  let ndc = (p - G.roiMin) / G.roiSize * 2.0 - 1.0;
  o.pos = vec4f(ndc.x, -ndc.y, 0.0, 1.0);
  o.p = p;
  o.a = a; o.b = b; o.w = vec2f(s.wa, s.wb); o.hgt = vec2f(s.ha, s.hb); o.op = s.op; o.typ = s.typ; o.depth = s.depth;
  return o;
}

struct FO {
  @location(0) main: vec4f,
  @location(1) extra: vec4f,
};

@fragment
fn fs_seg(v: VO) -> FO {
  let texel = G.roiSize.x / G.tex.x;
  let pa = v.p - v.a;
  let ba = v.b - v.a;
  let hh = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0);
  let dist = length(pa - ba * hh);
  let w = mix(v.w.x, v.w.y, hh);
  // energy-conserving footprint when the fiber is thinner than a texel
  let we = max(w, texel);
  let cov = clamp((0.5 * we - dist) / texel + 0.5, 0.0, 1.0) * (w / we);
  if (cov <= 0.0) { discard; }
  let x = clamp(dist / (0.5 * we), 0.0, 1.0);
  // flattened profile: ribbons are flat-topped, rounded only at the edges
  let height = mix(v.hgt.x, v.hgt.y, hh) * sqrt(max(0.0, 1.0 - x * x * x * x));
  let ang = atan2(ba.y, ba.x);
  let m = cov * v.op;
  // rims of a transparent fiber refract light away: a thin band near |x| = 1,
  // only resolvable when the fiber spans a few texels
  let top = exp(-4.0 * v.depth);
  let rim = smoothstep(0.55, 0.95, x) * cov * clamp(w / (3.0 * texel) - 0.3, 0.0, 1.0) * top;
  var o: FO;
  o.main = vec4f(m, height * cov, cos(2.0 * ang) * m, sin(2.0 * ang) * m);
  o.extra = vec4f(rim * v.op, m * top, select(0.0, cov, v.typ > 2.5), 0.0);
  return o;
}
