import Foundation
import simd

// ---------------- 3D 值噪声 ----------------
func h3(_ i: Int32, _ j: Int32, _ k: Int32) -> Float {
  var n = UInt32(bitPattern: i &* 374761393 &+ j &* 668265263 &+ k &* 1442695041)
  n = (n ^ (n >> 13)) &* 1274126177; return Float(n ^ (n >> 16)) / Float(UInt32.max)
}
func noise3(_ p: F3) -> Float {
  let i = floor(p.x), j = floor(p.y), k = floor(p.z); let f = F3(p.x - i, p.y - j, p.z - k); let u = f * f * (F3(repeating: 3) - 2 * f)
  let a = Int32(i), b = Int32(j), c = Int32(k)
  func L(_ dz: Int32) -> Float { lerpf(lerpf(h3(a, b, c &+ dz), h3(a &+ 1, b, c &+ dz), u.x), lerpf(h3(a, b &+ 1, c &+ dz), h3(a &+ 1, b &+ 1, c &+ dz), u.x), u.y) }
  return lerpf(L(0), L(1), u.z)
}
func ridged3(_ p: F3, _ oct: Int) -> Float {
  var s: Float = 0, a: Float = 0.55, q = p, w: Float = 1
  for _ in 0..<oct { var n = 1 - abs(noise3(q) * 2 - 1); n = n * n * w; s += n * a; w = clampf(n * 1.8); q = q * 2.07 + F3(3.1, 1.7, 5.3); a *= 0.5 }
  return s
}
func gridNormals(_ v: inout [MV], _ cols: Int, _ rows: Int, flip: Bool) {
  for j in 0..<rows { for i in 0..<cols {
    let a = v[j * cols + max(i - 1, 0)].pos, b = v[j * cols + min(i + 1, cols - 1)].pos
    let c = v[max(j - 1, 0) * cols + i].pos, d = v[min(j + 1, rows - 1) * cols + i].pos
    var n = cross(F3(b.x - a.x, b.y - a.y, b.z - a.z), F3(d.x - c.x, d.y - c.y, d.z - c.z))
    let l = length(n); n = l > 1e-8 ? n / l : F3(0, 1, 0); if flip { n = -n }
    v[j * cols + i].nrm = f4(n, 0)
  } }
}
// ---------------- 剑峰 ----------------
let SW_H: Float = 30, SW_R: Float = 6.2
func swordPoint(_ th: Float, _ v: Float) -> (F3, Float, Float) {
  let tw = th + 0.28 * v
  let ct = cos(th), st = sin(th)
  let p: Float = 1.18
  let rr = 1 / pow(pow(abs(ct) / 1.0, p) + pow(abs(st) / 0.56, p), 1 / p)
  var R = SW_R * pow(max(0, 1 - v), 0.86) + 0.55 * max(0, 1 - v * 1.2)
  func ang(_ a: Float) -> Float { atan2(sin(th - a), cos(th - a)) }
  R += 2.1 * exp(-pow((v - 0.17) / 0.055, 2)) * exp(-pow(ang(2.75) / 0.45, 2))
  R += 1.5 * exp(-pow((v - 0.34) / 0.045, 2)) * exp(-pow(ang(0.35) / 0.4, 2))
  R += 1.9 * exp(-pow((v - 0.08) / 0.06, 2)) * exp(-pow(ang(-0.9) / 0.6, 2))
  let damp = sstep(0.04, 0.5, abs(st))
  let q = F3(ct * 3.1, v * 13, st * 3.1)
  let r1 = ridged3(q, 5), r2 = noise3(q * F3(3.1, 2.3, 3.1)), r3 = noise3(F3(ct * 19, v * 90, st * 19))
  let steps = noise3(F3(ct * 1.3, v * 24, st * 1.3))
  let r = R * rr * (1 + damp * (0.46 * (r1 - 0.45) + 0.14 * (r2 - 0.5) + 0.12 * (steps - 0.5)) + 0.05 * (r3 - 0.5) + 0.07 * (noise3(F3(ct * 0.5, v * 40, st * 0.5)) - 0.5))
  let y = v * SW_H + (noise3(F3(ct * 5, v * 20, st * 5)) - 0.5) * 0.5 * damp * (1 - v)
  return (F3(cos(tw) * r, y, sin(tw) * r), pow(abs(ct), 10), r1)
}
func buildSword() -> ([MV], Int, Int) {
  let cols = 421, rows = 701; var v = [MV](repeating: MV(), count: cols * rows)
  for j in 0..<rows { let h = Float(j) / Float(rows - 1)
    for i in 0..<cols { let u = Float(i) / Float(cols - 1)
      let (p, e, c) = swordPoint(u * 2 * PI, h)
      v[j * cols + i] = MV(pos: f4(p, 1), nrm: F4(), uv: F4(u, h, e, clampf(c)))
    } }
  gridNormals(&v, cols, rows, flip: true)
  return (v, cols, rows)
}
// ---------------- 巨澜: 剖面朝向观者的木刻浪 (局部坐标 x 右 y 上, 高约 1.6) ----------------
func cr2(_ k: [Float], _ P: [F2], _ s: Float) -> F2 {
  var i = 0; while i < k.count - 2 && s > k[i + 1] { i += 1 }
  let p1 = P[i], p2 = P[i + 1]; let p0 = i > 0 ? P[i - 1] : p1 * 2 - p2; let p3 = i + 2 < P.count ? P[i + 2] : p2 * 2 - p1
  let u = (s - k[i]) / (k[i + 1] - k[i]); let u2 = u * u, u3 = u2 * u
  let m1 = (p2 - p0) * 0.5, m2 = (p3 - p1) * 0.5
  let a = p1 * (2 * u3 - 3 * u2 + 1), b = m1 * (u3 - 2 * u2 + u), c = p2 * (-2 * u3 + 3 * u2), d = m2 * (u3 - u2)
  return a + b + c + d
}
/// rise: 浪高 0..1, curl: 卷曲 0..1.15
func waveShape(rise: Float, curl: Float, t: Float, seed: Float, place: (F2) -> F3, dim: Float) -> [MV] {
  let knots: [Float] = [0, 0.18, 0.32, 0.43, 0.54, 0.65, 0.75, 0.84, 0.92, 1.0]
  let cA: [F2] = [F2(-2.6, 0.0), F2(-1.7, 0.22), F2(-1.05, 0.46), F2(-0.55, 0.64), F2(-0.05, 0.74), F2(0.42, 0.70), F2(0.80, 0.54), F2(1.12, 0.33), F2(1.45, 0.14), F2(1.9, -0.02)]
  let bA: [F2] = [F2(-2.6, -0.6), F2(-1.7, -0.6), F2(-0.95, -0.6), F2(-0.3, -0.6), F2(0.2, -0.58), F2(0.65, -0.52), F2(1.0, -0.44), F2(1.3, -0.34), F2(1.58, -0.22), F2(1.9, -0.02)]
  let cB: [F2] = [F2(-2.6, 0.05), F2(-1.65, 0.40), F2(-1.05, 0.96), F2(-0.45, 1.38), F2(0.22, 1.52), F2(0.86, 1.38), F2(1.28, 1.04), F2(1.34, 0.64), F2(1.13, 0.42), F2(0.88, 0.50)]
  let bB: [F2] = [F2(-2.6, -0.6), F2(-1.55, -0.6), F2(-0.6, -0.5), F2(0.04, -0.18), F2(-0.12, 0.38), F2(0.04, 0.84), F2(0.45, 1.02), F2(0.82, 0.88), F2(0.94, 0.66), F2(0.88, 0.50)]
  let c1 = clampf(curl)
  func C(_ s: Float) -> F2 {
    var p = cr2(knots, cA, s) * (1 - c1) + cr2(knots, cB, s) * c1
    if curl > 1 { let k = sstep(0.55, 1.0, s) * (curl - 1) * 3.2; let o = F2(0.62, 0.9); let d = p - o; p = o + F2(d.x * cos(k) + d.y * sin(k), -d.x * sin(k) + d.y * cos(k)) * (1 - k * 0.2) }
    p.x += (noise3(F3(s * 6 - t * 0.9, seed, 0)) - 0.5) * 0.1; p.y += (noise3(F3(s * 7 - t * 1.1, seed + 4, 1)) - 0.5) * 0.12 + 0.05 * sin(s * 11 - t * 4 + seed)
    p.y = p.y > 0 ? p.y * rise : p.y; return p
  }
  func B(_ s: Float) -> F2 { var p = cr2(knots, bA, s) * (1 - c1) + cr2(knots, bB, s) * c1; if curl > 1 { let k = sstep(0.55, 1.0, s) * (curl - 1) * 3.2; let o = F2(0.62, 0.9); let d = p - o; p = o + F2(d.x * cos(k) + d.y * sin(k), -d.x * sin(k) + d.y * cos(k)) * (1 - k * 0.2) }; p.y = p.y > 0 ? p.y * rise : p.y; return p }
  var out: [MV] = []
  func V(_ p: F2, _ uv: F4, _ n: F2 = F2()) -> MV { MV(pos: f4(place(p), 1), nrm: F4(n.x, n.y, 0, 0), uv: uv) }
  func quad(_ a: MV, _ b: MV, _ c: MV, _ d: MV) { out += [a, b, c, a, c, d] }
  let ns = 220, nv = 14
  for i in 0..<ns {
    let s0 = Float(i) / Float(ns), s1 = Float(i + 1) / Float(ns)
    let c0 = C(s0), c1_ = C(s1), b0 = B(s0), b1 = B(s1)
    for j in 0..<nv {
      let v0 = Float(j) / Float(nv), v1 = Float(j + 1) / Float(nv)
      quad(V(b0 + (c0 - b0) * v0, F4(s0, v0, 0, dim)), V(b1 + (c1_ - b1) * v0, F4(s1, v0, 0, dim)), V(b1 + (c1_ - b1) * v1, F4(s1, v1, 0, dim)), V(b0 + (c0 - b0) * v1, F4(s0, v1, 0, dim)))
    }
  }
  // 爪状浪沫: 沿浪唇向外伸出再内勾
  func claw(_ base: F2, _ dir: Float, _ len: Float, _ wid: Float, _ hook: Float, _ layer: Float) {
    let m = 14; var p = base; var a = dir; var prevL = F2(), prevR = F2()
    for k in 0...m {
      let u = Float(k) / Float(m)
      let w = wid * pow(1 - u, 0.85) * (1 + 0.25 * sin(u * PI)) + (layer > 1.5 ? 0.011 : 0)
      let n = F2(-sin(a), cos(a)); let L = p + n * w, R = p - n * w
      if k > 0 { quad(V(prevL, F4(0, 0, layer, dim), F2(u - 1 / Float(m), 1)), V(L, F4(0, 0, layer, dim), F2(u, 1)), V(R, F4(0, 0, layer, dim), F2(u, 0)), V(prevR, F4(0, 0, layer, dim), F2(u - 1 / Float(m), 0))) }
      prevL = L; prevR = R
      p += F2(cos(a), sin(a)) * (len / Float(m)); a -= hook * (0.35 + 1.5 * u * u) / Float(m)
    }
  }
  let n = 54
  for i in 0..<n {
    let s = 0.30 + 0.69 * Float(i) / Float(n) + (hashf(Float(i) + seed) - 0.5) * 0.008
    let p = C(s); let tg = normalize(C(min(1, s + 0.01)) - C(s - 0.01)); let nm = F2(-tg.y, tg.x)
    let big = sstep(0.34, 0.62, s) * (1 - sstep(0.93, 1.0, s) * 0.5)
    let len = (0.07 + 0.30 * hashf(Float(i) * 1.7 + seed)) * big * (0.35 + 0.65 * c1) * rise
    if len < 0.02 { continue }
    let dir = atan2(nm.y * 0.55 + tg.y * 0.85, nm.x * 0.55 + tg.x * 0.85) + 0.25 * sin(t * 5 + Float(i))
    let hook = 1.7 + 1.3 * hashf(Float(i) * 3.1 + seed)
    let base = p - nm * 0.025
    for layer: Float in [2, 1] { claw(base, dir, len, len * 0.2, hook, layer)
      claw(base + F2(cos(dir), sin(dir)) * len * 0.35, dir + 0.75, len * 0.5, len * 0.085, hook * 1.1, layer)
      claw(base + F2(cos(dir), sin(dir)) * len * 0.2, dir - 0.5, len * 0.42, len * 0.08, hook * 0.9, layer) }
    // 飞沫
    for j in 0..<3 {
      let r = hashf(Float(i * 5 + j) + seed); let fly = fmod(t * (0.8 + r) + r * 7, 1.0)
      let q = p + F2(cos(dir), sin(dir)) * (len * 1.1 + fly * 0.32) + nm * (r - 0.4) * 0.15 - F2(0, fly * fly * 0.16)
      let rad = 0.014 * (1 - fly) * big * (0.4 + r)
      for k in 0..<16 { let a0 = Float(k) / 16 * 2 * PI, a1 = Float(k + 1) / 16 * 2 * PI
        out += [V(q, F4(0, 0, 1, dim)), V(q + F2(cos(a0), sin(a0)) * rad, F4(0, 0, 1, dim)), V(q + F2(cos(a1), sin(a1)) * rad, F4(0, 0, 1, dim))] }
    }
  }
  return out
}
// ---------------- 天穹碎片 (球冠上的 Voronoi) ----------------
struct Firmament {
  var verts: [ShV] = []; var centers: [F3] = []; var arc: [Float] = []; var rnd: [Float] = []; var axis: [F3] = []
  static let R: Float = 90, CY: Float = -63
  static func map(_ p: F2) -> F3 { let r = length(p); let th = r / R; let ph = atan2(p.y, p.x); return F3(R * sin(th) * cos(ph), CY + R * cos(th), R * sin(th) * sin(ph)) }
  init() {
    var rng: Float = 1; func rand() -> Float { rng += 1; return hashf(rng * 1.37 + 0.11) }
    let Rm: Float = 80
    var seeds: [F2] = [F2(0.7, 0.4)]
    var tries = 0
    while tries < 30000 {
      tries += 1
      let r = sqrt(rand()) * (Rm + 4); let a = rand() * 2 * PI; let p = F2(cos(a), sin(a)) * r
      let d = (2.8 + r * 0.17) * (0.55 + 1.05 * rand())
      if seeds.allSatisfy({ length($0 - p) > d }) { seeds.append(p) }
    }
    for (ci, s) in seeds.enumerated() {
      var poly: [F2] = (0..<48).map { k in let a = Float(k) / 48 * 2 * PI; return F2(cos(a), sin(a)) * Rm }
      for o in seeds where o != s && length(o - s) < 45 {
        let n = o - s; let mid = (o + s) * 0.5; var out: [F2] = []
        for i in 0..<poly.count {
          let a = poly[i], b = poly[(i + 1) % poly.count]; let da = dot(a - mid, n), db = dot(b - mid, n)
          if da <= 0 { out.append(a) }
          if (da <= 0) != (db <= 0) { out.append(a + (b - a) * (da / (da - db))) }
        }
        poly = out; if poly.isEmpty { break }
      }
      if poly.count < 3 { centers.append(F3()); arc.append(0); rnd.append(0); axis.append(F3(1, 0, 0)); continue }
      var c = F2(); for p in poly { c += p }; c /= Float(poly.count)
      centers.append(Firmament.map(c)); arc.append(length(c)); rnd.append(hashf(Float(ci) * 3.7)); axis.append(normalize(F3(hashf(Float(ci) + 0.3) - 0.5, (hashf(Float(ci) + 0.7) - 0.5) * 0.4, hashf(Float(ci) + 0.9) - 0.5)))
      for i in 0..<poly.count {
        var a = poly[i], b = poly[(i + 1) % poly.count]
        let len = length(b - a); if len < 0.02 { continue }
        let e = (b - a) / len; let toC = c - a; let hd = abs(toC.x * e.y - toC.y * e.x)
        let swapped = (a.x > b.x) || (a.x == b.x && a.y > b.y); if swapped { swap(&a, &b) }
        let segs = max(1, Int(len / 1.1)); var pts: [F2] = []
        let nrm = normalize(F2(-(b - a).y, (b - a).x))
        let key = floor((a.x + b.x) * 7) * 13.1 + floor((a.y + b.y) * 7) * 7.7
        for k in 0...segs { let u = Float(k) / Float(segs)
          let big = (vnoise1(key + u * len * 0.38) - 0.5) * 0.30 * min(len, 7)
          let off = ((hashf(key + Float(k) * 1.91) - 0.5) * 0.85 * min(1, len / 3) + big) * min(1, sin(PI * u) * 2.2) * (k == 0 || k == segs ? 0 : 1); pts.append(a + (b - a) * u + nrm * off) }
        if swapped { pts.reverse() }
        for k in 0..<segs {
          let M = 5
          for m in 0..<M {
            let s0 = Float(m) / Float(M), s1 = Float(m + 1) / Float(M)
            func vert(_ q: F2, _ s: Float) -> ShV { let p2 = c + (q - c) * s; return ShV(rest: f4(Firmament.map(p2), (1 - s) * hd), info: F4(Float(ci), length(p2), hashf(Float(ci) * 3.7), 0)) }
            let A = vert(pts[k], s0), B = vert(pts[k], s1), C = vert(pts[k + 1], s1), D = vert(pts[k + 1], s0)
            if m == 0 { verts += [A, B, C] } else { verts += [A, B, C, A, C, D] }
          }
        }
      }
    }
  }
}
func rotAxis(_ a: F3, _ ang: Float) -> simd_float4x4 { simd_float4x4(simd_quatf(angle: ang, axis: a)) }
func translate(_ t: F3) -> simd_float4x4 { var m = matrix_identity_float4x4; m.columns.3 = F4(t.x, t.y, t.z, 1); return m }
