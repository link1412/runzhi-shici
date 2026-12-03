// Pigments on xuan and the unmixing (films/busuanzi-yongmei/docs/vision/DESIGN.md §2.4, §4): the forward model (packages/engine/src/pigments/km.ts
// paintingReflectance), the target (packages/engine/src/unmix/solve.ts targetOf), the projected Levenberg–Marquardt step (refine)
// and the lookup-table path (packages/engine/src/unmix/lut.ts UnmixLut.solve) — a line-for-line port in f32.
// The including shader declares   var<uniform> cst: array<vec4f, CST_N4>   (packages/engine/src/vision/gpu-pack.ts packUnmix: a
// uniform block, so the constants are read through the constant cache — as a storage buffer the solve was 50× slower)
// and, for the solve, var<storage, read> lutW: array<u32> (the table's bytes); the O_* offsets, NB, NP, N_INK, CST_N4
// are defines.
#include "vision/eye.wgsl"

/** constant i of the packed block */
fn C(i: u32) -> f32 { return cst[i >> 2u][i & 3u]; }

// ---------------------------------------------------------------- forward model

/** reflectance and transmittance (over black) of a KM slab with optical thicknesses KX, SX */
fn kmSlab(KX: f32, SX: f32) -> vec2f {
  let S = max(SX, 1e-6);
  let a = 1.0 + KX / S;
  let b = sqrt(max(a * a - 1.0, 1e-12));
  let y = min(b * S, 60.0);
  let e = exp(y);
  let ei = 1.0 / e;
  let sh = 0.5 * (e - ei);
  let ch = 0.5 * (e + ei);
  let den = a * sh + b * ch;
  return vec2f(sh / den, b / den);
}
fn over(R1: f32, T1: f32, Rg: f32) -> f32 { return R1 + T1 * T1 * Rg / (1.0 - R1 * Rg); }

/** the painting's reflectance in band i: [surface layer: minerals, 蛤粉] over [paper: fibres + dyes, 墨, 赭石]
 *  over the backing; mass = fibre layers of the sheet here */
fn paintBand(c: array<f32, NP>, mass: f32, i: u32) -> f32 {
  let PS = C(O_SHEET);
  var Kp = C(O_PKS + i) * PS * mass;
  var Sp = PS * mass;
  var Ks = 0.0;
  var Ss = 0.0;
  for (var j = 0u; j < NP; j++) {
    let a = c[j];
    if (!(a > 0.0)) { continue; }
    let K = a * C(O_K + j * NB + i);
    let S = a * C(O_S + j * NB + i);
    if (C(O_LAYER + j) > 0.5) { Ks += K; Ss += S; } else { Kp += K; Sp += S; }
  }
  let p = kmSlab(Kp, Sp);
  let Rpaper = over(p.x, p.y, C(O_SHEET + 2u));
  if (Ks + Ss > 0.0) {
    let s = kmSlab(Ks, Ss);
    return over(s.x, s.y, Rpaper);
  }
  return Rpaper;
}

/** XYZ of the painting under D65 (the weights' units; the bare sheet is C(O_WHITE)) */
fn paintXyz(c: array<f32, NP>, mass: f32) -> vec3f {
  var x = vec3f(0.0);
  for (var i = 0u; i < NB; i++) {
    let R = paintBand(c, mass, i);
    x += R * vec3f(C(O_WX + i), C(O_WY + i), C(O_WZ + i));
  }
  return x;
}
fn paperWhiteXyz() -> vec3f { return vec3f(C(O_WHITE), C(O_WHITE + 1u), C(O_WHITE + 2u)); }
/** CIELAB of a recipe on the standard sheet, relative to the bare sheet */
fn paintLab(c: array<f32, NP>) -> vec3f { return xyzToLab(paintXyz(c, C(O_SHEET + 1u)), paperWhiteXyz()); }


// ---------------------------------------------------------------- target

fn inkAxis(L: f32) -> vec2f {
  let n = u32(N_INK) - 1u;
  if (L >= C(O_INKL)) { return vec2f(C(O_INKA), C(O_INKB)); }
  if (L <= C(O_INKL + n)) { return vec2f(C(O_INKA + n), C(O_INKB + n)); }
  // L falls along the table: find i with L[i] ≥ L > L[i + 1]
  var lo = 0u;
  var hi = n;
  while (hi - lo > 1u) {
    let mid = (lo + hi) / 2u;
    if (C(O_INKL + mid) > L) { lo = mid; } else { hi = mid; }
  }
  let t = (C(O_INKL + lo) - L) / (C(O_INKL + lo) - C(O_INKL + hi));
  return mix(vec2f(C(O_INKA + lo), C(O_INKB + lo)), vec2f(C(O_INKA + hi), C(O_INKB + hi)), t);
}

/** the percept as a target on the paper: paperWhite → the bare sheet, near-greys onto the 墨 line */
fn targetOf(p: vec3f) -> vec3f {
  let k = pow(1.0 / C(O_SHEET + 3u), 1.0 / 3.0);
  let L = (p.x + 16.0) * k - 16.0;
  var a = p.y * k;
  var b = p.z * k;
  if (C(O_PRM + 4u) > 0.5) {
    let w = exp(-(a * a + b * b) / 36.0);
    let ink = inkAxis(L);
    a += w * ink.x;
    b += w * ink.y;
  }
  return vec3f(L, a, b);
}

// ---------------------------------------------------------------- objective and LM

/** CIE94 frame about the target: residual = (wL ΔL, kC ΔC, kH ΔH) */
struct Frame94 { t: vec3f, u: vec2f, k: vec3f, };
fn frame94(t: vec3f) -> Frame94 {
  let ch = length(t.yz);
  var f: Frame94;
  f.t = t;
  f.u = select(vec2f(1.0, 0.0), t.yz / ch, ch > 1e-6);
  f.k = vec3f(C(O_PRM), C(O_PRM + 1u) / (1.0 + 0.045 * ch), C(O_PRM + 2u) / (1.0 + 0.015 * ch));
  return f;
}
fn res94(L: vec3f, f: Frame94) -> vec3f {
  let d = L - f.t;
  return f.k * vec3f(d.x, d.y * f.u.x + d.z * f.u.y, d.z * f.u.x - d.y * f.u.y);
}

struct Obj { F: f32, dE: f32, lab: vec3f, };
fn objective(c: array<f32, NP>, f: Frame94) -> Obj {
  let L = paintLab(c);
  let r = res94(L, f);
  let eab = max(0.0, length(r.yz) - C(O_PRM + 3u));
  let e2 = r.x * r.x + eab * eab;
  var cost = 0.0;
  for (var j = 0u; j < NP; j++) { cost += C(O_COST + j) * c[j]; }
  var o: Obj;
  o.F = e2 + cost;
  o.dE = sqrt(e2);
  o.lab = L;
  return o;
}

struct Sol { c: array<f32, NP>, F: f32, dE: f32, lab: vec3f, };

/** n × n (row-major, n ≤ 9) A x = b by Gaussian elimination with partial pivoting, in place; false if singular */
fn solveLinear(A: ptr<function, array<f32, 81>>, b: ptr<function, array<f32, 9>>, n: u32) -> bool {
  for (var k = 0u; k < n; k++) {
    var piv = k;
    for (var i = k + 1u; i < n; i++) { if (abs((*A)[i * n + k]) > abs((*A)[piv * n + k])) { piv = i; } }
    if (abs((*A)[piv * n + k]) < 1e-20) { return false; }
    if (piv != k) {
      for (var j = 0u; j < n; j++) {
        let tmp = (*A)[k * n + j];
        (*A)[k * n + j] = (*A)[piv * n + j];
        (*A)[piv * n + j] = tmp;
      }
      let tb = (*b)[k];
      (*b)[k] = (*b)[piv];
      (*b)[piv] = tb;
    }
    for (var i = k + 1u; i < n; i++) {
      let q = (*A)[i * n + k] / (*A)[k * n + k];
      for (var j = k; j < n; j++) { (*A)[i * n + j] -= q * (*A)[k * n + j]; }
      (*b)[i] -= q * (*b)[k];
    }
  }
  for (var ii = 0u; ii < n; ii++) {
    let i = n - 1u - ii;
    var s = (*b)[i];
    for (var j = i + 1u; j < n; j++) { s -= (*A)[i * n + j] * (*b)[j]; }
    (*b)[i] = s / (*A)[i * n + i];
  }
  return true;
}

const FD_H: f32 = 1e-3; // coats (the CPU uses 1e-4 in f64)

/** projected LM from c0 with the pigment set fixed: lo[j] < 0 off, else its lower bound; `attempts` damping
 *  increases per step */
fn refine(t: vec3f, c0: array<f32, NP>, lo: array<f32, NP>, iters: u32, attempts: u32) -> Sol {
  let fr = frame94(t);
  let tol = C(O_PRM + 3u);
  var c: array<f32, NP>;
  for (var j = 0u; j < NP; j++) { c[j] = select(clamp(c0[j], max(lo[j], 0.0), C(O_CMAX + j)), 0.0, lo[j] < 0.0); }
  var ob = objective(c, fr);
  var mu = 1e-2;
  var J: array<vec3f, NP>;
  var g: array<f32, NP>;
  var fidx: array<u32, NP>;
  var done = false;
  for (var it = 0u; it < iters && !done; it++) {
    let r0 = res94(ob.lab, fr);
    let dab = length(r0.yz);
    let sab = select(0.0, (dab - tol) / dab, dab > tol);
    let sk = vec3f(1.0, sab, sab);
    let r = r0 * sk;
    var n = 0u;
    for (var j = 0u; j < NP; j++) {
      if (lo[j] < 0.0) { continue; }
      let h = select(-FD_H, FD_H, c[j] + FD_H <= C(O_CMAX + j));
      var cj = c;
      cj[j] = c[j] + h;
      let rj = res94(paintLab(cj), fr);
      J[j] = sk * (rj - r0) / h;
      g[j] = 2.0 * dot(J[j], r) + C(O_COST + j);
      let lb = max(lo[j], 0.0);
      if (c[j] <= lb && g[j] >= 0.0) { continue; }
      if (c[j] >= C(O_CMAX + j) && g[j] <= 0.0) { continue; }
      fidx[n] = j;
      n++;
    }
    if (n == 0u) { break; }
    var improved = false;
    for (var attempt = 0u; attempt < attempts && !improved; attempt++) {
      var A: array<f32, 81>;
      var b: array<f32, 9>;
      for (var p = 0u; p < n; p++) {
        let jp = fidx[p];
        for (var q = 0u; q < n; q++) { A[p * n + q] = 2.0 * dot(J[jp], J[fidx[q]]); }
        A[p * n + p] = A[p * n + p] * (1.0 + mu) + 1e-9;
        b[p] = -g[jp];
      }
      if (!solveLinear(&A, &b, n)) { mu *= 10.0; continue; }
      var trial = c;
      for (var p = 0u; p < n; p++) {
        let j = fidx[p];
        trial[j] = clamp(c[j] + b[p], max(lo[j], 0.0), C(O_CMAX + j));
      }
      let ot = objective(trial, fr);
      if (ot.F < ob.F) {
        let dF = ob.F - ot.F;
        c = trial;
        ob = ot;
        mu = max(mu * 0.3, 1e-6);
        improved = true;
        if (dF < 1e-6 * max(1.0, ob.F)) { done = true; }
      } else {
        mu *= 6.0;
      }
    }
    if (!improved) { break; }
  }
  var s: Sol;
  s.c = c;
  s.F = ob.F;
  for (var j = 0u; j < NP; j++) { if (c[j] > 1e-6) { s.F += C(O_FIXED + j); } }
  s.dE = ob.dE;
  s.lab = ob.lab;
  return s;
}

// ---------------------------------------------------------------- the lookup table

fn lutByte(k: u32) -> u32 { return (lutW[k >> 2u] >> ((k & 3u) * 8u)) & 255u; }

struct Cell { i0: vec3u, f: vec3f, };
fn cellOf(t: vec3f) -> Cell {
  let g0 = vec3f(C(O_GRID), C(O_GRID + 3u), C(O_GRID + 6u));
  let g1 = vec3f(C(O_GRID + 1u), C(O_GRID + 4u), C(O_GRID + 7u));
  let n = vec3f(C(O_GRID + 2u), C(O_GRID + 5u), C(O_GRID + 8u));
  let x = clamp((t - g0) / (g1 - g0) * (n - 1.0), vec3f(0.0), n - 1.0);
  let i0 = min(floor(x), n - 2.0);
  var o: Cell;
  o.i0 = vec3u(i0);
  o.f = x - i0;
  return o;
}
fn cornerBase(cl: Cell, corner: u32) -> u32 {
  let nL = u32(C(O_GRID + 2u));
  let na = u32(C(O_GRID + 5u));
  let d = vec3u(corner & 1u, (corner >> 1u) & 1u, (corner >> 2u) & 1u);
  let i = cl.i0 + d;
  return (i.z * na * nL + i.y * nL + i.x) * 12u;
}

struct LutSol { s: Sol, sets: u32, };

/** the real-time path (packages/engine/src/unmix/lut.ts UnmixLut.solve): trilinear start; each distinct pigment set of the cell's
 *  corners gets one LM step, the two best (objective with fixed charges; ties keep corner order) get iters − 1 more,
 *  the lowest objective wins. Three damping increases per step. */
fn unmixLut(t: vec3f, iters: u32) -> LutSol {
  let attempts = 3u;
  let cl = cellOf(t);
  var c0: array<f32, NP>;
  var masks: array<u32, 8>;
  var nm = 0u;
  for (var corner = 0u; corner < 8u; corner++) {
    let base = cornerBase(cl, corner);
    let w = select(1.0 - cl.f.x, cl.f.x, (corner & 1u) != 0u) * select(1.0 - cl.f.y, cl.f.y, (corner & 2u) != 0u)
      * select(1.0 - cl.f.z, cl.f.z, (corner & 4u) != 0u);
    var m = 0u;
    for (var j = 0u; j < NP; j++) {
      let q = lutByte(base + j);
      c0[j] += w * f32(q) / 255.0;
      if (q > 0u) { m |= 1u << j; }
    }
    var seen = false;
    for (var k = 0u; k < nm; k++) { if (masks[k] == m) { seen = true; } }
    if (!seen) { masks[nm] = m; nm++; }
  }
  for (var j = 0u; j < NP; j++) { c0[j] = c0[j] * c0[j] * C(O_CMAX + j); }
  // one step for every set, keeping the two best
  var b1: Sol;
  var b2: Sol;
  b1.F = 3.4e38;
  b2.F = 3.4e38;
  var m1 = 0u;
  var m2 = 0u;
  var n2 = 0u;
  for (var k = 0u; k < nm; k++) {
    let s = refine(t, c0, loOf(masks[k]), min(1u, iters), attempts);
    if (s.F < b1.F) { b2 = b1; m2 = m1; b1 = s; m1 = masks[k]; } else if (s.F < b2.F) { b2 = s; m2 = masks[k]; }
    n2 = min(n2 + 1u, 2u);
  }
  var best = b1;
  if (iters > 1u) {
    for (var k = 0u; k < n2; k++) {
      var cs = b1.c;
      var ms = m1;
      if (k == 1u) { cs = b2.c; ms = m2; }
      let r = refine(t, cs, loOf(ms), iters - 1u, attempts);
      if (k == 0u || r.F < best.F - 1e-6) { best = r; }
    }
  }
  var o: LutSol;
  o.s = best;
  o.sets = nm;
  return o;
}

fn loOf(m: u32) -> array<f32, NP> {
  var lo: array<f32, NP>;
  for (var j = 0u; j < NP; j++) { lo[j] = select(-1.0, C(O_CMIN + j), (m & (1u << j)) != 0u); }
  return lo;
}
