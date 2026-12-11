import Foundation
import simd

enum Sec { case prologue, shanA, ride, lookback, heaven, shanB, waves, rush, horses, shanC, pierce, collapse, pillar, finale }
let CUTS: [(Float, Sec)] = [(-10, .prologue), (0.05, .shanA), (1.17, .ride), (3.93, .lookback), (5.02, .heaven), (9.15, .shanB),
  (10.27, .waves), (13.80, .rush), (14.98, .horses), (18.97, .shanC), (20.12, .pierce), (23.60, .collapse), (25.55, .pillar), (28.42, .finale)]
func section(_ t: Float) -> Sec { var s = Sec.prologue; for (c, k) in CUTS where t >= c { s = k }; return s }

// ---------------- 调色板 ----------------
struct Palette { var ink: F4, accent: F4, paper: F4, horizon: F4, zenith: F4, mist: F4 }
let palNight = Palette(ink: rgb(0x0b0a10), accent: rgb(0x68718a), paper: rgb(0xeee5cf), horizon: rgb(0x1c2338), zenith: rgb(0x06060b), mist: rgb(0x8d93a6))
let palDawn = Palette(ink: rgb(0x170b08), accent: rgb(0xc2381b), paper: rgb(0xf6e4bd), horizon: rgb(0xee9650), zenith: rgb(0x61100c), mist: rgb(0xf5dcb2))
let palBlue = Palette(ink: rgb(0x081020), accent: rgb(0x2e739d), paper: rgb(0xeddfba), horizon: rgb(0x2c6d9b), zenith: rgb(0x0b2447), mist: rgb(0xa5bcc6))
let palGold = Palette(ink: rgb(0x1a0d08), accent: rgb(0xb85a1f), paper: rgb(0xf9dfa0), horizon: rgb(0xeaa558), zenith: rgb(0x5a2410), mist: rgb(0xf6dfac))

final class Director {
  let A: Assets
  let firm = Firmament()
  let sword: ([MV], Int, Int)
  let summit: F3
  init(_ a: Assets) {
    A = a; sword = buildSword()
    let q = a.terr["night"]!.summit
    summit = F3(q.x, a.height("night", q.x, q.z), q.z)
  }
  var ft: Float = 0
  func shutter(_ t: Float) -> Float { switch section(t) { case .rush: return 0.28; case .lookback: return 0.3; default: return 0.42 } }
  func subframes(_ t: Float) -> Int {
    switch section(t) {
    case .lookback: return t < 4.3 ? 16 : 1
    case .rush: return 7
    case .shanA: return t > 0.95 ? 6 : 1
    case .shanB: return t > 10.05 ? 6 : 1
    case .shanC: return t > 19.9 ? 6 : 1
    case .waves: return (t < 11.6) ? 8 : 3
    case .collapse: return 3
    default: return 1
    }
  }
  func apply(_ s: inout Shot, _ p: Palette) {
    s.F.ink = p.ink; s.F.accent = p.accent; s.F.paper = p.paper; s.F.horizon = p.horizon; s.F.zenith = p.zenith
    s.F.fog = F4(p.mist.x, p.mist.y, p.mist.z, 0); s.F.outlineColor = p.paper
  }
  func setSun(_ s: inout Shot, _ d: F3, _ I: Float) { let n = normalize(d); s.F.sun = f4(n, I) }

  func shot(_ t: Float, frameTime: Float) -> Shot {
    let sec = section(frameTime); ft = frameTime
    var s = Shot(); s.F.eye.w = t; s.F.look = F4(1.0, 0.14, 0.4, 13); s.F.post = F4(0, 0, 0.3, 0.12)
    s.T = TerrU(a: F4(0, 0, 1, 0), b: F4(0, 0, 0, 0), inkBg: F4(), inkFg: F4())
    switch sec {
    case .prologue: prologue(&s, t)
    case .shanA: shan(&s, t, "g1", t0: 0.07, ws: 0.52, h: 0.57, end: 1.17, pal: palNight, bg: rgb(0x0b0a0e), fg: rgb(0xf0e8d2), sky: 0)
    case .ride: ride(&s, t)
    case .lookback: lookback(&s, t)
    case .heaven: heaven(&s, t)
    case .shanB: shan(&s, t, "g17", t0: 9.17, ws: 9.62, h: 9.69, end: 10.27, pal: palDawn, bg: rgb(0xb9301a), fg: rgb(0x140806), sky: 2)
    case .waves: waves(&s, t)
    case .rush: rush(&s, t)
    case .horses: horses(&s, t)
    case .shanC: shan(&s, t, "g33", t0: 18.99, ws: 19.52, h: 19.59, end: 20.12, pal: palBlue, bg: rgb(0x17436b), fg: rgb(0xf1cd7c), sky: 0)
    case .pierce, .collapse, .pillar: pillarScene(&s, t, sec)
    case .finale: finale(&s, t)
    }
    switch sec {
    case .ride, .lookback, .heaven: s.F.impact = f4(F3(0.025, 0.022, 0.035), 0.80 * sstep(1.17, 1.6, t))
    case .waves, .rush, .horses: s.F.impact = f4(F3(0.965, 0.80, 0.55), 0.62 * sstep(10.27, 10.7, t) * (1 - sstep(18.7, 18.95, t)))
    case .pierce, .collapse, .pillar: s.F.impact = f4(F3(0.02, 0.05, 0.11), 0.74 * sstep(20.12, 20.6, t) * (1 - sstep(28.0, 28.4, t)))
    default: s.F.impact = F4()
    }
    calligraphy(&s, t, sec)
    return s
  }

  // ============ 序: 民谣 ============
  func prologue(_ s: inout Shot, _ t: Float) {
    apply(&s, palNight); s.F.horizon = rgb(0x0c0a09); s.F.ink = rgb(0x0c0a09); s.F.sky = F4(0, 0, 0, 0)
    s.F.post = F4(0, 0, 0.45, 0.16); s.F.outline = F4(0, 0, 0, 0)
    let asp: Float = Float(OW) / Float(OH)
    let ivory = rgb(0xe9dfc6), red = rgb(0xdd3a1e)
    let fadeAll = 1 - sstep(-0.12, 0.04, t)
    let dim = 1 - 0.78 * sstep(-0.75, -0.25, t)
    let cx = asp * 0.5
    let drift = (t + 4) * 0.0022
    let K: Float = 1.5
    func item(_ k: String, _ x: Float, _ y: Float, _ a: Float, _ b: Float, _ col: F4, _ op: Float) {
      s.overlays.append(textOv(k, x + drift, y, K, prog(t, a, b), col, op, mode: 1))
    }
    let top: Float = 0.29, gap: Float = 0.098
    item("q1", cx + gap * 2, top, -3.75, -3.05, ivory, dim * fadeAll)
    item("q2", cx + gap, top, -3.12, -2.45, ivory, dim * fadeAll)
    item("q3", cx, top, -2.52, -1.85, ivory, dim * fadeAll)
    item("q4", cx - gap, top, -1.95, -1.42, ivory, dim * fadeAll)
    item("q5a", cx - gap * 2, top, -1.48, -1.16, ivory, dim * fadeAll)
    let h2 = (A.text["q5a"]!.rect[3] / 2160 - 56.0 / 2160) * K
    let rk = sstep(-0.85, -0.5, t)
    item("q5b", cx - gap * 2, top + h2, -1.18, -0.86, mix4(ivory, red, rk), 1 - sstep(-0.02, 0.05, t))
    item("src", cx - gap * 3.35, 0.46, -1.4, -0.95, ivory, 0.8 * dim * fadeAll)
  }
  func textOv(_ k: String, _ x: Float, _ y: Float, _ scale: Float, _ p: Float, _ col: F4, _ op: Float, mode: Int, line: F4 = rgb(0x000000, 0.8)) -> OvI {
    let r = A.text[k]!.rect; let w = r[2] / 2160 * scale, h = r[3] / 2160 * scale
    return OvI(rect: F4(x - w / 2, y, w, h), uvr: F4(r[0] / Float(A.textW), r[1] / Float(A.textH), (r[0] + r[2]) / Float(A.textW), (r[1] + r[3]) / Float(A.textH)),
      fill: col, line: line, prm: F4(p, op, 0, Float(mode)), prm2: F4())
  }

  // ============ 山: 手迹隆起成山 ============
  func shan(_ s: inout Shot, _ t: Float, _ name: String, t0: Float, ws: Float, h: Float, end: Float, pal: Palette, bg: F4, fg: F4, sky: Float) {
    apply(&s, pal); s.terrain = name
    let m = A.terr[name]!
    let wr = easeIO(prog(t, t0, ws)) * 0.2 + prog(t, t0, ws) * 0.8
    let rise = prog(t, h - 0.02, h + 0.38)
    let morph = easeOut(rise, 3)
    let over = 1 + 0.22 * sin(clampf(prog(t, h + 0.1, h + 0.5)) * PI) * (1 - prog(t, h + 0.1, h + 0.5))
    s.T.a.z = max(0.0001, morph * 1.05 * over)
    s.T.b.y = 1; s.T.inkBg = bg; s.T.inkFg = fg
    s.F.fx = F4(morph, wr, 0, 0)
    setSun(&s, m.sun, 1.18)
    s.F.look = F4(1.05, 0.12, 0.45, 15)
    let tilt = easeIO(prog(t, h - 0.04, h + 0.5))
    let push = easeIn(prog(t, h + 0.3, end), 2.2)
    let e = lerpf(PI / 2, 0.70, tilt) - push * 0.42
    let a: Float = lerpf(0, -0.22, tilt) - push * 0.2
    let dist = lerpf(43.0 - 2.0 * prog(t, t0, h), 28.0, tilt) - push * 16.5
    let tg = F3(-0.2 * tilt, 1.2 * tilt + push * 0.3, -0.2 * tilt - push * 1.6)
    var eye = tg + F3(sin(a) * cos(e), sin(e), cos(a) * cos(e)) * dist
    eye += shake(t, 0.32 * hit(t, h, 7))
    s.cam = Camera(eye: eye, target: tg, fov: 30, roll: 0, up: F3(-sin(a) * sin(e), cos(e), -cos(a) * sin(e)))
    s.F.sky = F4(sky * (tilt > 0.3 ? 1 : 0), 0.9, 0.8, 0)
    if tilt <= 0.3 { s.F.horizon = bg }
    else { s.F.horizon = mix4(bg, pal.horizon, sstep(0.3, 0.8, tilt)) }
    s.F.sunDisk = f4(normalize(F3(0.35, 0.12, -1)), 0.06)
    s.F.fog.w = 0.75 * tilt; s.F.fogP = F4(0.85, 1.3, 26 + (1 - tilt) * 60, 40)
    s.F.outline = F4(0.85 * tilt, 1, 2.4, 0.75 * tilt)
    s.F.post = F4(0.32 * hit(t, h, 14), 0, 0.3, 0.13)
    s.F.flashColor = pal.paper
  }

  // ============ 一 · 夜 ============
  func nightBase(_ s: inout Shot) {
    apply(&s, palNight); s.terrain = "night"; setSun(&s, A.terr["night"]!.sun, 1.02)
    s.F.sky = F4(1, 1, 0, 0); s.F.sunDisk = F4(0, 0, -1, 0); s.F.fog.w = 0.88; s.F.fog = F4(0.42, 0.45, 0.55, 0.9); s.F.fogP = F4(2.6, 3.6, 24, 62)
    s.F.look = F4(1.0, 0.115, 0.5, 13.5); s.F.misc = F4(1.0, 0, 0, 0)
    s.F.outline = F4(0.75, 1, 2.2, 0.85); s.F.post = F4(0, 0, 0.36, 0.12)
  }
  /// 之字形火把长龙; head: 队伍最高到达的进度
  func torchColumn(_ s: inout Shot, _ t: Float, count: Int, size: Float, head: Float, camEye: F3) {
    let path = A.terr["night"]!.torch
    for i in 0..<count {
      let base = (Float(i) + 0.5) / Float(count)
      let u = base + 0.0032 * (t - 1) + (hashf(Float(i) * 3.1) - 0.5) * 0.35 / Float(count)
      if u > head || u > 1.0 { continue }
      var p = along(path, u)
      p.x += (hashf(Float(i) * 7.7) - 0.5) * 0.22; p.z += (hashf(Float(i) * 5.3) - 0.5) * 0.22
      p.y = A.height("night", p.x, p.z) + 0.02 + abs(sin(t * 5.5 + Float(i) * 1.7)) * 0.035
      let star = sstep(0.82, 1.0, u)
      let sz = size * (1 - 0.35 * u) * (0.85 + 0.3 * hashf(Float(i) * 1.9))
      let ph = Float(i) * 2.39
      let near = distance(p, camEye) < 26
      let q = p + normalize(camEye - p) * 0.42 + F3(0, 0.04, 0)
      s.torches.append(TorchI(pos: f4(q, sz), prm: F4(ph, 1, near ? 1 : 0, star * 0.75)))
      s.glows.append(TorchI(pos: f4(q, sz * (1 - 0.4 * star)), prm: F4(ph, 0.62 - 0.3 * star, 0, star)))
      s.torchLight.append((p, (0.34 - 0.2 * star) * (0.9 + 0.1 * sin(t * 12 + ph))))
    }
  }
  func rider(_ s: inout Shot, _ t: Float, pos: F3, cell: Float, frame: Int, tilt: Float, flip: Float, camR: F3, scarf: Bool = true) {
    let f = A.horse[frame]
    var h = HorseI(); h.pos = f4(pos, cell); h.anim = F4(Float(frame), flip, tilt, 1.0); h.rider = F4(0, 0, 0, 0); h.body = f4(F3(0.035, 0.03, 0.045), 0.4)
    h.head = F4(f.head.x, f.head.y, 1, 0); s.horses.append(h)
    if scarf {
      let W = cell * 768 / 576
      var off = F2((f.head.x - 0.5) * W * flip - 0.02 * flip * cell, (520.0 / 576.0 - f.head.y - 0.075) * cell)
      let c = cos(tilt), sn = sin(tilt); off = F2(c * off.x - sn * off.y, sn * off.x + c * off.y)
      let R = normalize(F3(camR.x, 0, camR.z)); let neck = pos + R * off.x + F3(0, off.y, 0)
      let back = -R * flip * 1.0 + F3(0, 0.16, 0)
      var g = FlagI(); g.pos = f4(neck + F3(0, 0.03 * cell, 0), 0); g.info = F4(0, cell * 0.36, cell * 0.062, 1.3); g.wind = f4(normalize(back), 0)
      s.flags.append(g)
    }
  }
  func handPos(_ pos: F3, _ cell: Float, _ frame: Int, _ tilt: Float, _ flip: Float, _ camR: F3) -> F3 {
    let f = A.horse[frame]; let W = cell * 768 / 576
    var off = F2((f.head.x - 0.5 - 0.035) * W * flip, (520.0 / 576.0 - f.head.y - 0.12) * cell)
    let c = cos(tilt), sn = sin(tilt); off = F2(c * off.x - sn * off.y, sn * off.x + c * off.y)
    return pos + normalize(F3(camR.x, 0, camR.z)) * off.x + F3(0, off.y, 0)
  }
  func ridePose(_ t: Float) -> (F3, F3, F3) {   // 位置, 相机, 目标
    let path = A.terr["night"]!.rider
    let k = prog(t, 1.17, 3.93)
    let u = 0.285 + 0.215 * (k * 0.8 + 0.2 * k * k) + 0.012 * sstep(1.95, 2.4, t)
    var p = along(path, u)
    p.y = A.height("night", p.x, p.z) + 0.03
    let leap = sin(PI * prog(t, 2.62, 3.5))
    p.y += 0.42 * max(0, leap)
    var base = along(path, u); base.y = ndiSmooth(path, u)
    let d = lerpf(10.2, 7.6, easeIO(k))
    let dir = normalize(F3(lerpf(-0.12, 0.2, easeIO(k)), 0, 1))
    var eye = base + dir * d + F3(0, lerpf(0.15, -0.35, k), 0)
    eye.y = max(eye.y, A.height("night", eye.x, eye.z) + 0.8)
    let target = base + F3(1.25, lerpf(1.55, 1.75, k), -0.5)
    return (p, eye, target)
  }
  func ndiSmooth(_ path: [F3], _ u: Float) -> Float { var s: Float = 0; for k in -4...4 { s += along(path, u + Float(k) * 0.006).y }; return s / 9 }
  func ride(_ s: inout Shot, _ t: Float) {
    nightBase(&s)
    let path = A.terr["night"]!.rider
    var (p, eye, target) = ridePose(t)
    eye += shake(t, 0.035 + 0.1 * hit(t, 3.43, 9))
    s.cam = Camera(eye: eye, target: target, fov: 36, roll: -0.025)
    let (cr, _, _) = s.cam.basis()
    do {   // 念到「鞭」时, 人马正掠过月轮
      let (p0, e0, _) = ridePose(1.99); let d = normalize(p0 + F3(0.25, 3.35 * 0.50, 0) - e0)
      s.F.sunDisk = f4(d, 0.118)
    }
    let u = 0.285 + 0.215 * prog(t, 1.17, 3.93)
    let a = along(path, u - 0.015), b = along(path, u + 0.025)
    let slope = atan2(b.y - a.y, abs(dot(b - a, cr)) + 0.3 * length(F2(b.x - a.x, b.z - a.z)))
    let leapK = prog(t, 2.62, 3.5)
    let tilt = slope * 0.62 + 0.22 * sin(2 * PI * leapK) * (leapK > 0 && leapK < 1 ? 1 : 0)
    let frame = Int((ft * 29).rounded(.down)) % 16
    torchColumn(&s, t, count: 210, size: 0.2, head: 0.62 + 0.1 * prog(t, 1.2, 3.9), camEye: eye)
    let cell: Float = 3.35
    rider(&s, t, pos: p, cell: cell, frame: frame, tilt: tilt, flip: 1, camR: cr)
    // 蹄下火星与碎石
    for i in 0..<70 {
      let born = Float(i) * 0.055 + 0.4; let age = t - born
      if age < 0 || age > 0.5 { continue }
      let k = prog(born, 1.17, 3.93)
      let uu = 0.285 + 0.215 * (k * 0.8 + 0.2 * k * k) + 0.012 * sstep(1.95, 2.4, born) - 0.012
      var q = along(path, uu)
      q += F3(-(hashf(Float(i)) * 1.6 + 0.3) * age, (1.9 * age - 4.2 * age * age) * (0.4 + hashf(Float(i) + 0.5)) + 0.08, (hashf(Float(i) + 0.9) - 0.3) * 0.7)
      let sz = 0.028 + 0.03 * hashf(Float(i) + 0.2)
      s.glows.append(TorchI(pos: f4(q - F3(0, sz * 1.3, 0), sz), prm: F4(Float(i), 1.6 * (1 - age * 2), 0, 0.55)))
    }
  }
  func lookPose(_ t: Float) -> (F3, F3, F3) {
    let path = A.terr["night"]!.rider
    var R = along(path, 0.80); R.y = A.height("night", R.x, R.z) + 0.02
    let k = easeOut(prog(t, 4.2, 5.02), 2)
    let eye = R + lerp3(F3(-6.6, 3.1, -4.4), F3(-5.4, 3.5, -3.8), k)
    let target = R + lerp3(F3(3.9, -1.35, 3.1), F3(4.6, -2.35, 3.9), k)
    return (R, eye, target)
  }
  func lookback(_ s: inout Shot, _ t: Float) {
    nightBase(&s)
    let (_, eA, tA) = ridePose(3.93)
    let (R, eB, tB) = lookPose(t)
    let k = easeIO(prog(t, 3.93, 4.22))
    let eye0 = lerp3(eA, eB, k) + F3(0, 1.8 * sin(PI * k), 0)
    let fa = normalize(tA - eA), fb = normalize(tB - eB)
    let ya = atan2(fa.x, fa.z), yb0 = atan2(fb.x, fb.z); var dy = yb0 - ya; if dy < -0.3 { dy += 2 * PI }
    let pa = asin(fa.y), pb = asin(fb.y)
    let yaw = ya + dy * k, pitch = lerpf(pa, pb, k)
    let fwd = F3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    let eye = eye0 + shake(t, 0.06 + 0.2 * hit(t, 3.95, 5))
    s.cam = Camera(eye: eye, target: eye + fwd * 10, fov: lerpf(36, 44, k), roll: -0.025 + 0.12 * sin(PI * k))
    let (cr, _, _) = s.cam.basis()
    torchColumn(&s, t, count: 230, size: 0.24, head: 0.86, camEye: eye)
    if k > 0.4 { rider(&s, t, pos: R, cell: 2.9, frame: 16, tilt: -0.05, flip: 1, camR: cr, scarf: true) }
    s.F.fogP = F4(3.4, 4.2, 26, 60); s.F.fog.w = 0.92
    s.F.post.x = 0.12 * hit(t, 3.95, 14)
    s.F.wave.z = sin(PI * prog(t, 3.93, 4.24))
  }
  func heaven(_ s: inout Shot, _ t: Float) {
    nightBase(&s)
    let S = summit
    let eye = track(t, [(5.02, F3(S.x + 17.5, 6.2, S.z + 27)), (6.05, F3(S.x + 13.5, 10.2, S.z + 20)), (7.05, F3(S.x + 4.2, S.y - 2.3, S.z + 12.2)), (8.2, F3(S.x + 3.0, S.y - 1.9, S.z + 10.4)), (9.2, F3(S.x + 2.4, S.y - 1.7, S.z + 9.4))])
    let tg = track(t, [(5.02, F3(S.x + 4.0, 7.4, S.z + 10)), (6.05, F3(S.x + 2.0, 12.4, S.z + 4)), (7.05, F3(S.x + 1.6, S.y + 2.1, S.z)), (8.2, F3(S.x + 1.35, S.y + 2.15, S.z)), (9.2, F3(S.x + 1.2, S.y + 2.25, S.z))])
    s.cam = Camera(eye: eye + shake(t, 0.02 + 0.07 * (hit(t, 6.07, 8) + hit(t, 7.03, 8))), target: tg, fov: 38)
    let (cr, _, _) = s.cam.basis()
    torchColumn(&s, t, count: 250, size: 0.29, head: 0.9 + 0.12 * prog(t, 5.0, 6.8), camEye: eye)
    // 火把越过山顶, 升入星河
    let rise = prog(t, 5.7, 7.7)
    for i in 0..<54 {
      let u = (Float(i) + 0.5) / 54
      if u > rise { continue }
      let zig = sin(u * 13.5 + 0.4) * (1.5 * (1 - u) + 0.4)
      var p = S + F3(-2.9 + zig * 0.9 - u * 2.6, -0.5 + u * 7.8, -1.5 - u * 3.5)
      p.x += (hashf(Float(i) * 3.3) - 0.5) * 0.35; p.y += (hashf(Float(i) * 9.1) - 0.5) * 0.25
      let tw = 0.75 + 0.25 * sin(t * (4 + hashf(Float(i)) * 5) + Float(i))
      let sz = 0.075 * (1 - 0.45 * u) * (0.8 + 0.5 * hashf(Float(i) * 2.2))
      let star = sstep(0.0, 0.55, u)
      s.torches.append(TorchI(pos: f4(p, sz), prm: F4(Float(i), 1, 0, star)))
      s.glows.append(TorchI(pos: f4(p, sz * 1.15), prm: F4(Float(i), 0.75 * tw, 0, star)))
    }
    // 山顶立马, 头顶一颗大星近在咫尺(离天三尺三)
    let top = F3(S.x + 0.05, A.height("night", S.x + 0.05, S.z + 0.05) - 0.04, S.z + 0.05)
    let cell: Float = 2.35
    rider(&s, t, pos: top, cell: cell, frame: 16, tilt: 0.0, flip: 1, camR: cr)
    let starAt = handPos(top, cell, 16, 0, 1, cr) + cr * (cell * 0.30) + F3(0, cell * 0.56, 0)
    let born = sstep(5.9, 6.8, t); let touch = sstep(6.8, 7.05, t); let fl = hit(t, 7.03, 3.2)
    let sz = (0.07 + 0.05 * touch + 0.2 * fl) * born
    if born > 0.01 {
      let r = sz * (1.65 + 1.25 * fl + 0.07 * sin(t * 6.3))                                   // 念到「三尺」时迸出长芒
      s.torches.append(TorchI(pos: f4(starAt - F3(0, r * 1.05, 0), r), prm: F4(3, 1, 2, 1)))     // prm.z=2: 四芒星
      let gs = sz * (1.5 + 1.5 * fl)
      s.glows.append(TorchI(pos: f4(starAt - F3(0, gs * 1.3, 0), gs), prm: F4(1, born * (0.6 + 0.25 * touch + 0.15 * fl), 0, 1)))    // 光晕与星心同心
    }
    s.F.fogP = F4(5.5 + 4 * prog(t, 6, 8), 6.0, 20, 52); s.F.fog.w = 0.9
    s.F.sky.y = 1.0 + 0.25 * sstep(6.0, 8.0, t)
    s.F.post.x = 0.07 * fl
  }

  // ============ 二 · 晓: 山即海 ============
  func seaBase(_ s: inout Shot, _ t: Float, amp: Float) {
    apply(&s, palDawn); s.terrain = "sea"; setSun(&s, A.terr["sea"]!.sun, 1.12)
    s.F.sky = F4(2, 0, 1, 0); s.F.sunDisk = f4(normalize(F3(-0.22, 0.095, -1)), 0.068)
    s.F.fog = F4(0.965, 0.855, 0.66, 0.96); s.F.fogP = F4(2.4, 2.4, 38, 80)
    s.F.wave = F4(amp, t, 0, 1); s.T.b.z = 1
    s.F.look = F4(1.08, 0.27, 0.45, 15); s.F.outline = F4(0.85, 1, 2.4, 0.8); s.F.post = F4(0, 0, 0.26, 0.12)
  }
  func waves(_ s: inout Shot, _ t: Float) {
    let amp = 0.25 + 1.75 * sstep(10.35, 11.5, t) - 0.35 * sstep(13.0, 13.8, t)
    seaBase(&s, t, amp: amp)
    var eye = track(t, [(10.27, F3(9, 21, 57)), (11.2, F3(3, 15.5, 45)), (12.15, F3(-3, 10.8, 34)), (13.0, F3(-1, 9.0, 27.5)), (13.8, F3(0, 6.6, 18.5))])
    let tg = track(t, [(10.27, F3(-4, 5, 20)), (11.2, F3(-1, 5.4, 12)), (12.15, F3(1, 7.2, 6)), (13.0, F3(0, 8.6, 6)), (13.8, F3(0, 8.2, 0))])
    let roll = track(t, [(10.27, F3(0.02, 0, 0)), (10.78, F3(-0.5, 0, 0)), (11.35, F3(0.17, 0, 0)), (11.9, F3(-0.06, 0, 0)), (12.5, F3(0.03, 0, 0)), (13.8, F3(-0.12, 0, 0))]).x
    eye += shake(t, 0.07 + 0.35 * hit(t, 10.29, 6) + 0.5 * hit(t, 12.3, 5))
    s.cam = Camera(eye: eye, target: tg, fov: 44, roll: roll)
    // 巨澜: 三层木刻浪相叠, 最大的一道在「卷巨澜」当头卷下
    if t > 11.35 {
      let (cr, cu, cz) = s.cam.basis(); let fwd = -cz
      let asp = Float(OW) / Float(OH); let th = tan(s.cam.fov * PI / 360)
      func layer(_ dist: Float, _ sx: Float, _ sy: Float, _ scale: Float, _ rise: Float, _ curl: Float, _ seed: Float, _ dim: Float, _ flip: Float) {
        let hh = th * dist
        let origin = eye + fwd * dist + cr * (sx * hh * asp) + cu * (sy * hh)
        s.waves.append(waveShape(rise: rise, curl: curl, t: t, seed: seed, place: { p in origin + (cr * (p.x * flip) + cu * p.y) * (scale * hh) }, dim: dim))
      }
      let k1 = easeOut(prog(t, 11.35, 12.4), 2.0), k2 = easeOut(prog(t, 11.75, 12.85), 2.4), k3 = easeOut(prog(t, 12.3, 13.25), 2.2)
      layer(11, 0.50 - 0.22 * prog(t, 11.35, 13.8), -1.35 + 0.78 * k1, 0.62, k1, 0.25 + 0.6 * easeIO(prog(t, 11.8, 13.6)), 9.0, 0.42, -1)
      layer(9, -0.78 + 0.42 * easeIO(prog(t, 11.8, 13.8)), -1.75 + 0.92 * k2 - 0.0, 0.98 + 0.28 * prog(t, 12.0, 13.8), k2, 0.15 + 1.0 * easeIO(prog(t, 12.05, 13.15)) + 0.13 * prog(t, 13.1, 13.8), 2.0, 0.0, 1)
      layer(7, 0.72 - 0.35 * prog(t, 12.3, 13.8), -1.85 + 0.7 * k3, 0.55, k3, 0.2 + 0.85 * easeIO(prog(t, 12.6, 13.7)), 5.0, 0.0, -1)
    }
    s.F.post.x = 0.28 * hit(t, 10.27, 12) + 0.12 * hit(t, 12.3, 12)
    s.F.flashColor = palDawn.paper
  }
  /// 奔腾急: 贴身跟拍一队奔马, 山河在身后飞退
  func rush(_ s: inout Shot, _ t: Float) {
    seaBase(&s, t, amp: 0.8)
    let path = A.terr["sea"]!.paths[10]
    let k = prog(t, 13.8, 14.98)
    let u = 0.30 + 0.17 * k
    var base = along(path, u); base.y = ndiSmooth(path, u)
    let eye = base + F3(2.6 - 3.4 * k, 1.25 + 0.5 * k, 6.4 - 1.0 * k) + shake(t, 0.09)
    s.cam = Camera(eye: eye, target: base + F3(0.7 - 0.5 * k, 1.35, -1.0), fov: 40, roll: -0.09 + 0.05 * k)
    let (cr, _, _) = s.cam.basis()
    // 领队的一队
    let squad: [(Float, Float, Float, Float)] = [(0.034, 0.3, 2.35, 1), (0.012, 1.5, 2.15, 0), (-0.012, -0.5, 2.5, 0), (-0.034, 0.9, 2.2, 0), (0.056, -0.9, 2.0, 0), (-0.05, -1.4, 2.1, 0), (0.004, -2.4, 2.0, 0), (0.07, 1.7, 1.9, 0), (-0.022, 2.2, 1.75, 0), (0.044, -2.8, 1.8, 0)]
    for (i, m) in squad.enumerated() {
      let uu = u + m.0 + 0.004 * sin(t * 3 + Float(i) * 2) + 0.012 * k * hashf(Float(i))
      var p = along(path, uu); p.z += m.1; p.y = ndiSmooth(path, uu) + 0.18 - 0.22 * max(0, abs(m.1) - 0.6)
      p.y += 0.05 * abs(sin(ft * 14 + Float(i)))
      let fr = Int(ft * 30 + Float(i) * 5.3) % 16
      var h = HorseI(); h.pos = f4(p, m.2); h.anim = F4(Float(fr), 1, 0.04 * sin(t * 2 + Float(i)), 1.0)
      h.body = F4(0.07, 0.028, 0.02, 0.5); h.head = F4(A.horse[fr].head.x, A.horse[fr].head.y, 1, 0); s.horses.append(h)
      if i % 2 == 0 {
        var f = FlagI(); f.pos = f4(p + F3(0.05, m.2 * 0.3, -0.02), 0); f.info = F4(m.2 * 0.95, m.2 * 0.95, m.2 * 0.5, Float(i) * 1.7)
        f.wind = f4(normalize(-cr + F3(0, 0.04, 0.05)), 0); s.flags.append(f)
      }
    }
    herd(&s, t, paths: [8, 9, 6, 7, 4, 5], spacing: 1.7, speed: 11, cell: 1.45, appear: 0.85, maxDist: 75)
    s.F.post.x = 0.3 * hit(t, 13.8, 14)
    s.F.flashColor = palDawn.paper
  }
  /// 万马
  func herd(_ s: inout Shot, _ t: Float, paths which: [Int], spacing: Float, speed: Float, cell: Float, appear: Float, maxDist: Float, flagsEvery: Int = 13, lanes: Int = 1) {
    let paths = A.terr["sea"]!.paths
    let (cr, _, cz) = s.cam.basis(); let eye = s.cam.eye
    for pi in which {
      let path = paths[pi % paths.count]
      var len: Float = 0; for i in 1..<path.count { len += distance(path[i], path[i - 1]) }
      let n = Int(len / spacing)
      let back = false
      for i in 0..<n { for lane in 0..<lanes {
        let id = Float(pi * 1000 + i * 7 + lane)
        if hashf(id * 0.713) > appear { continue }
        var u = (Float(i) + hashf(id) * 0.85 + Float(lane) * 0.4) / Float(n) + (back ? -1 : 1) * speed * (0.9 + 0.2 * hashf(id + 3)) * t / len
        u -= floor(u)
        var p = along(path, u)
        p.z += (hashf(id + 1) - 0.5) * 1.1 + Float(lane) * 0.75
        p.x += (hashf(id + 2) - 0.5) * 0.3
        p.y = A.height("sea", p.x, p.z)
        p = seaWave(p, s.F.wave.x, s.F.wave.y, s.F.wave.w); p.y += 0.02
        let rel = p - eye; let depth = -dot(rel, cz)
        if depth < 1.2 || length(rel) > maxDist || abs(dot(rel, cr)) > depth * 1.15 + 3 { continue }
        let q = along(path, min(1, u + 0.012)); let dx = dot(q - along(path, max(0, u - 0.012)), cr)
        let flip: Float = (dx >= 0) != back ? 1 : -1
        let a0 = seaWave(along(path, max(0, u - 0.008)), s.F.wave.x, s.F.wave.y, s.F.wave.w), a1 = seaWave(along(path, min(1, u + 0.008)), s.F.wave.x, s.F.wave.y, s.F.wave.w)
        let tilt = atan2(a1.y - a0.y, abs(dot(a1 - a0, cr)) + 0.6) * 0.6 * flip
        let c = cell * (0.82 + 0.34 * hashf(id + 5))
        let fr = Int(ft * 28 + hashf(id + 7) * 16) % 16
        var h = HorseI(); h.pos = f4(p, c); h.anim = F4(Float(fr), flip, tilt, 0.85)
        h.anim.w = 0.62
        h.body = F4(0.075, 0.030, 0.022, 1.0)
        if depth < 18 { h.head = F4(A.horse[fr].head.x, A.horse[fr].head.y, 1, 0) }
        s.horses.append(h)
        if (i * 3 + pi) % flagsEvery == 0 && lane == 0 {
          var f = FlagI(); f.pos = f4(p + F3(0, c * 0.34, 0), 0); f.info = F4(c * 0.95, c * 1.0, c * 0.56, hashf(id) * 6)
          f.wind = f4(normalize(-cr * flip + F3(0, 0.05, 0.1)), 0); s.flags.append(f)
        }
      } }
    }
  }
  func horses(_ s: inout Shot, _ t: Float) {
    let amp = 1.0 - 0.65 * sstep(15.0, 17.0, t)
    seaBase(&s, t, amp: amp)
    var eye = track(t, [(14.98, F3(-19, 9.4, 27)), (15.6, F3(-14, 12.5, 35)), (16.5, F3(-4, 17.5, 44)), (17.35, F3(5, 17, 42)), (18.3, F3(9, 13, 30)), (18.97, F3(10, 11, 23))])
    let tg = track(t, [(14.98, F3(-8, 5.0, 12)), (15.6, F3(-4, 5.0, 6)), (16.5, F3(0, 3.6, -4)), (17.35, F3(0, 4.6, -10)), (18.3, F3(1, 6.2, -16)), (18.97, F3(2, 7.0, -18))])
    eye += shake(t, 0.05 + 0.3 * (hit(t, 15.02, 6) + hit(t, 16.46, 5)))
    s.cam = Camera(eye: eye, target: tg, fov: 42, roll: lerpf(-0.04, 0.03, prog(t, 15, 19)))
    // 太阳偏在左上, 不居中: 随镜头右移从左侧转入, 与右边题字呼应
    s.F.sunDisk = f4(normalize(F3(-0.60, (0.055 + 0.02 * prog(t, 15, 19)) * 1.14, -1)), 0.075 + 0.025 * sstep(16.5, 18.5, t))
    herd(&s, t, paths: Array(0..<18), spacing: 1.22, speed: 6.4, cell: 1.5, appear: 0.62 + 0.38 * sstep(15.3, 16.6, t), maxDist: 130, flagsEvery: 11, lanes: 2)
    // 前景大旗
    let wk = prog(t, 17.1, 18.97)
    if wk > 0 {
      let (cr, cu, cz) = s.cam.basis()
      for k in 0..<3 {
        let kk = Float(k)
        let base = eye - cz * (7.5 + kk * 1.6) + cr * (-8.8 + kk * 2.5 + wk * (3.2 + kk)) + cu * (-5.8 + kk * 0.35 + 2.2 * easeOut(wk * 1.7 - kk * 0.18))
        var f = FlagI(); f.pos = f4(base, 0); f.info = F4(4.0 - kk * 0.4, 3.4 - kk * 0.3, 2.0 - kk * 0.2, kk * 2.1); f.wind = f4(normalize(cr + F3(0, 0.08, -0.2)), 0); s.flags.append(f)
      }
      let sw = easeIn(prog(t, 18.62, 18.99), 2)
      if sw > 0 {
        let base = eye - cz * 2.6 + cr * (-6.4 + sw * 4.4) + cu * (-2.6)
        var f = FlagI(); f.pos = f4(base, 0); f.info = F4(4.9, 6.2 * (0.4 + sw), 5.4, 1.0); f.wind = f4(normalize(cr), 0); s.flags.append(f)
      }
    }
    s.F.post.x = 0.2 * hit(t, 14.98, 12) + 0.1 * hit(t, 16.46, 12)
    s.F.flashColor = palDawn.paper
  }

  // ============ 三 · 青天 ============
  /// 破土冲天: 加速上刺, 「破」字上撞穿天穹, 余震
  func swordOffset(_ t: Float) -> Float {
    if t < 20.44 { return -24 + 22.6 * pow(prog(t, 20.12, 20.44), 1.5) }
    let d = t - 20.44; return -1.4 + 1.0 * sin(d * 24) * exp(-d * 6.5)
  }
  func fallAmount(_ t: Float) -> Float { t < 25.5 ? t : 25.5 + (1 - exp(-(t - 25.5) * 2.4)) / 2.4 }
  func pillarScene(_ s: inout Shot, _ t: Float, _ sec: Sec) {
    var pal = palBlue
    let gold = sstep(26.39, 27.0, t); let dawn = sstep(27.6, 28.35, t)
    pal.paper = mix4(pal.paper, palGold.paper, dawn * 0.8); pal.accent = mix4(pal.accent, palGold.accent, dawn * 0.75)
    pal.mist = mix4(pal.mist, palGold.mist, dawn); pal.horizon = mix4(pal.horizon, palGold.horizon, dawn * 0.55)
    apply(&s, pal); s.terrain = "pillar"; setSun(&s, F3(-0.74, 0.40, 0.42), 1.1)
    s.F.sky = F4(3, 1, 0, 0)
    s.F.fog = F4(pal.mist.x, pal.mist.y, pal.mist.z, 0.9); s.F.fogP = F4(2.3, 3.4, 40, 75)
    s.F.look = F4(1.06, 0.14, 0.45, 13); s.F.outline = F4(0.85, 1, 2.4, 0.8); s.F.post = F4(0, 0, 0.3, 0.12)
    let off = swordOffset(t)
    var eye: F3, tg: F3; var fov: Float = 48; var roll: Float = 0
    if sec == .pierce {
      eye = track(t, [(20.12, F3(2, 2.0, 38)), (20.44, F3(0, 2.4, 36.5)), (20.75, F3(-3, 3.4, 36)), (21.36, F3(-9.5, 13.5, 22)), (22.0, F3(-8.2, 17.5, 20)), (22.7, F3(-3.0, 8.0, 37)), (23.6, F3(3.0, 3.0, 36))])
      tg = track(t, [(20.12, F3(0, 5.5, 0)), (20.44, F3(0, 17.2, 0)), (20.75, F3(0, 18.2, 0)), (21.36, F3(-0.8, 17.5, 0)), (22.0, F3(-0.4, 21.0, 0)), (22.7, F3(0, 15.0, 0)), (23.6, F3(0, 16.0, 0))])
      fov = track(t, [(20.12, F3(52, 0, 0)), (20.75, F3(50, 0, 0)), (21.36, F3(40, 0, 0)), (22.0, F3(38, 0, 0)), (22.7, F3(46, 0, 0)), (23.6, F3(48, 0, 0))]).x
      eye += shake(t, 0.06 + 0.22 * sstep(20.13, 20.4, t) * (1 - sstep(20.44, 20.6, t)) + 0.8 * hit(t, 20.44, 4.5) + 0.15 * hit(t, 21.41, 8))
      roll = 0.05 * sin(t * 0.9)
    } else if sec == .collapse {
      eye = track(t, [(23.6, F3(3.0, 3.0, 36)), (24.5, F3(2.0, 2.3, 31)), (25.55, F3(0.5, 2.0, 28))])
      tg = track(t, [(23.6, F3(0, 16.0, 0)), (24.5, F3(0, 19.0, 0)), (25.55, F3(0, 18.0, 0))])
      fov = 54
      eye += shake(t, 0.05 + 0.4 * sstep(23.7, 24.6, t) * (1 - sstep(25.1, 25.5, t)) + 0.4 * hit(t, 24.8, 6))
      roll = 0.09 * sin((t - 23.6) * 3.3) * sstep(23.6, 24.3, t) * (1 - sstep(25.0, 25.55, t))
    } else {
      eye = track(t, [(25.55, F3(-6, 3.0, 31)), (26.39, F3(-14, 5.0, 38)), (27.75, F3(-19, 8.6, 44)), (28.42, F3(-18, 11.5, 42))])
      tg = track(t, [(25.55, F3(-0.5, 16.0, 0)), (26.39, F3(-2.4, 13.6, 0)), (27.75, F3(-3.4, 14.4, 0)), (28.42, F3(-2.8, 17.0, 0))])
      fov = 50
      eye += shake(t, 0.03 + 0.35 * hit(t, 26.39, 6) + 0.2 * hit(t, 27.75, 6))
    }
    s.cam = Camera(eye: eye, target: tg, fov: fov, roll: roll)
    // 天穹
    var xf: [simd_float4x4] = []; var st: [F4] = []
    let tw = fallAmount(t); let mend = easeIO(prog(t, 26.95, 27.78))
    for i in 0..<firm.centers.count {
      let d = firm.arc[i], r = firm.rnd[i]
      let start = 23.86 + d * 0.012 + r * 0.22
      var tau = max(0, tw - start); if d < 4.5 { tau = 0 }
      let loose: Float = (r > 0.22 || d < 25) ? 1 : 0.25
      let dist = 3.6 * tau * tau * loose * (1 - mend)
      let c = firm.centers[i]
      let out = normalize(F3(c.x, 0, c.z) + F3(0.001, 0, 0))
      let move = F3(0, -dist, 0) + out * dist * 0.16
      let ang = tau * (0.35 + 0.8 * r) * loose * (1 - mend)
      xf.append(translate(c + move) * rotAxis(firm.axis[i], ang) * translate(-c))
      st.append(F4(clampf(tau * 1.3) * (1 - mend), 0, 0, 0))
    }
    s.shardXf = xf; s.shardState = st
    var crack: Float = 0; var cw: Float = 0.1
    crack = 6.5 * easeOut(prog(t, 20.44, 20.82))
    if t > 20.13 && t < 21.9 { s.F.shock = F4(0, 27, 0, t - 20.44); s.F.flashColor = rgb(0xfff0c8) }
    if t > 23.64 { crack = 6.5 + 78 * easeIn(prog(t, 23.64, 24.55), 1.5); cw = 0.1 + 0.2 * sstep(23.6, 24.4, t) }
    if t > 27.2 { cw = lerpf(0.3, 0.13, sstep(27.2, 28.2, t)) }
    s.F.misc = F4(0.9, crack, cw, gold)
    s.F.fx = F4(0, 0, max(gold * 0.55, dawn), 0)
    // 剑峰
    let glintY = lerpf(0.05, 1.08, prog(t, 21.36, 22.35))
    let gg: Float = (t > 21.36 && t < 22.5) ? 1.0 : 0
    let edgeGold = 0.12 + 0.5 * sstep(21.4, 22.3, t) + 0.35 * dawn
    s.meshes.append(MeshDraw(verts: sword.0, cols: sword.1, rows: sword.2, u: SwordU(offset: F4(0, off, 0, 0), glint: F4(glintY, gg, min(1, edgeGold), 0), edgeCol: rgb(0xffd273)), palette: nil, key: "sword"))
    // 火把登峰
    if t > 25.55 {
      let reach = prog(t, 25.6, 27.6)
      for i in 0..<150 {
        let u = (Float(i) + 0.5) / 150
        var v = u * 0.9 + 0.012 * (t - 25.5)
        if v > 0.93 || v > reach * 0.98 + 0.04 { continue }
        v = max(0.03, v)
        let zig = asin(sin(v * 38.0)) / (PI / 2)
        let th = PI / 2 + 0.36 + zig * 0.95 * (1 - v * 0.55) + (hashf(Float(i)) - 0.5) * 0.08
        var (p, _, _) = swordPoint(th, v); p.y += off
        let radial = normalize(F3(p.x, 0, p.z)); p += radial * 0.28
        let sz = 0.2 * (1 - 0.4 * v)
        s.torches.append(TorchI(pos: f4(p, sz), prm: F4(Float(i), 1, 0, sstep(0.75, 0.95, v) * 0.6)))
        s.glows.append(TorchI(pos: f4(p, sz * 1.1), prm: F4(Float(i), 0.5, 0, 0)))
      }
      // 山脚进发的队伍
      for i in 0..<220 {
        let arm = Float(i % 4); let u = Float(i / 4) / 55.0
        var rr = 24 - 18.5 * u - 1.6 * (t - 25.5) * 0.5; if rr < 5.2 { rr = 5.2 + hashf(Float(i)) }
        let a = PI / 2 + (arm - 1.5) * 0.75 + sin(u * 11 + arm) * 0.22
        var p = F3(cos(a) * rr, 0, sin(a) * rr); p.y = A.height("pillar", p.x, p.z) + 0.04
        if u > prog(t, 25.55, 26.6) + 0.35 { continue }
        s.torches.append(TorchI(pos: f4(p, 0.17), prm: F4(Float(i), 1, 1, 0)))
        s.glows.append(TorchI(pos: f4(p, 0.16), prm: F4(Float(i), 0.45, 0, 0)))
        s.torchLight.append((p, 0.4))
      }
    }
    // 接天处的光
    let top = F3(0, min(27.0, off + SW_H - 0.4), 0)
    let g1 = hit(t, 20.5, 4) * 1.4 + hit(t, 26.39, 2.2) * 1.8 + 0.75 * gold + hit(t, 27.75, 2.5)
    if g1 > 0.03 { s.glows.append(TorchI(pos: f4(top - F3(0, 1.5, 0), 1.1 + 0.5 * hit(t, 26.39, 2.5)), prm: F4(0, min(1.6, g1), 0, 0.25))) }
    s.F.post.x = 0.5 * hit(t, 20.44, 11) + 0.25 * hit(t, 26.39, 9) + 0.55 * hit(t, 27.75, 5) + 0.75 * sstep(28.2, 28.42, t)
    s.F.flashColor = rgb(0xfbe3a8)
    s.F.post.z = 0.3 + 0.25 * sstep(23.7, 24.8, t) * (1 - sstep(26.4, 27.5, t))
  }

  // ============ 尾: 群山即手迹 ============
  func finale(_ s: inout Shot, _ t: Float) {
    apply(&s, palGold); s.terrain = "page"
    let m = A.terr["page"]!
    setSun(&s, m.sun, 1.15)
    let morph = 1 - easeIO(prog(t, 30.0, 31.7))
    s.T.a.z = max(0.0001, morph); s.T.b.y = 2
    s.T.inkBg = rgb(0xeadfc2); s.T.inkFg = rgb(0x120d0a)
    s.F.fx = F4(morph, 1, 0, 0)
    let k1 = easeOut(prog(t, 28.42, 31.4), 2.4)
    let e = lerpf(0.40, PI / 2 - 0.0005, easeIO(prog(t, 28.42, 31.15)))
    let a = lerpf(-0.62, 0, k1)
    let dist = lerpf(60, 146, k1) - 4.5 * easeIO(prog(t, 31.4, 36.8))
    let tg = lerp3(F3(8, 2.5, 6), F3(-13.5, 0, 0.5), easeIO(prog(t, 29.0, 31.5)))
    let eye = tg + F3(sin(a) * cos(e), sin(e), cos(a) * cos(e)) * dist
    s.cam = Camera(eye: eye + shake(t, 0.3 * hit(t, 28.96, 6)), target: tg, fov: 30, roll: 0, up: F3(-sin(a) * sin(e), cos(e), -cos(a) * sin(e)))
    s.F.horizon = mix4(rgb(0xeadfc2), palGold.horizon, sstep(0.45, 0.95, morph))
    s.F.sky = F4(0, 0, 0, m.W)
    s.T.inkBg.w = m.half.x; s.T.inkFg.w = m.half.y           // 手迹半宽半高, 供压印时由外向内收纸
    s.F.fog = F4(0.97, 0.89, 0.68, 0.85 * morph); s.F.fogP = F4(1.25, 1.2, lerpf(500, 95, morph), 150)
    s.F.look = F4(1.05, 0.13, 0.35, 12.5)
    let ol = sstep(0.55, 0.92, morph); s.F.outline = F4(0.8 * ol, 1, 2.0, 0.7 * ol)
    s.F.post = F4(0.75 * (1 - sstep(28.42, 29.1, t)), sstep(35.7, 36.75, t), lerpf(0.22, 0.34, morph), lerpf(0.2, 0.12, morph))
    s.F.flashColor = rgb(0xfbe3a8)
    // 题
    let asp = Float(OW) / Float(OH)
    let x0 = asp * 0.5 - 0.405
    let ink = rgb(0x17100c); let halo = rgb(0xeadfc2, 0.0)
    let out_ = 1 - sstep(35.7, 36.6, t)
    defer { for i in 0..<s.overlays.count { s.overlays[i].prm.y *= out_ } }
    s.overlays.append(textOv("title", x0, 0.13, 1.0, prog(t, 31.35, 32.55), ink, 1, mode: 1, line: halo))
    s.overlays.append(textOv("author", x0 - 0.135, 0.30, 1.28, prog(t, 32.2, 32.8), ink, 1, mode: 1, line: halo))
    s.overlays.append(textOv("date", x0 - 0.245, 0.30, 1.28, prog(t, 32.4, 33.35), rgb(0x20160f), 1, mode: 1, line: halo))
    if t > 32.86 {
      let pop = 1 + 0.5 * (1 - easeOut(prog(t, 32.86, 33.05), 3))
      var o = textOv("seal", x0 - 0.135, 0.60, 0.66 * pop, 1, rgb(0xb42a17), sstep(32.86, 32.93, t), mode: 2, line: rgb(0xf1e5c8))
      o.prm.x = 1.2
      s.overlays.append(o)
    }
  }

  // ============ 手迹随朗诵书写 ============
  func calligraphy(_ s: inout Shot, _ t: Float, _ sec: Sec) {
    let groups: [[[Int]]]; let a: Float, b: Float; var fill: F4, line: F4
    switch sec {
    case .ride, .lookback, .heaven: groups = [[[2, 3, 4, 5, 6, 7, 8, 50], [9, 10, 11, 51], [12, 13, 14, 15, 16, 52]]]; a = 1.17; b = 9.15; fill = rgb(0xf4ecd6); line = rgb(0x08070b)
    case .waves, .rush, .horses: groups = [[[18, 19, 20, 21, 22, 23, 24, 54], [25, 26, 27, 55], [28, 29, 30, 31, 32, 56]]]; a = 10.27; b = 18.97; fill = rgb(0x130906); line = rgb(0xfaecc8)
    case .pierce, .collapse, .pillar: groups = [[[34, 35, 36, 37, 38, 39, 40, 58], [41, 42, 43, 59], [44, 45, 46, 47, 48, 60]]]; a = 20.12; b = 28.42; fill = rgb(0xffdf94); line = rgb(0x050a16)
    default: return
    }
    let asp = Float(OW) / Float(OH)
    let colX: [Float] = [asp - 0.105, asp - 0.228, asp - 0.345]
    let fade = 1 - sstep(b - 0.18, b - 0.02, t)
    for (ci, col) in groups[0].enumerated() {
      var k: Float = 0.00057
      var total: Float = 0
      for id in col where id <= 48 { total += A.glyphs[id]!.ink[3] * k + 0.006 }
      if total > 0.83 { k *= 0.83 / total }
      var y: Float = 0.082; var prevEnd: Float = a; var prevBottom: Float = y; var prevRight: Float = 0
      for id in col {
        let g = A.glyphs[id]!; let isP = id > 48
        var start: Float, dur: Float
        if !isP {
          let c = A.chars[id - 1]; start = c.start - 0.07
          let nx = id < 48 ? A.chars[id].start - 0.07 : c.end
          dur = clampf(nx - start, 0.2, 0.62)
        } else { start = prevEnd; dur = 0.12 }
        prevEnd = start + dur
        let ink = g.ink, page = g.page
        var ox: Float, oy: Float; let gk = isP ? k * 0.92 : k
        if !isP { ox = colX[ci] - ink[2] * k / 2; oy = y; y += ink[3] * k + 0.006; prevBottom = oy + ink[3] * k; prevRight = ox + ink[2] * k }
        else { ox = min(colX[ci] + 0.036, prevRight - 0.004); oy = min(prevBottom - ink[3] * gk * 0.55, 0.945 - ink[3] * gk) }
        let p = prog(t, start, start + dur)
        if p <= 0 { continue }
        let qx = ox - (ink[0] - page[0]) * gk, qy = oy - (ink[1] - page[1]) * gk
        let r = g.rect; let W = Float(A.glyphW), H = Float(A.glyphH)
        let pop = 0.055 * (1 - easeOut(prog(t, start, start + 0.3), 3))
        s.overlays.append(OvI(rect: F4(qx, qy, page[2] * gk, page[3] * gk), uvr: F4(r[0] / W, r[1] / H, (r[0] + r[2]) / W, (r[1] + r[3]) / H),
          fill: fill, line: line, prm: F4(p, fade, 0.125, 0), prm2: F4(1, 0.85, pop, 0)))
      }
    }
  }
}
