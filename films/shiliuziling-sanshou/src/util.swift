import Foundation
import simd

typealias F2 = SIMD2<Float>; typealias F3 = SIMD3<Float>; typealias F4 = SIMD4<Float>
let PI = Float.pi
func clampf(_ x: Float, _ a: Float = 0, _ b: Float = 1) -> Float { min(max(x, a), b) }
func lerpf(_ a: Float, _ b: Float, _ t: Float) -> Float { a + (b - a) * t }
func lerp3(_ a: F3, _ b: F3, _ t: Float) -> F3 { a + (b - a) * t }
func sstep(_ a: Float, _ b: Float, _ x: Float) -> Float { let t = clampf((x - a) / (b - a)); return t * t * (3 - 2 * t) }
func easeOut(_ t: Float, _ p: Float = 3) -> Float { 1 - pow(1 - clampf(t), p) }
func easeIn(_ t: Float, _ p: Float = 3) -> Float { pow(clampf(t), p) }
func easeIO(_ t: Float) -> Float { let x = clampf(t); return x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }
func prog(_ t: Float, _ a: Float, _ b: Float) -> Float { clampf((t - a) / (b - a)) }
/// 打击: t0 处瞬间为 1, 之后指数衰减
func hit(_ t: Float, _ t0: Float, _ k: Float = 9) -> Float { t < t0 ? 0 : exp(-(t - t0) * k) }
func hashf(_ n: Float) -> Float { let s = sin(Double(n) * 127.1 + 311.7) * 43758.5453; return Float(s - floor(s)) }
func vnoise1(_ x: Float) -> Float { let i = floor(x); let f = x - i; let u = f * f * (3 - 2 * f); return lerpf(hashf(i), hashf(i + 1), u) }
func vnoise2(_ x: Float, _ y: Float) -> Float {
  let i = floor(x), j = floor(y); let fx = x - i, fy = y - j; let u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  let h = { (a: Float, b: Float) -> Float in hashf(a * 57.0 + b * 131.0 + a * b * 0.013) }
  return lerpf(lerpf(h(i, j), h(i + 1, j), u), lerpf(h(i, j + 1), h(i + 1, j + 1), u), v)
}
func shake(_ t: Float, _ amp: Float, _ freq: Float = 23) -> F3 {
  F3(vnoise1(t * freq) - 0.5, vnoise1(t * freq + 71) - 0.5, vnoise1(t * freq + 139) - 0.5) * 2 * amp
}
/// Catmull-Rom 关键帧 (时间递增)
func track(_ t: Float, _ keys: [(Float, F3)]) -> F3 {
  if t <= keys[0].0 { return keys[0].1 }
  if t >= keys[keys.count - 1].0 { return keys[keys.count - 1].1 }
  var i = 0; while t > keys[i + 1].0 { i += 1 }
  let (t1, p1) = keys[i], (t2, p2) = keys[i + 1]
  let m1: F3 = i > 0 ? (p2 - keys[i - 1].1) / (t2 - keys[i - 1].0) : (p2 - p1) / (t2 - t1) * 0.5
  let m2: F3 = i + 2 < keys.count ? (keys[i + 2].1 - p1) / (keys[i + 2].0 - t1) : (p2 - p1) / (t2 - t1) * 0.5
  let h = t2 - t1, s = (t - t1) / h, s2 = s * s, s3 = s2 * s
  let a = p1 * (2 * s3 - 3 * s2 + 1)
  let b = m1 * ((s3 - 2 * s2 + s) * h)
  let c = p2 * (-2 * s3 + 3 * s2)
  let d = m2 * ((s3 - s2) * h)
  return a + b + c + d
}
func perspective(_ fovy: Float, _ aspect: Float, _ near: Float, _ far: Float) -> simd_float4x4 {
  let f = 1 / tan(fovy / 2)
  return simd_float4x4(columns: (F4(f / aspect, 0, 0, 0), F4(0, f, 0, 0), F4(0, 0, far / (near - far), -1), F4(0, 0, near * far / (near - far), 0)))
}
struct Camera {
  var eye = F3(0, 1, 5); var target = F3(0, 0, 0); var fov: Float = 35; var roll: Float = 0; var up = F3(0, 1, 0)
  func basis() -> (F3, F3, F3) {
    let z = normalize(eye - target); var x = normalize(cross(up, z)); var y = cross(z, x)
    let c = cos(roll), s = sin(roll); (x, y) = (x * c + y * s, y * c - x * s)
    return (x, y, z)
  }
  func matrices(_ aspect: Float) -> (simd_float4x4, F3, F3) {
    let (x, y, z) = basis()
    let view = simd_float4x4(columns: (F4(x.x, y.x, z.x, 0), F4(x.y, y.y, z.y, 0), F4(x.z, y.z, z.z, 0), F4(-dot(x, eye), -dot(y, eye), -dot(z, eye), 1)))
    return (perspective(fov * PI / 180, aspect, 0.15, 900) * view, x, y)
  }
}
func rgb(_ hex: UInt32, _ w: Float = 1) -> F4 { F4(Float((hex >> 16) & 255) / 255, Float((hex >> 8) & 255) / 255, Float(hex & 255) / 255, w) }
func mix4(_ a: F4, _ b: F4, _ t: Float) -> F4 { a + (b - a) * clampf(t) }
func f4(_ v: F3, _ w: Float) -> F4 { F4(v.x, v.y, v.z, w) }
