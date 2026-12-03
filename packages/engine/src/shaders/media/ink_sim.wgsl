// Ink in absorbent paper (MoXi lineage: Chu & Tai 2005), on a D2Q9 lattice.
//
// Layers per cell:
//   surface : water and ink sitting on the sheet (drops, brush)            surf  (ws, inkC, inkF, drizzle so far)
//   flow    : water moving inside the fiber mat = the lattice density ρ;   f[9]  + flow (ρprev, inkC, inkF, solute)
//             ink suspended in it, coarse (carbon, filtered out by fibers) and
//             fine (glue + finest carbon, travels with the water → 墨晕 halo)
//             solute: matter the water dissolves out of the fibers it first wets; it rides the front
//             and is left at the stain's furthest extent when that dries — the tide line (水渍线)
//   fixed   : ink bound to fibers                                         fixd  (inkC, inkF, solute, wetMax)
//   depth   : (opt-in) where in the sheet's thickness the bound ink sits    fixd[N + k]  (inkC·z, inkF·z, bound C, F)
//             (passes of its own around the flow and the fixation — depthPre/Mid/Post — run only if asked)
//
// Per step:  pin  → which dry cells refuse water (no neighbour above the paper's pinning threshold)
//            vapor→ humidity of the air over the sheet (coarse grid); evaporation follows it
//            flow → pull-stream with per-link blocking (fiber tensor → anisotropic wicking), surface
//                   absorption, evaporation (faster at a stain's rim), MoXi collision. Ink moves
//                   with each link's net water flux (upwind), so water and ink are both conserved
//                   exactly; a pinned cell is a wall for its links (bounce-back).
//                   Link transmission grows steeply with saturation (relative permeability), which
//                   is what keeps a stain saturated behind a sharp front.
//            fix  → drops land on the surface; ink binds to fibers as the water leaves
//            (unlike MoXi, the equilibrium keeps the momentum except in thin films, so the
//            spreading speed is set by the paper's blocking — Darcy friction — not by the collision)
// D2Q9: e0 (0,0); e1..4 (1,0) (0,1) (-1,0) (0,-1); e5..8 (1,1) (-1,1) (-1,-1) (1,-1). y grows downward.

struct SimU {
  W: u32, H: u32, N: u32, step: u32,
  omega: f32, evapRate: f32, evapIdle: f32, absorb: f32,
  capBase: f32, capFiber: f32, blockBase: f32, blockAniso: f32,
  pinScale: f32, fixBase: f32, filterC: f32, filterF: f32,
  simMin: vec2f, simSize: vec2f,        // sim domain, paper mm
  paperMin: vec2f, paperSize: vec2f,    // paper texture ROI, mm
  dt: f32, nDrops: u32, fixDry: f32, blockGrain: f32,
  suction: f32, vmax: f32, thinFilm: f32, krMin: f32,
  krLo: f32, krHi: f32, head: f32, lambdaC: f32,
  lambdaF: f32, pinDiag: f32, wickGrain: f32, capInkC: f32,
  capInkF: f32, wickAniso: f32, solute: f32, lambdaZ: f32,
  vapD: f32, vapK: f32, vapTau: f32, dryStart: f32,   // vapour layer; drying ramp (steps)
  dryRamp: f32, aggC: f32, pinNoise: f32, waterMm: f32,
  maxDur: f32, cellNoise: f32, rainDur: f32, rainVol: f32,  // longest landing window of any drop (steps); per-cell grain;
                                                          // drizzle: how long it falls (s), one droplet (mm³)
  rainMin: vec2f, rainSize: vec2f,      // drizzle map domain, paper mm (size 0: none)
  rainRate: f32, fixLapse: f32, pad5: f32, pad6: f32,   // drizzle: saturation it brings per second;
                                                          // ink binding once the time-lapse is on (1/s)
};

struct Drop {
  pos: vec2f,       // mm
  radius: f32,      // mm: footprint (laid on) / furthest spread of the sheet (impact)
  water: f32,       // water delivered per cell at the centre (lattice density units; laid-on drops)
  inkC: f32, inkF: f32, t0: f32, dur: f32,   // ink loads (per unit water), landing window in steps
  vel: f32,         // impact speed, mm/ms (= m/s); 0: laid on the sheet
  R: f32,           // radius of the falling drop, mm
  seed: f32,
  oblique: f32,     // a slanting impact (wind): its stain's elongation toward +x (−: toward −x); 0 none
};

// ---- a drop striking the sheet
// A raindrop (1.35 mm, 4 m/s: We ≈ 300, Re ≈ 5400) does not sit down as a bead. Its body sinks at
// about the impact speed while a thin sheet shoots out from under it, r = √(3Rvt) early on (Riboux
// & Gordillo 2014), slowing to the furthest spread β ≈ 0.87 Re^⅕ − 0.40 Re^⅖ We^-½ ≈ 4 radii
// (Roisman 2009) within a few ms. The sheet's edge gathers into a rim; on a rough sheet the rim is
// unstable (fingers) and the contact line throws off fine droplets (prompt splash — paper is too
// rough for a corona). Paper drinks next to nothing during those milliseconds, so the stain starts
// from the sheet's fingered outline. Shared by the sim (where the water lands) and the renderer
// (the shape of the splash between sim steps).

// Everything random about a splash comes from integer hashes of the drop's seed, so the host can
// reproduce it exactly (the satellites it adds as drops of their own, the spray it draws).
fn rndU(key: u32, j: u32) -> f32 { return f32(pcg(key * 2654435769u + pcg(j)) >> 8u) / 16777216.0; }

const NF = 16u;        // fingers: N ≈ 1.14 (We Re^½)^¼ ≈ 14 for this drop (Marmanis & Thoroddsen 1996)
// The rim and the fingers are liquid cylinders, the fingers' tips beads, all with the advancing
// contact angle ≈ 110°: a section is a circle of radius b whose centre stands κb above the sheet.
const RIM_K = 0.34;    // κ = −cos 110°
const RIM_A = 2.2376;  // section area / b²  (π − β + sin β cos β, cos β = κ)
const RIM_X = 0.9404;  // half-width of its footprint / b  (sin β)
const BULB_V = 3.1213; // a bead's volume / b³  (π (1 + κ)² (2 − κ) / 3)

fn lamellaR(dr: Drop, tau: f32) -> f32 {        // mm, τ in ms since contact
  if (tau <= 0.0) { return 0.0; }
  return dr.radius * tanh(sqrt(3.0 * dr.R * dr.vel * tau) / dr.radius);
}

// the sheet's edge is never a circle: a slow wobble of low modes
fn rimR(dr: Drop, th: f32, tau: f32) -> f32 {
  let key = u32(dr.seed);
  var s = 0.0;
  for (var m = 2u; m <= 5u; m++) {
    s += cos(f32(m) * th + 6.2831853 * rndU(key, 100u + m)) * (0.3 + 0.7 * rndU(key, 110u + m)) / f32(m);
  }
  return lamellaR(dr, tau) * (1.0 + 0.05 * smoothstep(0.2, 1.5, tau) * s);
}

// The body: at first the drop just sinks into its own sheet at the impact speed (a truncated sphere),
// then, past ~0.6 R/v, it flattens more and more slowly into a widening dome that drains into the
// sheet over a few R/v. A spherical cap of height hc and base radius a — returns (hc, a).
fn bodyCap(dr: Drop, tau: f32) -> vec2f {
  let x = dr.vel * max(tau, 0.0) / dr.R;
  if (x <= 0.6) {
    let hc = (2.0 - x) * dr.R;
    return vec2f(hc, sqrt(hc * (2.0 * dr.R - hc)));
  }
  return dr.R * vec2f(1.4 * exp(-(x - 0.6) / 1.4), 0.9165 + 0.5 * (1.0 - exp(-(x - 0.6) / 1.5)));
}

fn bodyVol(dr: Drop, tau: f32) -> f32 {          // mm³ still above the sheet
  let c = bodyCap(dr, tau);
  return PI * c.x * (3.0 * c.y * c.y + c.x * c.x) / 6.0;
}

// The decelerating rim is Rayleigh–Taylor unstable: fingers grow out of it while it slows, their tips
// swell into beads, and the long ones pinch the bead off, which slides on a little and stays as a
// satellite dot beyond the stain.
struct Finger { th: f32, len: f32, w: f32, pinch: f32, slide: f32, };

// How strongly the rim fingers: the splashing parameter K = We·Oh^−0.4 (Mundo, Sommerfeld & Tropea
// 1995) — ≈ 3000 for the lab's raindrop (R 0.68 mm at 4 m/s: on a rough sheet, fingers and pinched-off
// satellites), a few hundred for drizzle, which only spreads.
fn fingering(dr: Drop) -> f32 {
  let D = 2e-3 * dr.R;
  let we = 1000.0 * dr.vel * dr.vel * D / 0.072;
  let oh = 1e-3 / sqrt(1000.0 * 0.072 * D);
  return smoothstep(900.0, 2400.0, we * pow(oh, -0.4));
}

fn fingerOf(dr: Drop, j: u32) -> Finger {
  let key = u32(dr.seed);
  let a = rndU(key, 8u * j + 1u);
  let fk = fingering(dr);
  var f: Finger;
  f.th = (f32(j) + 0.85 * (rndU(key, 8u * j) - 0.5)) * 6.2831853 / f32(NF);
  f.len = fk * dr.radius * (0.05 + 0.24 * a * sqrt(a));   // short ones and a few that reach out
  f.w = fk * (0.5 + 0.4 * rndU(key, 8u * j + 2u));
  f.pinch = select(1e9, 1.6 + 2.4 * rndU(key, 8u * j + 3u), a > 0.72 && fk > 0.6);
  f.slide = dr.radius * (0.05 + 0.1 * rndU(key, 8u * j + 4u));
  return f;
}

fn growth(tau: f32) -> f32 { return smoothstep(0.4, 2.6, tau); }

// the rim's section radius once it has gathered most of the sheet (sizes the tip beads)
fn bRef(dr: Drop) -> f32 { return sqrt(0.55 * (4.0 / 3.0) * dr.R * dr.R * dr.R / (2.0 * dr.radius * RIM_A)); }

// a finger's tip bead: (distance of its centre from the drop's centre, its radius)
fn fingerBead(dr: Drop, f: Finger, tau: f32) -> vec2f {
  let g = growth(tau);
  let bt = f.w * bRef(dr) * (0.4 + 0.65 * g) * min(4.0 * g, 1.0);
  var c = rimR(dr, f.th, tau) + f.len * g - RIM_X * bt;
  if (tau > f.pinch) { c += f.slide * (1.0 - exp(-(tau - f.pinch) / 0.6)); }
  return vec2f(c, bt);
}

// the section of a liquid cylinder (or a bead) of radius b at distance q from its axis (centre)
fn capH(q: f32, b: f32) -> f32 { return select(0.0, RIM_K * b + sqrt(max(b * b - q * q, 0.0)), q < b && b > 0.0); }

// smooth union of two liquid surfaces (a fillet where both stand; height 0 is no liquid, not a surface)
fn smaxK(a: f32, b: f32, k: f32) -> f32 {
  if (a <= 0.0 || b <= 0.0) { return max(a, b); }
  let h = max(k - abs(a - b), 0.0) / max(k, 1e-9);
  return max(a, b) + h * h * k * 0.25;
}

// distance from point d to the segment a→b
fn segD(d: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let ab = b - a;
  let s = clamp(dot(d - a, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0);
  return vec2f(length(d - a - ab * s), s);
}

// the sheet's volume shares: (rim section radius b, film thickness at the centre)
fn sheetShape(dr: Drop, tau: f32, Vl: f32) -> vec2f {
  let rl = lamellaR(dr, tau);
  let fr = 0.25 + 0.3 * smoothstep(0.1, 2.5, tau);    // the rim gathers the sheet (over half at full spread)
  let g = growth(tau);
  // the fingers draw on the rim's share: tubes ∝ b², tip beads fixed
  var s2 = 0.0;
  var b3 = 0.0;
  for (var j = 0u; j < NF; j++) {
    let f = fingerOf(dr, j);
    if (tau > f.pinch) { continue; }   // a pinched bead is a satellite of its own
    let bt = fingerBead(dr, f, tau).y;
    s2 += 0.98 * f.w * f.w * f.len * g;   // ⟨(1.1 w · taper)²⟩
    b3 += BULB_V * bt * bt * bt;
  }
  let vr = max(fr * Vl - b3, 0.1 * fr * Vl);
  var b = 0.0;
  for (var it = 0; it < 3; it++) {
    b = sqrt(vr / (RIM_A * (2.0 * PI * max(rl - RIM_X * b, 0.3 * rl) + s2)));
  }
  let rc = max(rl - RIM_X * b, 1e-3);
  return vec2f(b, (1.0 - fr) * Vl / (PI * rc * rc));
}

// A drop driven slantwise by the wind strikes with a tangential speed: its sheet runs out further
// downwind than up (the lamella's centre drifts downwind, the upwind side barely spreads — Almohammadi &
// Amirfazli 2017), so the stain is an egg drawn out along the wind (落茄点, Mi's horizontal dots).
// Modelled as the round impact seen through an area-preserving stretch: aspect a along the drop's
// wind direction (horizontal, turned a little per drop by the gusts), the upwind half shortened.
// d: sheet offset from the contact point → the same point in the round impact's frame.
fn windFrame(dr: Drop, d: vec2f) -> vec2f {
  let a = abs(dr.oblique);
  if (a <= 1.0) { return d; }
  let ang = (rndU(u32(dr.seed), 71u) - 0.5) * 1.0;
  let c = cos(ang); let sn = sin(ang);
  let dx = select(d.x, -d.x, dr.oblique < 0.0);
  var u = vec2f(c * dx + sn * d.y, -sn * dx + c * d.y);
  let sq = sqrt(a);
  u = vec2f(u.x / sq, u.y * sq);
  return vec2f(u.x * select(0.88, 1.25, u.x < 0.0), u.y);
}

// height of the splash over point p (mm). `sim`: the shape the sim paints wet — without the beads that
// have pinched off (they land as satellite drops of their own)
fn impactH(dr: Drop, p: vec2f, tau: f32, sim: bool) -> f32 {
  let d = windFrame(dr, p - dr.pos);
  let r = length(d);
  if (r >= max(dr.radius * 1.9, dr.R * 1.5)) { return 0.0; }
  var h = 0.0;
  let Vl = 4.0 / 3.0 * PI * dr.R * dr.R * dr.R - bodyVol(dr, tau);
  if (r < dr.radius * 1.9 && tau > 0.0 && Vl > 0.0) {
    let th = atan2(d.y, d.x);
    let sh = sheetShape(dr, tau, Vl);
    let b = sh.x;
    let rc = rimR(dr, th, tau) - RIM_X * b;
    let g = growth(tau);
    let jc = i32(round(th / 6.2831853 * f32(NF)));
    // the rim feeds the fingers: it swells at their roots and thins between them
    var root = 0.0;
    for (var o = -1; o <= 1; o++) {
      let f = fingerOf(dr, u32((jc + o + i32(NF)) % i32(NF)));
      let da = abs(atan2(sin(th - f.th), cos(th - f.th))) * rc;
      root = max(root, exp(-da * da / (2.0 * b * b)));
    }
    let bl = b * (1.0 + 0.4 * g * fingering(dr) * (root - 0.35));
    // a thin film, a little thicker toward the middle, into a rim that rises out of it
    if (r < rc) { h = sh.y * (1.2 - 0.4 * (r / rc) * (r / rc)); }
    h = smaxK(h, capH(abs(r - rc), bl), 0.35 * bl);
    // the three fingers nearest this direction
    if (g > 0.0) {
      for (var o = -1; o <= 1; o++) {
        let j = u32((jc + o + i32(NF)) % i32(NF));
        let f = fingerOf(dr, j);
        let dir = vec2f(cos(f.th), sin(f.th));
        let pinched = tau > f.pinch;
        let bead = fingerBead(dr, f, tau);
        let rcj = rimR(dr, f.th, tau) - RIM_X * b;
        // the tube runs from the rim to the bead; it necks before the bead pinches off, and after
        // that ends short of where the bead had been
        var end = rimR(dr, f.th, tau) + f.len * g - RIM_X * bead.y;
        if (pinched) { end -= 0.7 * bead.y; }
        // liquid fingers: broad where they leave the rim, tapering to the bead
        let neck = select(0.8 - 0.5 * smoothstep(f.pinch - 0.6, f.pinch, tau), 0.3, pinched);
        if (end > rcj) {
          let sd = segD(d, dir * rcj, dir * end);
          let bf = 1.1 * f.w * b * mix(1.0, neck, sd.y);
          h = smaxK(h, capH(sd.x, bf), 0.6 * bf);
        }
        if (!(pinched && sim)) {
          let bh = capH(length(d - dir * bead.x), bead.y);
          h = select(smaxK(h, bh, 0.25 * bead.y), max(h, bh), pinched);
        }
      }
    }
  }
  // the body, once less than a hemisphere stands above the sheet (until then it is drawn as a ball)
  let bc = bodyCap(dr, tau);
  let Rs = (bc.y * bc.y + bc.x * bc.x) / (2.0 * max(bc.x, 1e-6));
  if (bc.x <= bc.y && bc.x > 2e-3 && r < bc.y) {
    let hb = bc.x - Rs + sqrt(max(Rs * Rs - r * r, 0.0));
    h = smaxK(h, hb, min(0.08, 0.5 * bc.x));
  }
  return h;
}

@group(0) @binding(0) var<uniform> U: SimU;
@group(0) @binding(1) var<storage, read> fIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> fOut: array<f32>;
@group(0) @binding(3) var<storage, read_write> rhoV: array<vec4f>;     // ρ, mx, my, pinned
@group(0) @binding(4) var<storage, read_write> surf: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> flow: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> fixd: array<vec4f>;
@group(0) @binding(7) var<storage, read> drops: array<Drop>;
@group(0) @binding(8) var paperA: texture_2d<f32>;
@group(0) @binding(9) var paperB: texture_2d<f32>;
@group(0) @binding(10) var samp: sampler;
@group(0) @binding(11) var<storage, read> rhoIn: array<vec4f>;
@group(0) @binding(12) var<storage, read> flowIn: array<vec4f>;
// static cell properties, two halves: [0, N) wicking factor per link axis (x, y, diag, anti-diag),
// [N, 2N) capacity, pin threshold, relative fiber density, saturated-pore friction
@group(0) @binding(13) var<storage, read_write> statW: array<vec4f>;
@group(0) @binding(14) var<storage, read> stat: array<vec4f>;
// step clock, advanced on the GPU so many steps can be encoded with one uniform upload
@group(0) @binding(15) var<storage, read_write> clock: array<u32>;
@group(0) @binding(16) var<storage, read> clockR: array<u32>;

// vapour in the air over the sheet, on a grid VAPOR_DOWN× coarser than the sim
@group(0) @binding(17) var vaporR: texture_2d<f32>;
@group(0) @binding(18) var vaporW: texture_storage_2d<rgba16float, write>;
@group(0) @binding(19) var sampC: sampler;   // clamp-to-edge
// standing water: which bead each wet cell belongs to (union–find), per-bead sums, and the
// bead's shape function (render export)
@group(0) @binding(20) var<storage, read_write> label: array<atomic<u32>>;
@group(0) @binding(21) var<storage, read_write> acc: array<atomic<u32>>;
@group(0) @binding(22) var<storage, read_write> phi: array<f32>;
// drizzle: rain too fine to resolve as drops — the dampness it keeps (saturation), the ink of its first
// water (per unit water: coarse, fine), and when it starts (s)
@group(0) @binding(23) var rainMap: texture_2d<f32>;
const VAPOR_DOWN: i32 = 8;

const EX = array<i32, 9>(0, 1, 0, -1, 0, 1, -1, -1, 1);
const EY = array<i32, 9>(0, 0, 1, 0, -1, 1, 1, -1, -1);
const WT = array<f32, 9>(0.44444444, 0.11111111, 0.11111111, 0.11111111, 0.11111111, 0.02777778, 0.02777778, 0.02777778, 0.02777778);
const OPP = array<u32, 9>(0u, 3u, 4u, 1u, 2u, 7u, 8u, 5u, 6u);
const AXIS = array<u32, 9>(0u, 0u, 1u, 0u, 1u, 2u, 3u, 2u, 3u);

fn idx(x: i32, y: i32) -> u32 { return u32(y) * U.W + u32(x); }
fn inside(x: i32, y: i32) -> bool { return x >= 0 && y >= 0 && x < i32(U.W) && y < i32(U.H); }

fn cellMm(x: i32, y: i32) -> vec2f {
  return U.simMin + (vec2f(f32(x), f32(y)) + 0.5) / vec2f(f32(U.W), f32(U.H)) * U.simSize;
}
fn paperUv(mm: vec2f) -> vec2f { return (mm - U.paperMin) / U.paperSize; }

// ------------------------------------------------------------------ setup: static cell properties

@compute @workgroup_size(16, 16)
fn prep(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let texMm = U.paperSize.x / f32(textureDimensions(paperA).x);
  let lod = max(0.0, log2((U.simSize.x / f32(U.W)) / texMm));
  let uv = paperUv(cellMm(x, y));
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let B = textureSampleLevel(paperB, samp, uv, lod);
  // local fiber density, ≈1 on average: gaps between fibers resist the water (higher blocking,
  // higher pinning threshold), dense fiber bundles wick it (a front advances along fibers)
  let mN = clamp(A.r / 4.5, 0.0, 2.0);
  let hn = f32(pcg(u32(y) * 7919u + u32(x) * 104729u + 12345u) >> 8u) / 16777216.0;
  let grain = mN + U.pinNoise * (A.b - 0.5) + U.cellNoise * (hn - 0.5);
  let b0 = U.blockBase + U.blockGrain * (1.0 - grain);
  // projection of each link axis (x, y, diagonal, anti-diagonal) on the fiber tensor (cos2φ, sin2φ),
  // weighted by how aligned the fibers here are
  let ax = vec4f(B.r, -B.r, B.g, -B.g) * clamp(B.b, 0.0, 1.0);
  let k = idx(x, y);
  // wicking: dense fiber bundles have finer capillaries and conduct at lower saturation, and so does
  // a link running along the fibers — the front runs ahead along them (scalloped, fiber-following
  // edge). Per link axis: the factor on the saturation a link needs before it conducts.
  let wick = clamp(1.0 - U.wickGrain * (grain - 1.0), 0.4, 1.6);
  statW[k] = clamp(wick * (vec4f(1.0) - U.wickAniso * ax), vec4f(0.3), vec4f(1.7));
  let cap = U.capBase + U.capFiber * (1.0 - exp(-0.35 * A.r));
  // pinning threshold in saturation units (neighbour ρ / its capacity)
  let thr = U.pinScale * clamp(1.5 - grain, 0.1, 1.6);
  // friction of saturated pores (Darcy): sparse spots are open, dense mats resist
  // fiber density relative to the sheet's mean (≈1): how much ink the fibers here catch and hold
  let dens = clamp(A.r / 3.4, 0.15, 2.5);
  statW[U.N + k] = vec4f(cap, thr, dens, clamp(b0, 0.0, 0.95));
}

// ------------------------------------------------------------------ pass 1: pinning mask

@compute @workgroup_size(16, 16)
fn pin(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  var m = rhoV[k];
  let thr = stat[U.N + k].y;
  var pinned = m.x <= 1e-3;
  if (pinned) {
    for (var i = 1u; i < 9u; i++) {
      let nx = x + EX[i]; let ny = y + EY[i];
      let nk = idx(nx, ny);
      // a corner neighbour must be wetter: opening through corners as easily as through edges grows
      // squares (Chebyshev distance); √2 keeps the front round
      let need = thr * select(1.0, U.pinDiag, i >= 5u);
      if (inside(nx, ny) && rhoV[nk].x >= need * stat[U.N + nk].x) { pinned = false; break; }
    }
  }
  // a cell with water on its surface is wetted directly
  if (surf[k].x > 1e-5) { pinned = false; }
  m.w = select(0.0, 1.0, pinned);
  rhoV[k] = m;
}

// ------------------------------------------------------------------ pass 1b: vapour over the sheet
// Wet cells humidify the air layer above them; the vapour spreads sideways and leaks into the room.
// Evaporation goes as (1 − vapour), so the rim of a wet patch, next to dry air, dries faster than its
// middle — the evaporative flux behind the coffee ring (Deegan et al. 1997) — and the interior water
// flows out to replace it, carrying the suspended ink to the edge.

@compute @workgroup_size(8, 8)
fn vapor(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec2i(textureDimensions(vaporR));
  let c = vec2i(id.xy);
  if (any(c >= dims)) { return; }
  var wf = 0.0;
  for (var j = 0; j < VAPOR_DOWN; j++) {
    for (var i = 0; i < VAPOR_DOWN; i++) {
      let x = c.x * VAPOR_DOWN + i; let y = c.y * VAPOR_DOWN + j;
      if (inside(x, y)) {
        let k = idx(x, y);
        if (rhoIn[k].x > 1e-3 || surf[k].x > 1e-5) { wf += 1.0; }
      }
    }
  }
  wf /= f32(VAPOR_DOWN * VAPOR_DOWN);
  let v = textureLoad(vaporR, c, 0).r;
  let hi = dims - vec2i(1);
  let lap = textureLoad(vaporR, clamp(c + vec2i(1, 0), vec2i(0), hi), 0).r
          + textureLoad(vaporR, clamp(c - vec2i(1, 0), vec2i(0), hi), 0).r
          + textureLoad(vaporR, clamp(c + vec2i(0, 1), vec2i(0), hi), 0).r
          + textureLoad(vaporR, clamp(c - vec2i(0, 1), vec2i(0), hi), 0).r - 4.0 * v;
  let vn = v + U.vapD * lap + U.vapK * wf * (1.0 - v) - v / U.vapTau;
  textureStore(vaporW, c, vec4f(clamp(vn, 0.0, 1.0), 0.0, 0.0, 0.0));
}

// ------------------------------------------------------------------ pass 2: flow

@compute @workgroup_size(16, 16)
fn flowStep(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let N = U.N;
  let me = rhoIn[k];
  let flPrev = flowIn[k];
  let cMe = select(vec3f(0.0), flPrev.yzw / me.x, me.x > 1e-6);   // ink / solute concentration here
  let st = stat[N + k];
  let myWick = stat[k];
  let sMe = me.x / st.x;

  // ---- pull-stream with blocking (bounce-back blend). Ink and solute move with the *net* water
  // flux of each link, donor-cell upwind: J = (1 − b)(f_in − f_out) is what the link actually
  // carries, computed identically from both ends, so transport is exactly conservative and
  // positive. (Riding on the gross populations instead — which random-walk a cell per step even in
  // still water — diffuses ink about a millimetre a second and blurs every edge.)
  var f: array<f32, 9>;
  f[0] = fIn[k];
  var ink = flPrev.yzw;
  var gradSat = vec2f(0.0);   // ∇q, capillary potential
  for (var i = 1u; i < 9u; i++) {
    let sx = x - EX[i]; let sy = y - EY[i];
    let back = fIn[OPP[i] * N + k];           // my own population heading the other way
    if (!inside(sx, sy)) {
      f[i] = back;
      continue;
    }
    let sk = idx(sx, sy);
    let ms = rhoIn[sk];
    // capillary pressure potential q = (1 − S)²: zero in filled pores, steep as they empty.
    // ∇q ≈ 3 Σ w_i e_i q(x + e_i); the source sits at x − e_i
    let qS = 1.0 - clamp(ms.x / stat[N + sk].x, 0.0, 1.0);
    gradSat -= 3.0 * WT[i] * vec2f(f32(EX[i]), f32(EY[i])) * (qS * qS);
    let ax = AXIS[i];
    // link transmission = fiber conductance × relative permeability of the wetter side
    // (a smoothed Brooks–Corey k_r(S), upstream weighting; symmetric per link, so mass is conserved).
    // Filled pores pass water freely, a thin film barely moves: the stain fills behind a sharp
    // front instead of thinning out like linear diffusion. A pinned cell is a wall.
    let open = me.w < 0.5 && ms.w < 0.5;
    let stS = stat[N + sk];
    let sUp = clamp(max(sMe, ms.x / stS.x), 0.0, 1.0);
    let wk = 0.5 * (myWick[ax] + stat[sk][ax]);
    let kr = mix(U.krMin, 1.0, smoothstep(U.krLo * wk, min(U.krHi * wk, 1.0), sUp));
    let b = select(1.0, 1.0 - (1.0 - 0.5 * (st.w + stS.w)) * kr, open);
    let fs = fIn[i * N + sk];
    f[i] = mix(fs, back, b);
    let J = (1.0 - b) * (fs - back);
    if (J > 0.0) {
      ink += J * select(vec3f(0.0), flowIn[sk].yzw / ms.x, ms.x > 1e-6);
    } else {
      ink += J * cMe;
    }
  }
  var rho = 0.0;
  for (var i = 0u; i < 9u; i++) { rho += f[i]; }

  // ---- surface water soaks in: up to what the fibers hold, and a little past it while a puddle
  // stands on the cell (its head drives the flow out under it)
  let cap = st.x;
  var s = surf[k];
  var add = 0.0;
  var caughtZ = vec2f(0.0);
  if (s.x > 0.0) {
    add = min(s.x, max(cap * U.head - rho, 0.0)) * clamp(U.absorb * U.dt, 0.0, 1.0);
    if (s.x < 1e-5) { add = s.x; }
    // (all of a film that soaks in takes all its ink: none is stranded on a dry surface)
    let frac = select(add / max(s.x, 1e-30), 1.0, add >= s.x);
    // the puddle soaks *down* through the sheet's thickness before it spreads: the fibers on the way
    // filter it like any other path (without this the source, where the in-plane flow is still, is
    // left pale — a bright pinhole in every core)
    let inC = s.yz * frac;
    let roomZ = clamp(vec2f(1.0) - fixd[k].xy / (vec2f(U.capInkC, U.capInkF) * st.z), vec2f(0.0), vec2f(1.0));
    // (concentrated soot, aggregating, is caught faster on the way down as in the plane — see agg)
    let aggZ = 1.0 + U.aggC * select(0.0, s.y / s.x, s.x > 1e-6);
    caughtZ = inC * (vec2f(1.0) - exp(-vec2f(U.lambdaZ * aggZ, U.lambdaZ * U.lambdaF / U.lambdaC) * st.z * roomZ));
    ink += vec3f(inC - caughtZ, 0.0);
    s = vec4f(s.x - add, s.yz * (1.0 - frac), s.w);
  }

  // ---- evaporation: a flux per area (constant-rate drying), throttled by the vapour above; a shot
  // can hold the sheet wet and then let it dry (the ramp is in steps, so it stays deterministic)
  let vap = textureSampleLevel(vaporR, sampC, (vec2f(f32(x), f32(y)) + 0.5) / vec2f(f32(U.W), f32(U.H)), 0.0).r;
  let drying = mix(U.evapIdle, 1.0, smoothstep(U.dryStart, U.dryStart + U.dryRamp, f32(clockR[0])));
  let loss = U.evapRate * drying * (1.0 - vap) * U.dt;
  var keep = 1.0 - clamp(loss / max(rho + add, 1e-6), 0.0, 1.0);
  if (rho + add < 2e-4) { keep = 0.0; }          // thin films vanish

  // ---- collision (MoXi equilibrium: velocity terms faded for thin films)
  var mx = 0.0; var my = 0.0;
  for (var i = 1u; i < 9u; i++) { mx += f[i] * f32(EX[i]); my += f[i] * f32(EY[i]); }
  // capillary suction (pseudo-potential force F = κ ∇q): emptier pores pull water in. It vanishes
  // in the saturated bulk and is strongest at the front, so the stain fills behind a sharp edge
  // (Richards-equation behaviour) instead of thinning out like linear diffusion
  if (rho > 1e-4) {
    var m = vec2f(mx, my) + U.suction * gradSat * min(rho, cap);
    let lim = U.vmax * rho;
    let ml = length(m);
    if (ml > lim) { m *= lim / ml; }
    mx = m.x; my = m.y;
  }
  // deep-bed filtration: fibers catch suspended particles in proportion to the distance the water
  // carries them (dc/dx = −λc), until their surface is covered (Langmuir: the catch rate falls as the
  // deposit nears the fibers' capacity). Saturation makes the soot front self-sharpening — a solid
  // core with an edge (浓墨) — while dilute ink never saturates and fades smoothly (淡墨, 墨晕).
  // The fine fraction and glue ride out to the front; capacity follows fiber density (floc shows).
  let speed = sqrt(mx * mx + my * my) / max(rho, 1e-4);
  let held = fixd[k].xy;
  let room = clamp(vec2f(1.0) - held / (vec2f(U.capInkC, U.capInkF) * st.z), vec2f(0.0), vec2f(1.0));
  // concentrated soot aggregates and is caught faster: 浓墨 keeps a defined core, 淡墨 spreads soft
  let agg = 1.0 + U.aggC * select(0.0, ink.x / rho, rho > 1e-4);
  let caught = ink.xy * (vec2f(1.0) - exp(-vec2f(U.lambdaC * agg * (1.0 + U.filterC * st.z), U.lambdaF * (1.0 + U.filterF * st.z)) * speed * room));
  ink -= vec3f(caught, 0.0);
  // MoXi fades the velocity terms below ρ = 0.9, which destroys most momentum every collision
  // (transport turns purely diffusive). Fade only genuinely thin films; friction is the paper's job.
  let wv = smoothstep(0.0, U.thinFilm, rho);
  let vv = mx * mx + my * my;
  var rhoOut = 0.0;
  for (var i = 0u; i < 9u; i++) {
    let eu = f32(EX[i]) * mx + f32(EY[i]) * my;
    let feq = WT[i] * (rho + wv * (3.0 * eu + 4.5 * eu * eu - 1.5 * vv));
    // absorbed water enters at rest; evaporation removes proportionally
    let fi = max((mix(f[i], feq, U.omega) + WT[i] * add) * keep, 0.0);
    fOut[i * N + k] = fi;
    rhoOut += fi;
  }
  rhoV[k] = vec4f(rhoOut, mx, my, me.w);
  surf[k] = s;
  // evaporation takes only water: the ink stays suspended in what is left (it concentrates) until
  // the pores empty (fixStep strands it) or the cell dries out completely
  let dried = rhoOut < 1e-4;
  flow[k] = vec4f(me.x, select(ink, vec3f(0.0), dried));
  var fx = fixd[k];
  fx = vec4f(fx.xyz + select(vec3f(0.0), ink, dried) + vec3f(caught + caughtZ, 0.0), fx.w);
  fixd[k] = fx;
}

// ------------------------------------------------------------------ (opt-in) the ink's depth
// Where in the sheet's thickness the bound ink sits, for a renderer that layers it (InkSim opts.depth). Kept by
// passes of their own around the flow and the fixation, which they leave as they are: a sheet that does not keep
// depth runs the same code to the bit. In fixd's further sections (flowStep is at the stage's storage-buffer
// limit): fixd[N + k] = the coarse and fine ink bound so far, each × the depth it sits at (share of the thickness
// from the painted face, 0 … 1), then the coarse and fine bound when last looked at; fixd[2N + k] = the surface
// film before this step's flow, and the share of the thickness the water has wetted this step. Water soaks in from
// the face, so that share is the cell's saturation. Soot caught on the way down (flowStep's catch through the
// thickness) lies where the catch profile e^(−Λz) over the wetted share puts it — concentrated soot, aggregating,
// caught fast near the face, dilute soot spread down; ink filtered, bound or stranded out of the pore water lies
// at the wetted share's middle; what never soaked (a dry stroke's film drying where it lies) at the face.

// mean depth of a catch profile e^(−Λz) over z in [0, 1]: ½ for a slow catch, 1/Λ for a fast one
fn catchDepth(L: vec2f) -> vec2f {
  let l = clamp(L, vec2f(1e-3), vec2f(80.0));
  return select(1.0 / l - 1.0 / (exp(l) - vec2f(1.0)), vec2f(0.5) - L / 12.0, L < vec2f(1e-3));
}

// before flowStep: the surface film, and what is bound (anything bound since the last look — a source's — is at
// the face)
@compute @workgroup_size(16, 16)
fn depthPre(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  fixd[U.N + k] = vec4f(fixd[U.N + k].xy, fixd[k].xy);
  fixd[2u * U.N + k] = surf[k];
}

// after flowStep: what it bound — the surface ink that soaked in, caught on the way down as flowStep reckons it
// (the same catch, from the film before and after), and the rest filtered or stranded in the plane
@compute @workgroup_size(16, 16)
fn depthMid(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let N = U.N;
  let st = stat[N + k];
  let s0 = fixd[2u * N + k];
  let z = fixd[N + k];
  let fx = fixd[k].xy;
  let inC = max(s0.yz - surf[k].yz, vec2f(0.0));
  let roomZ = clamp(vec2f(1.0) - z.zw / (vec2f(U.capInkC, U.capInkF) * st.z), vec2f(0.0), vec2f(1.0));
  let aggZ = 1.0 + U.aggC * select(0.0, s0.y / s0.x, s0.x > 1e-6);
  let lamZ = vec2f(U.lambdaZ * aggZ, U.lambdaZ * U.lambdaF / U.lambdaC) * st.z * roomZ;
  let bound = max(fx - z.zw, vec2f(0.0));
  let cz = min(inC * (vec2f(1.0) - exp(-lamZ)), bound);
  // (the water before the step, or after it with what soaked in: flow.x is the step's starting ρ)
  let w = clamp(max(flow[k].x, rhoV[k].x) / st.x, 0.0, 1.0);
  fixd[N + k] = vec4f(z.xy + cz * w * catchDepth(lamZ) + (bound - cz) * 0.5 * w, fx);
  fixd[2u * N + k] = vec4f(s0.xyz, w);
}

// after fixStep: what bound as the pores emptied, through the wetted share
@compute @workgroup_size(16, 16)
fn depthPost(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let z = fixd[U.N + k];
  let fx = fixd[k].xy;
  fixd[U.N + k] = vec4f(z.xy + max(fx - z.zw, vec2f(0.0)) * 0.5 * fixd[2u * U.N + k].w, fx);
}

// ------------------------------------------------------------------ pass 3: drops & fixation

// the rain map at paper point mm, bilinear (an rgba32float map: loaded, not sampled)
fn rainAt(mm: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(rainMap));
  let q = (mm - U.rainMin) / U.rainSize * vec2f(dims) - 0.5;
  let i0 = vec2i(floor(q));
  let f = q - floor(q);
  let hi = dims - vec2i(1);
  let a = textureLoad(rainMap, clamp(i0, vec2i(0), hi), 0);
  let b = textureLoad(rainMap, clamp(i0 + vec2i(1, 0), vec2i(0), hi), 0);
  let c = textureLoad(rainMap, clamp(i0 + vec2i(0, 1), vec2i(0), hi), 0);
  let d = textureLoad(rainMap, clamp(i0 + vec2i(1, 1), vec2i(0), hi), 0);
  // outside the map: none
  let inMap = all(q > vec2f(-0.5)) && all(q < vec2f(dims) - 0.5);
  return select(vec4f(0.0, 0.0, 0.0, 1e9), mix(mix(a, b, f.x), mix(c, d, f.x), f.y), inMap);
}

@compute @workgroup_size(16, 16)
fn fixStep(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let mm = cellMm(x, y);

  // drops arriving this step: water and ink spread over the impact footprint
  var s = surf[k];
  let stepF = f32(clockR[0]);
  // drops are sorted by landing step: skip, by bisection, those that finished landing before this
  // step could have started (a rain is thousands of them)
  var lo = 0u;
  var hi = U.nDrops;
  while (lo < hi) {
    let mid = (lo + hi) / 2u;
    if (drops[mid].t0 <= stepF - U.maxDur) { lo = mid + 1u; } else { hi = mid; }
  }
  for (var d = lo; d < U.nDrops; d++) {
    let dr = drops[d];
    if (dr.t0 > stepF) { break; }
    if (stepF >= dr.t0 + dr.dur) { continue; }
    if (dr.vel > 0.0) {
      // an impact: the body empties into the sheet, which is painted wet as it spreads (the bead
      // pass then shares the water over it)
      let dtMs = U.dt * 1000.0;
      let tau0 = (stepF - dr.t0) * dtMs;
      let tau1 = tau0 + dtMs;
      // (the body's water lands in the sheet's disc; the rim and fingers are wetted, and the bead pass
      // shares the water out over all of it)
      if (impactH(dr, mm, tau1, true) <= 0.0) { continue; }
      let rl = lamellaR(dr, tau1);
      let inDisc = length(windFrame(dr, mm - dr.pos)) < rl;
      let w = select(0.0, (bodyVol(dr, tau0) - bodyVol(dr, tau1)) / (U.waterMm * PI * rl * rl), inDisc) + select(0.0, 1e-4, s.x < 1e-4);
      s += vec4f(w, w * dr.inkC, w * dr.inkF, 0.0);
      continue;
    }
    let r = length(mm - dr.pos) / dr.radius;
    if (r >= 1.0) { continue; }
    let prof = (1.0 - r * r) / dr.dur;          // dome footprint, delivered over `dur` steps
    s += vec4f(dr.water, dr.water * dr.inkC, dr.water * dr.inkF, 0.0) * prof;
  }
  // drizzle, from the rain map: it keeps the sheet at the map's dampness (a saturation) while it falls
  // — the steady state of a fine rain against the drying — and the first of it, wetting the paper,
  // brings the map's ink (the pale wash); what keeps it damp after is clear. Each cell catches it as
  // droplets, one at a time at random steps (unbiased: hit with probability p a step, each hit
  // bringing flux·dt/p) — on a fine grid each is a speck of its own, on a coarse one many make the
  // cell's dampness and its grain.
  if (U.rainSize.x > 0.0) {
    let rm = rainAt(mm);
    let tNow = stepF * U.dt;
    let st0 = stat[U.N + k];
    let sat = (rhoV[k].x + s.x) / st0.x;
    if (rm.r > 0.0 && sat < rm.r && tNow >= rm.a && tNow < rm.a + U.rainDur) {
      let cellA = U.simSize.x * U.simSize.y / f32(U.W * U.H);
      let per = U.rainRate * st0.x * U.dt;
      let p = clamp(per * U.waterMm * cellA / U.rainVol, 1e-6, 1.0);
      if (dither(k, 7u) < p) {
        let w = per / p;
        // (the first water: what it takes to bring the cell to the map's dampness, counted from what the
        // drizzle itself has brought it — surf.w — however fine its droplets and whatever spread in)
        let inkW = clamp(rm.r * st0.x - s.w, 0.0, w);
        s += vec4f(w, inkW * rm.g, inkW * rm.b, w);
      }
    }
  }
  surf[k] = s;

  // ink binds to fibers as the cell loses water (MoXi fixture), coarse faster than fine
  let m = rhoV[k];
  var fl = flow[k];
  var fx = fixd[k];
  let st = stat[U.N + k];
  // only pores emptying strand particles; the puddle's head (ρ above capacity) draining away does not
  let full0 = min(fl.x, st.x);
  let lost = max(full0 - min(m.x, st.x), 0.0);
  let lossRate = select(0.0, lost / full0, full0 > 1e-6);
  // (a time-lapse sheet: as its drying ramps in, minutes pass in seconds, and the binding with them)
  let fixB = mix(U.fixBase, U.fixLapse, smoothstep(U.dryStart, U.dryStart + U.dryRamp, stepF));
  let rateC = clamp(fixB * U.dt * (1.0 + U.filterC * st.z) + U.fixDry * lossRate, 0.0, 1.0);
  let rateF = clamp(fixB * U.dt * 0.3 * (1.0 + U.filterF * st.z) + 0.6 * U.fixDry * lossRate, 0.0, 1.0);
  let bindC = fl.y * rateC;
  let bindF = fl.z * rateF;
  // the first water to reach a cell dissolves what the fibers there will give up (hemicellulose,
  // lye residue, the sheet's own fines); from then on it travels with the water
  var solute = fl.w;
  if (fx.w <= 0.0 && m.x > 1e-3) { solute += U.solute * st.z; }
  fl = vec4f(m.x, fl.y - bindC, fl.z - bindF, solute);
  fixd[k] = vec4f(fx.x + bindC, fx.y + bindF, fx.z, max(fx.w, m.x / max(st.x, 1e-4)));
  flow[k] = fl;
}

// ------------------------------------------------------------------ pass 4: beads
// A puddle or bead on the sheet is one body of water. Capillary pressure evens it out in well under
// a millisecond (a 1 mm bead relaxes in ~0.1 ms; a step is 0.35 ms), and the soot in it is stirred
// by the flow toward the soaking edge — so within a step every bead is at uniform pressure and
// uniformly mixed. The paper below drinks unevenly (the stain's rim most), but the bead feeds it
// as a whole and its contact line stays put until it is gone, instead of draining at the rim and
// shrinking into spikes. Here: label the beads (connected wet cells), sum each, and share the sum
// out evenly. The bead's actual shape — a capillary surface over its footprint — is made for the
// renderer (beadPhi / pack); the sim only needs its volume and contents per cell.
// Union–find labelling after Playne & Hawick (2018): roots are the lowest cell index of each bead.
// Sums are 64-bit fixed point (low word + carry) at 2⁻²⁴ (water) / 2⁻²⁶ (ink): the scales are powers
// of two, so values above one convert exactly, and the bits below the quantum are rounded
// stochastically — unbiased. (Rounding to nearest is not: a thin film losing less than half a
// quantum a step to the paper gets it back from the rounding every step, never drains, and keeps
// feeding the paper ink it does not have.)

const BEAD_WET = 1e-5;
// On a coarse grid the drizzle is finer than a cell: its hits (≈ 0.03 water units, a cell's mist of
// droplets absorbed on contact) leave a film for a step or two, and with a bead's threshold that low
// the films bridge every bead around into one — whose water and ink are then shared out evenly, dots
// and all (a dark, dotless wash). There a bead must stand thicker than any drizzle hit; a raindrop's
// bead on those grids is ≈ 2–3 units.
const BEAD_WET_COARSE = 0.05;
const FX_W = 16777216.0;
const FX_INK = 67108864.0;
const ACC = 8u;   // per root: water lo/hi, coarse lo/hi, fine lo/hi, cells, max φ (render)

fn surfWet(k: u32) -> bool { return surf[k].x > select(BEAD_WET, BEAD_WET_COARSE, U.cellNoise > 0.0); }

fn findRoot(k0: u32) -> u32 {
  var k = k0;
  for (var it = 0; it < 100000; it++) {
    let p = atomicLoad(&label[k]);
    if (p == k) { break; }
    k = p;
  }
  return k;
}

// link the two trees: the larger root under the smaller; if another thread moved a root meanwhile,
// follow it and retry (pointers only ever decrease, so this ends)
fn unite(a0: u32, b0: u32) {
  var a = findRoot(a0);
  var b = findRoot(b0);
  for (var it = 0; it < 100000; it++) {
    if (a == b) { break; }
    if (a < b) { let t = a; a = b; b = t; }
    let old = atomicMin(&label[a], b);
    if (old == a) { break; }
    a = findRoot(old);
    b = findRoot(b);
  }
}

fn pcg(v: u32) -> u32 {
  let st = v * 747796405u + 2891336453u;
  let w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u;
  return (w >> 22u) ^ w;
}

// a fresh uniform number in [0, 1) per cell, step and quantity
fn dither(k: u32, salt: u32) -> f32 { return f32(pcg(k ^ pcg(clockR[0] * 3u + salt)) >> 8u) / 16777216.0; }

fn accAdd(slot: u32, v: f32, d: f32) {
  let q = u32(max(v, 0.0) + d);
  let old = atomicAdd(&acc[slot], q);
  if (old + q < old) { atomicAdd(&acc[slot + 1u], 1u); }
}

fn accGet(slot: u32) -> f32 {
  return f32(atomicLoad(&acc[slot + 1u])) * 4294967296.0 + f32(atomicLoad(&acc[slot]));
}

@compute @workgroup_size(16, 16)
fn beadInit(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  atomicStore(&label[k], k);
  for (var j = 0u; j < ACC; j++) { atomicStore(&acc[k * ACC + j], 0u); }
}

@compute @workgroup_size(16, 16)
fn beadMerge(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  if (!surfWet(k)) { return; }
  if (x + 1 < i32(U.W) && surfWet(k + 1u)) { unite(k, k + 1u); }
  if (y + 1 < i32(U.H) && surfWet(k + U.W)) { unite(k, k + U.W); }
}

@compute @workgroup_size(16, 16)
fn beadSum(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  if (!surfWet(k)) { return; }
  let r = findRoot(k);
  atomicStore(&label[k], r);
  let s = surf[k];
  accAdd(r * ACC, s.x * FX_W, dither(k, 0u));
  accAdd(r * ACC + 2u, s.y * FX_INK, dither(k, 1u));
  accAdd(r * ACC + 4u, s.z * FX_INK, dither(k, 2u));
  atomicAdd(&acc[r * ACC + 6u], 1u);
}

@compute @workgroup_size(16, 16)
fn beadShare(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  if (!surfWet(k)) { return; }
  let r = atomicLoad(&label[k]) * ACC;
  let n = f32(atomicLoad(&acc[r + 6u]));
  surf[k] = vec4f(accGet(r) / (n * FX_W), accGet(r + 2u) / (n * FX_INK), accGet(r + 4u) / (n * FX_INK), surf[k].w);
}

@compute @workgroup_size(1)
fn tick() { clock[0] = clock[0] + 1u; }

// ------------------------------------------------------------------ render export

@group(1) @binding(0) var outInk: texture_storage_2d<rgba16float, write>;
// standing water on the sheet: depth (water units), its coarse and fine ink, and the solute (tide)
@group(1) @binding(1) var outWater: texture_storage_2d<rgba16float, write>;

// r = wetness (ρ / capacity, surface water on top adds), g = coarse ink (soot) in all layers,
// b = fine ink + glue in all layers + the transported solute, a = 1 where water ever reached.
// All but a are zero on never-wet cells, so the renderer can divide by the filtered a (premultiplied
// alpha) and contour the water mark at sub-cell precision without bleeding the values across it.
// The bead's surface. Surface tension makes it a surface of constant mean curvature over its
// footprint (gravity is minor below the 2.7 mm capillary length). In the small-slope limit that is
// h = c·φ with Δφ = −1 inside and φ = 0 on the contact line (the footprint's torsion function),
// solved here by red–black SOR; for a round footprint φ is a paraboloid. Real beads stand up to
// ~70°, so φ only sets the *form*: φ/φmax picks the level on a spherical cap whose base matches
// the footprint's area and whose volume is the bead's — exact for a round bead, and for any other
// footprint a smooth dome that follows its outline. As the bead soaks in, the same cap flattens
// toward the paraboloid, and the contact line stays where it is.

const PI = 3.14159265;
const SOR_W = 1.9;

@compute @workgroup_size(16, 16)
fn beadPhiClear(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  phi[idx(x, y)] = 0.0;
}

fn sor(x: i32, y: i32, parity: i32) {
  if (!inside(x, y) || ((x + y) & 1) != parity) { return; }
  let k = idx(x, y);
  if (!surfWet(k)) { return; }
  var sum = 1.0;
  for (var i = 1u; i < 5u; i++) {
    let nx = x + EX[i]; let ny = y + EY[i];
    if (inside(nx, ny)) { sum += phi[idx(nx, ny)]; }
  }
  let p = phi[k];
  phi[k] = p + SOR_W * (0.25 * sum - p);
}

@compute @workgroup_size(16, 16)
fn beadPhiRed(@builtin(global_invocation_id) id: vec3u) { sor(i32(id.x), i32(id.y), 0); }

@compute @workgroup_size(16, 16)
fn beadPhiBlack(@builtin(global_invocation_id) id: vec3u) { sor(i32(id.x), i32(id.y), 1); }

@compute @workgroup_size(16, 16)
fn beadPhiMax(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  if (!surfWet(k)) { return; }
  // positive floats order like their bit patterns
  atomicMax(&acc[atomicLoad(&label[k]) * ACC + 7u], bitcast<u32>(max(phi[k], 0.0)));
}

// height of the bead over cell k (water units)
fn beadHeight(k: u32) -> f32 {
  let s = surf[k];
  if (!surfWet(k)) { return 0.0; }
  let r = atomicLoad(&label[k]) * ACC;
  let n = f32(atomicLoad(&acc[r + 6u]));
  let pMax = bitcast<f32>(atomicLoad(&acc[r + 7u]));
  let cell = U.simSize.x / f32(U.W);
  let a = sqrt(n / PI) * cell;                         // footprint radius, mm
  let V = s.x * U.waterMm * n * cell * cell;           // volume, mm³
  // cap of base radius a holding V: H³ + 3a²H = 6V/π (Cardano, in a form without cancellation)
  let p = a * a;
  let q = 3.0 * V / PI;
  let A = pow(q + sqrt(q * q + p * p * p), 1.0 / 3.0);
  let H = min(2.0 * q / (A * A + p + p * p / (A * A)), 0.98 * a);
  // sphere radius, and the height at the level whose disc has radius² = a²(1 − φ/φmax)
  let Rs = (p + H * H) / (2.0 * H);
  let r2 = p * (1.0 - clamp(phi[k] / max(pMax, 1e-9), 0.0, 1.0));
  let h = H - r2 / (Rs + sqrt(max(Rs * Rs - r2, 0.0)));
  return max(h, 0.0) / U.waterMm;
}

const TIDE_W = 0.05;   // mm
const TIDE_K = 12.0;   // the renderer's darkening per unit of fine ink, roughly

// the tide line's tint at cell k, as fine ink (as pack has it)
fn tideTint(k: u32, fl: vec4f, fx: vec4f) -> f32 {
  // the solute shows only where the water has gathered it (the tide line) — the sheet's own share, left
  // where it was, is part of the paper's colour — and dissolved it barely tints; dried in, it shows
  let sol = fl.w + fx.z;
  var tint = max(sol - U.solute * stat[U.N + k].z, 0.0) * mix(1.0, 0.3, clamp(fl.w / max(sol, 1e-9), 0.0, 1.0));
  // a tide line is ~50 µm wide whatever the grid: a coarser cell holds it as a thin dark line across
  // it, not as a film over it, and on average shows far paler than its amount spread flat would
  // (the ink's response saturates: what a line of fraction f of the cell shows is f·(1 − e^(−k·a/f)))
  let fT = min(TIDE_W * f32(U.W) / U.simSize.x, 1.0);
  if (fT < 1.0) { tint = -log(1.0 - fT * (1.0 - exp(-TIDE_K * tint / fT))) / TIDE_K; }
  return tint;
}

// splashes in progress at the frame's exact time (between sim steps)
struct PackU { tNow: f32, n: u32, pad0: u32, pad1: u32, idx: array<vec4u, 16>, };
@group(0) @binding(24) var<uniform> P: PackU;

@compute @workgroup_size(16, 16)
fn pack(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let m = rhoV[k];
  let fl = flow[k];
  let fx = fixd[k];
  let s = surf[k];
  let cap = stat[U.N + k].x;
  // wetness of the mat: water in its pores (a film just landed on it has only wetted the top fibers)
  let wet = clamp(m.x / cap, 0.0, 2.0);
  let reached = select(0.0, 1.0, fx.w > 0.02 || s.x > 1e-5);
  // the solute shows only where the water has gathered it (the tide line) — the sheet's own share, left
  // where it was, is part of the paper's colour — and dissolved it barely tints; dried in, it shows
  let sol = fl.w + fx.z;
  var tint = max(sol - U.solute * stat[U.N + k].z, 0.0) * mix(1.0, 0.3, clamp(fl.w / max(sol, 1e-9), 0.0, 1.0));
  // a tide line is ~50 µm wide whatever the grid: a coarser cell holds it as a thin dark line across
  // it, not as a film over it, and on average shows far paler than its amount spread flat would
  // (the ink's response saturates: what a line of fraction f of the cell shows is f·(1 − e^(−k·a/f)))
  let fT = min(TIDE_W * f32(U.W) / U.simSize.x, 1.0);
  if (fT < 1.0) { tint = -log(1.0 - fT * (1.0 - exp(-TIDE_K * tint / fT))) / TIDE_K; }
  textureStore(outInk, vec2i(x, y), vec4f(wet, fl.y + s.y + fx.x, fl.z + s.z + fx.y + tint, reached));
  // the bead: its surface height, and its ink as amounts in that column (so the renderer's filtered
  // ratio is the concentration right up to the contact line)
  var h = beadHeight(k);
  var c = select(vec2f(0.0), s.yz / s.x, surfWet(k));
  let mm = cellMm(x, y);
  for (var i = 0u; i < P.n; i++) {
    let dr = drops[P.idx[i / 4u][i % 4u]];
    let tau = (P.tNow - dr.t0 * U.dt) * 1000.0;
    if (tau < 0.0) { continue; }
    // the rim relaxes into the bead the sim holds (capillary time √(ρ r³/γ) ≈ 17 ms at full spread)
    let settle = smoothstep(5.0, 40.0, tau);
    let hi = impactH(dr, mm, tau, false) / U.waterMm;
    if (hi > 0.0 || settle < 1.0) {
      h = mix(hi, h, settle);
      c = mix(vec2f(dr.inkC, dr.inkF), c, settle * select(0.0, 1.0, surfWet(k)));
    }
  }
  textureStore(outWater, vec2i(x, y), vec4f(h, h * c, fl.w + fx.z));
}

// (opt-in) beside outInk, for the renderer: its coarse and fine ink each × its mean depth — bound (fixd[N + k]), in
// the pore water (through the wetted share: at its middle), on the surface (at 0); the tide line's matter
// as soaked evenly through — then the wettest the cell has been (saturation) and outInk's a
@group(1) @binding(2) var outDepth: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(16, 16)
fn packDepth(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y);
  if (!inside(x, y)) { return; }
  let k = idx(x, y);
  let fl = flow[k];
  let fx = fixd[k];
  let s = surf[k];
  let z = fixd[U.N + k];
  let w = clamp(rhoV[k].x / stat[U.N + k].x, 0.0, 1.0);
  let reached = select(0.0, 1.0, fx.w > 0.02 || s.x > 1e-5);
  textureStore(outDepth, vec2i(x, y), vec4f(z.x + fl.y * 0.5 * w, z.y + fl.z * 0.5 * w + 0.5 * tideTint(k, fl, fx), fx.w, reached));
}
