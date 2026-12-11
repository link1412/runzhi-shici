import Foundation
import simd

struct TerrMeta { var N: Int; var M: Int; var W: Float; var ink: Bool; var sun: F3; var rider: [F3] = []; var torch: [F3] = []; var paths: [[F3]] = []; var half: F2 = F2(); var summit: F3 = F3() }
struct CharT { var ch: String; var start: Float; var end: Float }
struct Glyph { var id: Int; var rect: [Float]; var page: [Float]; var ink: [Float] }
struct HorseFrame { var head: F2; var hand: F2; var seat: F2 }
struct TextItem { var rect: [Float] }

func json(_ p: String) -> [String: Any] {
  guard let d = FileManager.default.contents(atPath: p), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { fatalError("json \(p)") }
  return o
}
func fl(_ v: Any?) -> Float { Float((v as! NSNumber).doubleValue) }
func fa(_ v: Any?) -> [Float] { (v as! [Any]).map { fl($0) } }
func v3list(_ v: Any?) -> [F3] { (v as! [[Any]]).map { F3(fl($0[0]), fl($0[1]), fl($0[2])) } }

final class Assets {
  var terr: [String: TerrMeta] = [:]
  var chars: [CharT] = []
  var glyphs: [Int: Glyph] = [:]
  var glyphW = 0, glyphH = 0
  var horse: [HorseFrame] = []
  var text: [String: TextItem] = [:]; var textW = 0, textH = 0
  var heights: [String: [Float]] = [:]
  let root: String
  init(_ root: String) {
    self.root = root
    for (name, v) in json(root + "/assets/gen/terrain.json") {
      let d = v as! [String: Any]
      var m = TerrMeta(N: Int(fl(d["N"])), M: Int(fl(d["M"])), W: fl(d["W"]), ink: (d["ink"] as! NSNumber).boolValue, sun: F3(fa(d["sun"])[0], fa(d["sun"])[1], fa(d["sun"])[2]))
      if d["rider"] != nil { m.rider = v3list(d["rider"]); m.torch = v3list(d["torch"]) }
      if d["summit"] != nil { let q = fa(d["summit"]); m.summit = F3(q[0], q[1], q[2]) }
      if let p = d["paths"] as? [Any] { m.paths = p.map { v3list($0) } }
      if d["half"] != nil { let h = fa(d["half"]); m.half = F2(h[0], h[1]) }
      terr[name] = m
    }
    for c in json(root + "/assets/audio/alignment.json")["chars"] as! [[String: Any]] { chars.append(CharT(ch: c["ch"] as! String, start: fl(c["start"]), end: fl(c["end"]))) }
    let g = json(root + "/assets/gen/glyphs.json"); glyphW = Int(fl(g["w"])); glyphH = Int(fl(g["h"]))
    for q in g["glyphs"] as! [[String: Any]] { let id = Int(fl(q["id"])); glyphs[id] = Glyph(id: id, rect: fa(q["rect"]), page: fa(q["page"]), ink: fa(q["ink"])) }
    for f in json(root + "/assets/gen/horses.json")["frames"] as! [[String: Any]] {
      let h = fa(f["head"]), n = fa(f["hand"]), s = fa(f["seat"]); horse.append(HorseFrame(head: F2(h[0], h[1]), hand: F2(n[0], n[1]), seat: F2(s[0], s[1])))
    }
    let t = json(root + "/assets/gen/text.json"); textW = Int(fl(t["w"])); textH = Int(fl(t["h"]))
    for (k, v) in t["items"] as! [String: Any] { text[k] = TextItem(rect: fa((v as! [String: Any])["rect"])) }
  }
  func height(_ name: String, _ x: Float, _ z: Float) -> Float {
    if heights[name] == nil {
      let d = FileManager.default.contents(atPath: root + "/assets/gen/\(name).h")!
      heights[name] = d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }
    let m = terr[name]!; let N = m.N
    let c = clampf(x / m.W + 0.5) * Float(N - 1), r = clampf(z / m.W + 0.5) * Float(N - 1)
    let i = min(Int(c), N - 2), j = min(Int(r), N - 2); let fx = c - Float(i), fy = r - Float(j)
    return heights[name]!.withUnsafeBufferPointer { h in
      let a = h[j * N + i], b = h[j * N + i + 1], cc = h[(j + 1) * N + i], dd = h[(j + 1) * N + i + 1]
      return lerpf(lerpf(a, b, fx), lerpf(cc, dd, fx), fy)
    }
  }
}
/// 路径按 0..1 参数取点
func along(_ p: [F3], _ s: Float) -> F3 {
  let x = clampf(s) * Float(p.count - 1); let i = min(Int(x), p.count - 2); return lerp3(p[i], p[i + 1], x - Float(i))
}
/// 与 terrain.metal 的 seaWave 一致
func seaWave(_ q: F3, _ amp: Float, _ t: Float, _ choppy: Float) -> F3 {
  if amp <= 0 { return q }
  var p = q
  let d1 = normalize(F2(0.25, 1.0)), d2 = normalize(F2(-0.55, 0.83)); let xz = F2(p.x, p.z)
  let ph1 = dot(xz, d1) * 0.36 - t * 3.1 + sin(p.x * 0.07) * 1.6
  let ph2 = dot(xz, d2) * 0.61 - t * 4.3 + sin(p.x * 0.11 + 2.0) * 1.2
  let hf = clampf(p.y / 5.0, 0.15, 1.25)
  let y = amp * hf * (1.25 * (pow(0.5 + 0.5 * sin(ph1), 2.2) - 0.35) + 0.45 * sin(ph2))
  let dxz = d1 * (amp * hf * choppy * 1.5 * cos(ph1)) + d2 * (amp * hf * choppy * 0.5 * cos(ph2))
  p.x += dxz.x; p.z += dxz.y; p.y += y
  return p
}
