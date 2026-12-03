// The brushes and their water onto the sheet (films/busuanzi-yongmei/docs/brush/DESIGN.md §3.3, §5), run by packages/engine/src/brush/deposit.ts
// at the end of each ink-sim step (after the beads: what it leaves on the surface soaks in at the next flow,
// not stirred into one bead with the whole stroke — media/ink.ts InkSource). Three passes over the step's
// entries: per ink step a header (its first entry, then how many deposits, node passes and dips), the
// entries in that order.
//
// dipStep — per brush dipped as a stroke begins: what the painter does to it, in order, node by node (set it;
//   soak it in clean water; dip it to a depth from the tip into ink, where the hair in the pool fills and its
//   ink turns toward the pool's; wipe it; rinse it; blot it).
// deposit — per cell under a stroke during this step. The tuft's footprint at each solver step is a strip of
//   chords across it (brush.ts footprint: every section, root to tip; one clear of the paper is a chord of no
//   width with a negative depth, so the strip tapers to where the tuft comes down). Between two solver steps
//   each triangle of the strip moves; a cell is covered for the part of the sub-step its centre is inside
//   (the edge functions are linear in time for a strip that translates), so the footprint sweeps and a fast
//   stroke still wets every cell it passes. Under the tuft, the hair touches the cell in proportion c: the
//   hair's relief against its reach there — the share of the paper it can touch, which grows with the press
//   toward what a dry brush's clumped hair allows (stiff dry clumps keep their gaps however hard they are
//   pressed), and in a wet brush the water bridges the clumps and its meniscus draws the hair down, pressed
//   or not; the paper's own high fibres are touched first. The hair's relief is the streaks Y01 measured in dry-brush strokes, with finer hair lines than
//   its photographs resolve (packages/engine/assets/brush/relief.json; equalized, so a reach f touches f of it), looked up
//   where they were measured — in the stroke's frame: across it from the handle's path (a bundle of hair
//   keeps its place in the brush), along it fixed to the paper (where a bundle lifts, it skips). Attached to
//   the hair instead, a cell would see the whole contact patch slide over it and some hair would touch
//   every cell: no gaps survive.
//   The cell moves toward capillary equilibrium with the brush: the brush's suction at its saturation (the
//   hair holds harder toward the tip, where it packs closest), less the press, against the paper's (van
//   Genuchten curves for both); a press beyond what the brush holds back leaves water standing on the sheet.
//   Two ways at once: the water through the tuft, over the contact time Σ c dt at a rate that follows the
//   brush's relative permeability (a full brush gives in ms, an emptying one ever more slowly); and the film
//   on the hairs, wiped off by the fibres per mm of hair slid past in contact, Σ c |Δx| (so a dry brush marks
//   where it touches, at any speed, and nowhere else). One-way: a cell wetter than the equilibrium gives
//   nothing back.
// nodeStep — per brush in use: the water each node gave (fixed-point sums, so the order of the cells' adds
//   does not matter) off its store; then water moves along the tuft as Darcy has it — between neighbours,
//   by the difference in how hard they hold it, through the tuft's section, at their relative permeability
//   — carrying its ink (so the belly feeds the tip, and the tip is the last to dry).

struct DU {
  W: u32, H: u32, perSeg: u32, entryBase: u32,   // the sim's cells; sections per segment; where the entries start (words)
  simMin: vec2f, simSize: vec2f,
  paperMin: vec2f, paperSize: vec2f,       // the paper texture's window (mm)
  paperLod: f32, paperCap: f32, unitUl: f32, dtInk: f32,   // its mip for a cell; its height scale (mm); µL per water unit in a cell; s per ink step
  tauC: f32, krExp: f32, psiP: f32, nP: f32,
  kP: f32, poolP: f32, covDry: f32, covWet: f32,
  soft: f32, bridgeLo: f32, bridgeHi: f32, dtSolver: f32,
  dbgOn: u32, slide: f32, filmExp: f32, covD0: f32,
  covSoft: f32, paperW: f32, vBridge: f32, reliefAlong: f32,
  dipTau: f32, pad0: f32, pad1: f32, pad2: f32,
};

// one entry: a stroke's deposit, a brush's node pass or its dips, in one ink step
struct Entry {
  origin: vec2i, size: vec2u,   // deposit: the cells to visit
  j0: u32, j1: u32,             // deposit: its solver sub-steps [j0, j1), from step j to j + 1; dips: the dips [j0, j1)
  a: f32, b: f32,               // deposit: this ink step's window, in solver steps from the stroke's start
  rec: u32, node: u32, brush: u32, frame: u32,   // deposit: its first chord (step 0); the brush's first node; which brush; deposit: its first frame
};

struct BrushInfo {
  psiN: f32, reliefW: f32, pad0: f32, pad3: f32,      // the hair's retention curve's n; its relief map's width (mm)
  nodes: u32, nChord: u32, pad1: u32, pad2: u32,      // nodes; chords per solver step (n·perSeg + 1)
};

@group(0) @binding(0) var<uniform> U: DU;
@group(0) @binding(1) var<storage, read> chords: array<vec4f>;      // per chord: (ax, ay, bx, by), (la, lb, depth, s mm)
@group(0) @binding(2) var<storage, read> ent: array<u32>;           // per ink step a header, then the entries (12 words each)
@group(0) @binding(3) var<uniform> brushes: array<BrushInfo, 16>;   // (deposit.ts MAX_BRUSHES)
@group(0) @binding(4) var<storage, read_write> nodes: array<vec4f>;  // water (µL), capacity (µL), coarse / fine ink per unit water
@group(0) @binding(5) var<storage, read_write> draw: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> surf: array<vec4f>;
@group(0) @binding(7) var<storage, read> rhoV: array<vec4f>;     // ρ, mx, my, pinned
@group(0) @binding(8) var<storage, read> stat: array<vec4f>;
@group(0) @binding(9) var<storage, read> clock: array<u32>;
@group(0) @binding(10) var reliefTex: texture_2d<f32>;
@group(0) @binding(11) var reliefSamp: sampler;     // across: mirrored; along the hair: repeat
@group(0) @binding(12) var paperA: texture_2d<f32>;
@group(0) @binding(13) var paperSamp: sampler;
@group(0) @binding(14) var<storage, read> frames: array<vec4f>;   // per step: the way the handle goes (m), ℓ − x·m, w − x·m⊥
@group(0) @binding(15) var<storage, read_write> dbg: array<vec4f>;  // (lab) per cell: contact time (s), coarse ink given, water given, hair slid
@group(0) @binding(16) var<uniform> nodeInfo: array<vec4f, 256>;   // per node: its suction scale (kPa), its share of the tuft (root 0 … tip 1), its link's conductance toward the tip (µL/(s·kPa))
@group(0) @binding(17) var<storage, read> ops: array<vec4f>;       // per dip: (op, a, b, c), (d, e, f, 0)

const FX = 1048576.0;   // fixed point: 2⁻²⁰ µL

fn header() -> vec4u {
  let o = clock[0] * 4u;
  return vec4u(ent[o], ent[o + 1u], ent[o + 2u], ent[o + 3u]);
}

fn entry(i: u32) -> Entry {
  let o = U.entryBase + i * 12u;
  var e: Entry;
  e.origin = vec2i(bitcast<i32>(ent[o]), bitcast<i32>(ent[o + 1u]));
  e.size = vec2u(ent[o + 2u], ent[o + 3u]);
  e.j0 = ent[o + 4u];
  e.j1 = ent[o + 5u];
  e.a = bitcast<f32>(ent[o + 6u]);
  e.b = bitcast<f32>(ent[o + 7u]);
  e.rec = ent[o + 8u];
  e.node = ent[o + 9u];
  e.brush = ent[o + 10u];
  e.frame = ent[o + 11u];
  return e;
}

fn cellMm(x: i32, y: i32) -> vec2f {
  return U.simMin + (vec2f(f32(x), f32(y)) + 0.5) / vec2f(f32(U.W), f32(U.H)) * U.simSize;
}

// van Genuchten: suction (kPa) at saturation S, and saturation at suction ψ
fn vgPsi(S: f32, psi0: f32, n: f32) -> f32 {
  let m = 1.0 - 1.0 / n;
  return psi0 * pow(max(pow(clamp(S, 1e-3, 1.0), -1.0 / m) - 1.0, 1e-12), 1.0 / n);
}
fn vgSat(psi: f32, psi0: f32, n: f32) -> f32 {
  let m = 1.0 - 1.0 / n;
  return pow(1.0 + pow(max(psi / psi0, 1e-12), n), -m);
}

// how far the point at barycentrics l of a moving triangle goes over its sub-step (mm)
fn travel(l: vec3f, p0: vec2f, q0: vec2f, r0: vec2f, p1: vec2f, q1: vec2f, r1: vec2f) -> f32 {
  return length(l.x * (p1 - p0) + l.y * (q1 - q0) + l.z * (r1 - r0));
}

fn edgeF(p: vec2f, q: vec2f, x: vec2f) -> f32 {
  let e = q - p;
  let d = x - p;
  return e.x * d.y - e.y * d.x;
}

// A triangle moving linearly over a sub-step (corners p, q, r at its start, p1, q1, r1 at its end): the part
// [t0, t1] of the window [ta, tb] that x spends inside, and x's barycentric coordinates at its middle.
struct Hit { ok: bool, t0: f32, t1: f32, l: vec3f, };
fn sweep(x: vec2f, p0: vec2f, q0: vec2f, r0: vec2f, p1: vec2f, q1: vec2f, r1: vec2f, ta: f32, tb: f32) -> Hit {
  var h: Hit;
  h.ok = false;
  let area = edgeF(0.5 * (p0 + p1), 0.5 * (q0 + q1), 0.5 * (r0 + r1));
  if (abs(area) < 1e-9) { return h; }
  let sg = sign(area);
  let e0 = vec3f(edgeF(q0, r0, x), edgeF(r0, p0, x), edgeF(p0, q0, x)) * sg;
  let e1 = vec3f(edgeF(q1, r1, x), edgeF(r1, p1, x), edgeF(p1, q1, x)) * sg;
  var lo = ta;
  var hi = tb;
  for (var m = 0; m < 3; m++) {
    let u0 = e0[m];
    let u1 = e1[m];
    if (u0 < 0.0 && u1 < 0.0) { return h; }
    if (u0 < 0.0) { lo = max(lo, u0 / (u0 - u1)); }        // comes inside this edge at t*
    else if (u1 < 0.0) { hi = min(hi, u0 / (u0 - u1)); }   // leaves at t*
  }
  if (hi <= lo) { return h; }
  let tm = 0.5 * (lo + hi);
  let p = mix(p0, p1, tm);
  let q = mix(q0, q1, tm);
  let r = mix(r0, r1, tm);
  let ar = edgeF(p, q, r);
  if (abs(ar) < 1e-12) { return h; }
  var l = clamp(vec3f(edgeF(q, r, x), edgeF(r, p, x), edgeF(p, q, x)) / ar, vec3f(0.0), vec3f(1.0));
  h.l = l / max(l.x + l.y + l.z, 1e-6);
  h.t0 = lo;
  h.t1 = hi;
  h.ok = true;
  return h;
}

// a node's saturation, interpolated along the tuft (nf: node index, fractional)
fn satAt(base: u32, count: u32, nf: f32) -> f32 {
  let i0 = min(u32(max(floor(nf), 0.0)), count - 2u);
  let f = clamp(nf - f32(i0), 0.0, 1.0);
  let a = nodes[base + i0];
  let b = nodes[base + i0 + 1u];
  return mix(a.x / max(a.y, 1e-9), b.x / max(b.y, 1e-9), f);
}

// one dip, on one node (water µL, capacity, ink; its share of the tuft, root 0 … tip 1)
fn dipNode(v: vec4f, span: vec2f, A: vec4f, B: vec4f) -> vec4f {
  var W = v.x;
  let cap = v.y;
  var ink = v.zw;
  switch u32(A.x) {
    // set: at saturation a, ink (b, c)
    case 0u: { W = A.y * cap; ink = A.zw; }
    // soak: full of clean water, its ink diluted by what it took up
    case 1u: { ink *= W / max(cap, 1e-9); W = cap; }
    // dip to depth a from the tip, into ink (d, e) for f s: the part in the pool fills with it, and the ink in
    // that part trades with the pool's
    case 2u: {
      let r = clamp((span.y - (1.0 - A.y)) / max(span.y - span.x, 1e-6), 0.0, 1.0);
      let take = r * (cap - W);
      ink = select(ink, (W * ink + take * B.xy) / (W + take), W + take > 1e-9);
      W += take;
      ink = mix(ink, B.xy, r * (1.0 - exp(-B.z / U.dipTau)));
    }
    // wipe: keep a of the water
    case 3u: { W *= A.y; }
    // rinse: full of clean water, a of the ink left
    case 4u: { ink *= A.y; W = cap; }
    // blot: keep a of the water; the paper's fibres hold back half the soot in what it takes, which stays
    default: { ink *= (1.0 + A.y) / (2.0 * max(A.y, 1e-6)); W *= A.y; }
  }
  return vec4f(W, cap, ink);
}

@compute @workgroup_size(16)
fn dipStep(@builtin(local_invocation_id) lid: vec3u, @builtin(workgroup_id) wid: vec3u) {
  let h = header();
  let e = entry(h.x + h.y + h.z + wid.z);
  if (lid.x >= brushes[e.brush].nodes) { return; }
  let k = e.node + lid.x;
  var v = nodes[k];
  for (var o = e.j0; o < e.j1; o++) {
    v = dipNode(v, nodeInfo[k].yz, ops[2u * o], ops[2u * o + 1u]);
  }
  nodes[k] = v;
}

@compute @workgroup_size(8, 8, 1)
fn deposit(@builtin(global_invocation_id) gid: vec3u) {
  let e = entry(header().x + gid.z);
  if (gid.x >= e.size.x || gid.y >= e.size.y) { return; }
  let cx = e.origin.x + i32(gid.x);
  let cy = e.origin.y + i32(gid.y);
  if (cx < 0 || cy < 0 || cx >= i32(U.W) || cy >= i32(U.H)) { return; }
  let k = u32(cy) * U.W + u32(cx);
  let x = cellMm(cx, cy);
  let br = brushes[e.brush];
  let C = br.nChord;
  // the paper's own relief here: high fibres are touched first
  let hp = 1.0 - exp(-textureSampleLevel(paperA, paperSamp, (x - U.paperMin) / U.paperSize, U.paperLod).g / U.paperCap);
  let paperSway = U.paperW * (0.5 - hp);
  var T = 0.0;     // contact time, s
  var sN = 0.0;    // × node index
  var sD = 0.0;    // × depth pressed
  var D = 0.0;     // hair slid past in contact, mm
  for (var j = e.j0; j < e.j1; j++) {
    let ta = max(e.a - f32(j), 0.0);
    let tb = min(e.b - f32(j), 1.0);
    if (tb <= ta) { continue; }
    let r0 = e.rec + j * C;
    let r1 = r0 + C;
    let F0 = frames[e.frame + j];
    let F1 = frames[e.frame + j + 1u];
    for (var i = 0u; i + 1u < C; i++) {
      // the quad between sections i and i + 1, at the sub-step's start (0) and end (1)
      let a0 = chords[2u * (r0 + i) + 1u];
      let b0 = chords[2u * (r0 + i + 1u) + 1u];
      let a1 = chords[2u * (r1 + i) + 1u];
      let b1 = chords[2u * (r1 + i + 1u) + 1u];
      if (max(max(a0.z, b0.z), max(a1.z, b1.z)) <= 0.0) { continue; }
      let A0 = chords[2u * (r0 + i)];
      let B0 = chords[2u * (r0 + i + 1u)];
      let A1 = chords[2u * (r1 + i)];
      let B1 = chords[2u * (r1 + i + 1u)];
      let lo = min(min(min(A0.xy, A0.zw), min(B0.xy, B0.zw)), min(min(A1.xy, A1.zw), min(B1.xy, B1.zw)));
      let hi = max(max(max(A0.xy, A0.zw), max(B0.xy, B0.zw)), max(max(A1.xy, A1.zw), max(B1.xy, B1.zw)));
      if (any(x < lo) || any(x > hi)) { continue; }
      let nA = f32(i) / f32(U.perSeg);
      let nB = f32(i + 1u) / f32(U.perSeg);
      // two triangles: (a_i, b_i, b_i+1) and (a_i, b_i+1, a_i+1); per corner (across −1 / +1, lateral mm,
      // the chord's depth, s mm) and its node index
      for (var tri = 0; tri < 2; tri++) {
        var hit: Hit;
        var va: vec4f; var vb: vec4f; var vc: vec4f;
        var na: f32; var nb: f32; var nc: f32;
        var go: f32;
        if (tri == 0) {
          hit = sweep(x, A0.xy, A0.zw, B0.zw, A1.xy, A1.zw, B1.zw, ta, tb);
          if (!hit.ok) { continue; }
          go = travel(hit.l, A0.xy, A0.zw, B0.zw, A1.xy, A1.zw, B1.zw);
          let tm = 0.5 * (hit.t0 + hit.t1);
          let ca = mix(a0, a1, tm);
          let cb = mix(b0, b1, tm);
          va = vec4f(-1.0, ca.x, ca.z, tm); vb = vec4f(1.0, ca.y, ca.z, tm); vc = vec4f(1.0, cb.y, cb.z, tm);
          na = nA; nb = nA; nc = nB;
        } else {
          hit = sweep(x, A0.xy, B0.zw, B0.xy, A1.xy, B1.zw, B1.xy, ta, tb);
          if (!hit.ok) { continue; }
          go = travel(hit.l, A0.xy, B0.zw, B0.xy, A1.xy, B1.zw, B1.xy);
          let tm = 0.5 * (hit.t0 + hit.t1);
          let ca = mix(a0, a1, tm);
          let cb = mix(b0, b1, tm);
          va = vec4f(-1.0, ca.x, ca.z, tm); vb = vec4f(1.0, cb.y, cb.z, tm); vc = vec4f(-1.0, cb.x, cb.z, tm);
          na = nA; nb = nB; nc = nB;
        }
        let v = hit.l.x * va + hit.l.y * vb + hit.l.z * vc;
        let nf = hit.l.x * na + hit.l.y * nb + hit.l.z * nc;
        // pressed deepest mid-chord, not at all at its ends
        let d = v.z * (1.0 - v.x * v.x);
        if (d <= -U.soft) { continue; }
        let Sb = satAt(e.node, br.nodes, nf);
        // the cell in the stroke's frame at this moment (v.w: the moment, in the sub-step)
        let F = mix(F0, F1, v.w);
        let m = normalize(F.xy);
        let along = dot(x, m) + F.z;
        let across = dot(x, vec2f(-m.y, m.x)) + F.w;
        let hb = textureSampleLevel(reliefTex, reliefSamp, vec2f(0.5 + across / br.reliefW, along / (U.reliefAlong * br.reliefW)), 0.0).r;
        // the water bridges the clumps if the hair lingers (go: mm this sub-step)
        let bridge = smoothstep(U.bridgeLo, U.bridgeHi, Sb) * (1.0 - exp(-U.vBridge * U.dtSolver / max(go, 1e-6)));
        let reach = mix(U.covDry * (1.0 - exp(-max(d, 0.0) / U.covD0)), U.covWet, bridge);
        let c = 1.0 - smoothstep(-U.covSoft, U.covSoft, (1.0 - hb) - reach + paperSway);
        let w = c * (hit.t1 - hit.t0) * U.dtSolver;
        D += c * (hit.t1 - hit.t0) * go;
        T += w;
        sN += w * nf;
        sD += w * max(d, 0.0);
      }
    }
  }
  let g = give(k, e, br, T, D, sN, sD);
  if (U.dbgOn != 0u) {
    dbg[k] += vec4f(T, g.y, g.x, D);
  }
}

// toward equilibrium with the brush, through the tuft over the contact time T and from the film over the
// slide D: the water the cell takes (units), added to it; and the coarse ink in it
fn give(k: u32, e: Entry, br: BrushInfo, T: f32, D: f32, sN: f32, sD: f32) -> vec2f {
  if (T <= 0.0) { return vec2f(0.0); }
  let nf = sN / T;
  let i0 = min(u32(max(floor(nf), 0.0)), br.nodes - 2u);
  let f = clamp(nf - f32(i0), 0.0, 1.0);
  let n0 = nodes[e.node + i0];
  let n1 = nodes[e.node + i0 + 1u];
  let Sb = clamp(mix(n0.x / max(n0.y, 1e-9), n1.x / max(n1.y, 1e-9), f), 0.0, 1.0);
  let ink = mix(n0.zw, n1.zw, f);
  let psi0 = mix(nodeInfo[e.node + i0].x, nodeInfo[e.node + i0 + 1u].x, f);
  let pe = vgPsi(Sb, psi0, br.psiN) - U.kP * sD / T;
  let Seq = select(vgSat(pe, U.psiP, U.nP), 1.0 - pe / U.poolP, pe <= 0.0);
  let cap = stat[U.W * U.H + k].x;
  var s = surf[k];
  let Sp = (rhoV[k].x + s.x) / cap;
  if (Seq <= Sp) { return vec2f(0.0); }
  let E = T * pow(max(Sb, 1e-6), U.krExp) / U.tauC + D * pow(max(Sb, 1e-6), U.filmExp) / U.slide;
  let dW = (Seq - Sp) * (1.0 - exp(-E)) * cap;
  s += vec4f(dW, dW * ink.x, dW * ink.y, 0.0);
  surf[k] = s;
  let ul = dW * U.unitUl * FX;
  atomicAdd(&draw[e.node + i0], u32(round(ul * (1.0 - f))));
  atomicAdd(&draw[e.node + i0 + 1u], u32(round(ul * f)));
  return vec2f(dW, dW * ink.x);
}

// Two neighbouring nodes sharing water W (capacities cI, cJ; suction scales pI, pJ; n): node i's saturation
// at the split where both hold their water equally hard (the suction falls as a node fills, so bisect).
fn split(W: f32, cI: f32, cJ: f32, pI: f32, pJ: f32, n: f32) -> f32 {
  var lo = max(0.0, (W - cJ) / cI);
  var hi = min(1.0, W / cI);
  if (hi <= lo) { return hi; }
  for (var it = 0; it < 24; it++) {
    let m = 0.5 * (lo + hi);
    if (vgPsi(m, pI, n) > vgPsi((W - cI * m) / cJ, pJ, n)) { lo = m; } else { hi = m; }
  }
  return 0.5 * (lo + hi);
}

var<workgroup> shW: array<f32, 16>;
var<workgroup> shC: array<f32, 16>;
var<workgroup> shI: array<vec2f, 16>;
var<workgroup> shF: array<f32, 16>;

@compute @workgroup_size(16)
fn nodeStep(@builtin(local_invocation_id) lid: vec3u, @builtin(workgroup_id) wid: vec3u) {
  let h = header();
  let e = entry(h.x + h.y + wid.z);
  let br = brushes[e.brush];
  let i = lid.x;
  let live = i < br.nodes;
  var v = vec4f(0.0, 1.0, 0.0, 0.0);
  if (live) {
    v = nodes[e.node + i];
    v.x = max(v.x - f32(atomicExchange(&draw[e.node + i], 0u)) / FX, 0.0);
  }
  shW[i] = v.x;
  shC[i] = max(v.y, 1e-9);
  shI[i] = v.zw;
  workgroupBarrier();
  // link i, to node i + 1, F into i: toward the node that holds harder, but no further than half the way to
  // the split at which both hold their water equally hard (so a link never overshoots, and a node feeding
  // both its neighbours never gives more than it has, nor takes more than it holds)
  var F = 0.0;
  if (i + 1u < br.nodes) {
    let j = i + 1u;
    let pI = nodeInfo[e.node + i];
    let pJ = nodeInfo[e.node + j].x;
    let W = shW[i] + shW[j];
    let toward = split(W, shC[i], shC[j], pI.x, pJ, br.psiN) * shC[i] - shW[i];
    let kr = pow(clamp(W / (shC[i] + shC[j]), 0.0, 1.0), U.krExp);
    let q = pI.w * kr * (vgPsi(shW[i] / shC[i], pI.x, br.psiN) - vgPsi(shW[j] / shC[j], pJ, br.psiN)) * U.dtInk;
    F = select(0.0, sign(toward) * min(abs(q), 0.5 * abs(toward)), q * toward > 0.0);
  }
  shF[i] = F;
  workgroupBarrier();
  if (!live) { return; }
  // the water carries the ink of the node it leaves
  let Fl = select(0.0, shF[max(i, 1u) - 1u], i > 0u);
  let W = v.x + F - Fl;
  let A = v.x * v.zw + F * select(v.zw, shI[min(i + 1u, 15u)], F > 0.0) - Fl * select(shI[max(i, 1u) - 1u], v.zw, Fl > 0.0);
  nodes[e.node + i] = vec4f(max(W, 0.0), v.y, select(v.zw, A / W, W > 1e-9));
}
