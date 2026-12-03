// Pigments in the ink sim's water (films/busuanzi-yongmei/docs/brush/DESIGN.md B8; films/busuanzi-yongmei/docs/DESIGN.md §4.2–4.3), run by
// packages/engine/src/media/pigment.ts as a source of the ink sim (media/ink.ts InkSource). Up to four pigments, a channel each
// (vec4), ride the sim's own water: by each lattice link's net water flux this step, donor-cell upwind as the
// sim moves its ink — the flux recomputed here from the same populations, ρ and cell properties flowStep used
// (the sim itself is left as it is), symmetric per link, so the pigment is conserved. How each leaves the water
// is its kind's:
//   dye (胭脂, 花青, 藤黄): dissolved. It goes where the pore water goes and stains the fibres it passes —
//     fast where they are clean, slower as they fill (Langmuir) — so it is deepest where it entered and fades
//     outward. What is still in the water when the pores empty dries where it is: where evaporation draws the
//     water, at the edge, a dark line. Passing through or under particles lying on the face (wet, they lie in the
//     water filling the sheet's top), it dyes them too (粉 turns pink: a lake).
//   particles (石青, 石绿, 朱砂, 赭石; 粉): too coarse for the pores of 生宣 — strained out on the face as their
//     water soaks in, and settling out of standing water onto it; the few that get in are caught by the fibres.
//     On the face they lie in the paper's hollows (granulation: at render, shaders/yongmei/pigment_sheet.wgsl).
//   粉 (蛤粉) is a particle: white, opaque on the face, and a host for dyes.
// 撞粉 comes of these. Water dropped into a damp wash soaks in under its head and pushes the pore water (and
// the dye in it) out ahead of it; the dye stains the fibres on its way, deepest near the drop and fading out,
// and stops where the pushing water stops — a hard edge, darker still as the edge dries first.
//
// Per cell, one pigment per channel:
//   pSurf            in the standing water on the face (whose water is the ink sim's surf.x)
//   pFlow (×2)       in the mat's pore water (whose water is the ink sim's ρ); read one, write the other
//   pDep [0, N)      bound in the mat;  [N, 2N) the same × its depth (share of the thickness from the face);
//        [2N, 3N)    lying on the face; [3N, 4N) bookkeeping (x: the film's water before the flow; y: before
//                    the other sources laid theirs)
// Each ink step, around the ink sim's own passes (pigment.ts):
//   pigPre       (before flowStep) the film's water
//   pigFlow      (after it) the film's share the flow soaked in goes into the mat (particles strained onto the
//                face, dye passing them dyes them); the pore water's pigment moves with the link fluxes; it binds
//                (stain, catch, strand as the pores empty); the film's particles settle, its dye dyes the
//                particles on the face
//   pigBead*     (after the sim's beads) the film's pigment shared out over each bead, as the sim shares its
//                water and ink; pigMark: the film's water before the other sources
//   pigCarry     (after them) the water a brush laid carries the brush's pigment
//   pigSource    drops and washes of pigment: their water onto the film (surf.x), their pigment with it
// and once, after the sim's prep: pigSize — the sheet's sizing (a petal's outline drawn in glue-rich ink, or the
// patch's edge): beyond it the paper does not wet.

struct PigU {
  W: u32, H: u32, N: u32, nSrc: u32,
  dt: f32, fixDry: f32, beadWet: f32, pad0: f32,     // s per step; ink binding as pores empty; a bead's least water
  simMin: vec2f, simSize: vec2f,                     // mm
  strain: vec4f,     // share strained onto the face as its water soaks in (particles ≈ 1, dyes 0)
  settle: vec4f,     // settling out of standing water onto the face (1/s)
  stain: vec4f,      // binding to clean fibres from the pore water (1/s)
  cap: vec4f,        // what one cell's fibres hold (amount, at average fibre density)
  filt: vec4f,       // the fibres' catch per cell the pore water carries it
  lake: vec4f,       // a dye's share caught passing through particles on the face, per unit of host there
  lakeRate: vec4f,   // a dye's binding, in standing water, to particles on the face (1/s per unit of host)
  host: vec4f,       // how much each pigment lying on the face takes up dye (粉 1)
  kr: vec4f,         // the sim's relative permeability (InkParams krMin, krLo, krHi), 0
  carry: vec4f,      // pigment per unit water the other sources (a brush) lay this step
  lakeCap: vec4f,    // the most of a dye the particles on the face take up, per unit of host there (Langmuir)
  lakeOff: vec4f,    // … and how fast they give it back to the water around them (1/s): taken up and given back,
                     // they hold more where the water is richer in it — deep by the drop, paler out, and a front
                     // that sharpens itself as it goes (chromatography with a Langmuir isotherm)
  src: array<vec4f, 96>,   // per source (3 vec4): (x, y mm, radius mm, water per cell), pigment per unit water,
                           // (first step, steps, shape 0 drop / 1 wash, a wash's reach mm)
};
@group(0) @binding(0) var<uniform> P: PigU;
@group(0) @binding(1) var<storage, read> fIn: array<f32>;         // the populations this step's flow read
@group(0) @binding(2) var<storage, read> rhoIn: array<vec4f>;     // ρ, mx, my, pinned before it
@group(0) @binding(3) var<storage, read> rhoV: array<vec4f>;      // … and after it
@group(0) @binding(4) var<storage, read_write> surf: array<vec4f>; // the ink sim's film: water, ink, ink, drizzle
@group(0) @binding(5) var<storage, read> stat: array<vec4f>;      // the ink sim's static cell properties ([0, N):
                                                                  // wicking per link axis; [N, 2N): capacity, pin
                                                                  // threshold, fibre density, blocking)
@group(0) @binding(6) var<storage, read> pfIn: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> pfOut: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> pSurf: array<vec4f>;
@group(0) @binding(9) var<storage, read_write> pDep: array<vec4f>;
@group(0) @binding(10) var<storage, read> clockR: array<u32>;
// beads (the ink sim's labels and sums: root per wet cell, cells per bead at root·8 + 6) and the pigment sums
@group(0) @binding(11) var<storage, read> label: array<u32>;
@group(0) @binding(12) var<storage, read> beadAcc: array<u32>;
@group(0) @binding(13) var<storage, read_write> pAcc: array<atomic<u32>>;
// the sheet's edge: signed distance (mm) from the sized outline, negative inside
@group(0) @binding(14) var<storage, read> edge: array<f32>;
@group(0) @binding(15) var<storage, read_write> statW: array<vec4f>;

const EX = array<i32, 9>(0, 1, 0, -1, 0, 1, -1, -1, 1);
const EY = array<i32, 9>(0, 0, 1, 0, -1, 1, 1, -1, -1);
const OPP = array<u32, 9>(0u, 3u, 4u, 1u, 2u, 7u, 8u, 5u, 6u);
const AXIS = array<u32, 9>(0u, 0u, 1u, 0u, 1u, 2u, 3u, 2u, 3u);

fn idx(x: i32, y: i32) -> u32 { return u32(y) * P.W + u32(x); }
// the particles on the face as a host for dye: their amount × how much each takes up, and the room left on them
// for each dye (Langmuir, as the fibres': as they fill, they take up less)
fn hostOf(face: vec4f) -> f32 { return dot(face, P.host); }
fn lakeRoom(face: vec4f) -> vec4f {
  return clamp(vec4f(1.0) - face / max(P.lakeCap * hostOf(face), vec4f(1e-6)), vec4f(0.0), vec4f(1.0));
}
fn inside(x: i32, y: i32) -> bool { return x >= 0 && y >= 0 && x < i32(P.W) && y < i32(P.H); }
fn cellMm(x: i32, y: i32) -> vec2f { return P.simMin + (vec2f(f32(x), f32(y)) + 0.5) / vec2f(f32(P.W), f32(P.H)) * P.simSize; }

// ------------------------------------------------------------------ the sheet's edge (once, after the sim's prep)

@compute @workgroup_size(16, 16)
fn pigSize(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  if (edge[k] <= 0.0) { return; }
  // beyond the outline: a dry cell there never opens to its neighbours' water
  var s = statW[P.N + k];
  s.y = 1e3;
  statW[P.N + k] = s;
}

// ------------------------------------------------------------------ the pore water and the film

@compute @workgroup_size(16, 16)
fn pigPre(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  var b = pDep[3u * P.N + k];
  b.x = surf[k].x;
  pDep[3u * P.N + k] = b;
}

@compute @workgroup_size(16, 16)
fn pigFlow(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let N = P.N;
  let me = rhoIn[k];
  let st = stat[N + k];
  let myWick = stat[k];
  let sMe = me.x / st.x;
  // the pore water's pigment moves as flowStep moved its ink: by each link's net flux J = (1 − b)(f_in − f_out),
  // from upwind (the same link transmission b, from the same state)
  let own = pfIn[k];
  let cMe = select(vec4f(0.0), own / me.x, me.x > 1e-6);
  var pf = own;
  for (var i = 1u; i < 9u; i++) {
    let sx = x - EX[i]; let sy = y - EY[i];
    if (!inside(sx, sy)) { continue; }
    let sk = idx(sx, sy);
    let ms = rhoIn[sk];
    let stS = stat[N + sk];
    let open = me.w < 0.5 && ms.w < 0.5;
    let sUp = clamp(max(sMe, ms.x / stS.x), 0.0, 1.0);
    let ax = AXIS[i];
    let wk = 0.5 * (myWick[ax] + stat[sk][ax]);
    let kr = mix(P.kr.x, 1.0, smoothstep(P.kr.y * wk, min(P.kr.z * wk, 1.0), sUp));
    let b = select(1.0, 1.0 - (1.0 - 0.5 * (st.w + stS.w)) * kr, open);
    let J = (1.0 - b) * (fIn[i * N + sk] - fIn[OPP[i] * N + k]);
    if (J > 0.0) {
      pf += J * select(vec4f(0.0), pfIn[sk] / ms.x, ms.x > 1e-6);
    } else {
      pf += J * cMe;
    }
  }
  pf = max(pf, vec4f(0.0));
  // the film's share the flow soaked in: particles strained onto the face; dye passing through the
  // particles lying there dyes them on its way into the mat
  let s0 = pDep[3u * N + k].x;
  let s1 = surf[k].x;
  let frac = select(0.0, clamp(1.0 - s1 / s0, 0.0, 1.0), s0 > 0.0);
  var film = pSurf[k];
  let soak = film * frac;
  film -= soak;
  var face = pDep[2u * N + k];
  let strained = soak * P.strain;
  let dyed = (soak - strained) * (vec4f(1.0) - exp(-P.lake * hostOf(face) * lakeRoom(face)));
  face += strained + dyed;
  pf += soak - strained - dyed;
  let m = rhoV[k];
  // the particles on the face lie in the water that fills the sheet's top: the pore water's dye passing under and
  // among them dyes them as the standing water's does (粉 tinted where the dyed water goes, not only where it fell)
  let wetTop = clamp(m.x / st.x, 0.0, 1.0);
  let lp = pf * (vec4f(1.0) - exp(-P.lakeRate * hostOf(face) * lakeRoom(face) * P.dt * wetTop));
  let back = select(vec4f(0.0), face * (vec4f(1.0) - exp(-P.lakeOff * P.dt * wetTop)), P.lakeOff > vec4f(0.0));
  pf += back - lp;
  face += lp - back;
  // the pore water's pigment binds: dye to the fibres (Langmuir: as they fill, less), stray particles caught
  let held = pDep[k];
  let room = clamp(vec4f(1.0) - held / max(P.cap * st.z, vec4f(1e-6)), vec4f(0.0), vec4f(1.0));
  let speed = length(m.yz) / max(m.x, 1e-4);
  let bind = pf * (vec4f(1.0) - exp(-(P.stain * P.dt + P.filt * speed) * room));
  // as the pores empty what is left in their water is stranded (fixStep's rule for ink); a cell dried out keeps it
  // all. The water leaves by the face, so a dye still dissolved goes up with it and dries there — onto the
  // particles lying on the face if there are any, else on the fibres' tops; particles stay where they are
  let full0 = min(me.x, st.x);
  let lossRate = select(0.0, max(full0 - min(m.x, st.x), 0.0) / full0, full0 > 1e-6);
  var strand = (pf - bind) * clamp(P.fixDry * lossRate, 0.0, 1.0);
  if (m.x < 1e-4) { strand = pf - bind; }
  pf = max(pf - bind - strand, vec4f(0.0));
  pfOut[k] = pf;
  let dye = select(vec4f(0.0), vec4f(1.0), P.stain > vec4f(0.0));
  let up = strand * dye * select(0.0, 1.0, hostOf(face) > 1e-3);
  face += up;
  pDep[k] = held + bind + strand - up;
  // (bound through the share of the thickness the water has wetted, at its middle; stranded dye at the face)
  pDep[N + k] += (bind + strand * (vec4f(1.0) - dye)) * 0.5 * clamp(max(me.x, m.x) / st.x, 0.0, 1.0);
  // standing water: its particles settle onto the face, its dye dyes the particles lying there
  if (s1 > P.beadWet) {
    let settled = film * (vec4f(1.0) - exp(-P.settle * P.dt));
    film -= settled;
    face += settled;
    let lk = film * (vec4f(1.0) - exp(-P.lakeRate * hostOf(face) * lakeRoom(face) * P.dt));
    film -= lk;
    face += lk;
  }
  pSurf[k] = film;
  pDep[2u * N + k] = face;
}

// ------------------------------------------------------------------ beads: the film's pigment shared out
// (as the ink sim's beadSum / beadShare: 64-bit fixed point, stochastic rounding — the sums do not depend on
// the order the cells add in)

const FX_P = 67108864.0;

fn pcg(v: u32) -> u32 {
  let st = v * 747796405u + 2891336453u;
  let w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u;
  return (w >> 22u) ^ w;
}
fn dither(k: u32, salt: u32) -> f32 { return f32(pcg(k ^ pcg(clockR[0] * 5u + salt + 17u)) >> 8u) / 16777216.0; }
fn accAdd(slot: u32, v: f32, d: f32) {
  let q = u32(max(v, 0.0) + d);
  let old = atomicAdd(&pAcc[slot], q);
  if (old + q < old) { atomicAdd(&pAcc[slot + 1u], 1u); }
}
fn accGet(slot: u32) -> f32 { return f32(atomicLoad(&pAcc[slot + 1u])) * 4294967296.0 + f32(atomicLoad(&pAcc[slot])); }
// the bead cell k is in (its root), or none (a lone cell keeps its own)
fn beadOf(k: u32) -> u32 {
  if (surf[k].x <= P.beadWet) { return 0xffffffffu; }
  let r = label[k];
  return select(0xffffffffu, r, beadAcc[r * 8u + 6u] > 1u);
}

@compute @workgroup_size(16, 16)
fn pigBeadClear(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  for (var j = 0u; j < 8u; j++) { atomicStore(&pAcc[k * 8u + j], 0u); }
}

@compute @workgroup_size(16, 16)
fn pigBeadSum(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let r = beadOf(k);
  if (r == 0xffffffffu) { return; }
  let p = pSurf[k];
  for (var c = 0u; c < 4u; c++) { accAdd(r * 8u + 2u * c, p[c] * FX_P, dither(k, c)); }
}

@compute @workgroup_size(16, 16)
fn pigBeadShare(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let r = beadOf(k);
  if (r == 0xffffffffu) { return; }
  let n = f32(beadAcc[r * 8u + 6u]) * FX_P;
  pSurf[k] = vec4f(accGet(r * 8u), accGet(r * 8u + 2u), accGet(r * 8u + 4u), accGet(r * 8u + 6u)) / n;
}

// ------------------------------------------------------------------ sources

// the film's water before the other sources lay theirs
@compute @workgroup_size(16, 16)
fn pigMark(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  var b = pDep[3u * P.N + k];
  b.y = surf[k].x;
  pDep[3u * P.N + k] = b;
}

// after them: the water they laid carries the brush's pigment
@compute @workgroup_size(16, 16)
fn pigCarry(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let w = surf[k].x - pDep[3u * P.N + k].y;
  if (w > 0.0) { pSurf[k] += w * P.carry; }
}

@compute @workgroup_size(16, 16)
fn pigSource(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let step = f32(clockR[0]);
  let mm = cellMm(x, y);
  var w = 0.0;
  var p = vec4f(0.0);
  for (var i = 0u; i < P.nSrc; i++) {
    let a = P.src[3u * i];
    let c = P.src[3u * i + 1u];
    let t = P.src[3u * i + 2u];
    if (step < t.x || step >= t.x + t.y) { continue; }
    var share = 0.0;
    if (t.z < 0.5) {
      // a drop laid on: a dome over its footprint (inside the sheet's outline: the sizing beyond it repels it)
      let r = length(mm - a.xy) / a.z;
      share = select(0.0, max(1.0 - r * r, 0.0), edge[k] < 0.0);
    } else {
      // a wash: even inside the outline, thinning over the last a.z mm before it (within t.w mm of its centre)
      share = smoothstep(0.0, a.z, -edge[k]) * select(0.0, 1.0, length(mm - a.xy) < t.w);
    }
    let dw = a.w * share / t.y;
    w += dw;
    p += dw * c;
  }
  if (w <= 0.0) { return; }
  var s = surf[k];
  s.x += w;
  surf[k] = s;
  pSurf[k] += p;
}

// ------------------------------------------------------------------ render export

// on the face (lying there and in the standing water), in the mat (bound and in the pore water), the mat's
// pigment × its depth — per pigment
@group(1) @binding(0) var outFace: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var outMat: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var outMatZ: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(16, 16)
fn pigPack(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let N = P.N;
  let pf = pfIn[k];
  let w = clamp(rhoV[k].x / max(stat[N + k].x, 1e-6), 0.0, 1.0);
  textureStore(outFace, vec2i(x, y), pDep[2u * N + k] + pSurf[k]);
  textureStore(outMat, vec2i(x, y), pDep[k] + pf);
  textureStore(outMatZ, vec2i(x, y), pDep[N + k] + pf * 0.5 * w);
}
