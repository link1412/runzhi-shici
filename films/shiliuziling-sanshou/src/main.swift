import Foundation
import Metal
import simd
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers

struct FrameU {
  var viewProj = matrix_identity_float4x4, invViewProj = matrix_identity_float4x4
  var eye = F4(), res = F4(), sun = F4(0, 1, 0, 1), ink = F4(), paper = F4(), accent = F4(), horizon = F4(), zenith = F4()
  var fog = F4(), fogP = F4(0, 1, 1000, 100), sky = F4(), look = F4(1, 0.1, 0.2, 14), sunDisk = F4(0, 0, -1, 0.05)
  var fx = F4(), wave = F4(), post = F4(0, 0, 0.25, 0.1), flashColor = F4(1, 0.95, 0.85, 1), outline = F4(0.8, 1, 2.2, 0.8), outlineColor = F4(), misc = F4()
  var camR = F4(), camU = F4(), impact = F4(), shock = F4(0, 0, 0, -10)
}
struct TerrU { var a = F4(); var b = F4(); var inkBg = F4(); var inkFg = F4() }
struct HorseI { var pos = F4(); var anim = F4(); var rider = F4(); var body = F4(); var head = F4() }
struct FlagI { var pos = F4(); var info = F4(); var wind = F4() }
struct TorchI { var pos = F4(); var prm = F4() }
struct SwordU { var offset = F4(); var glint = F4(); var edgeCol = F4(1, 0.82, 0.42, 1) }
struct MV { var pos = F4(); var nrm = F4(); var uv = F4() }
struct ShV { var rest = F4(); var info = F4() }
struct OvI { var rect = F4(); var uvr = F4(); var fill = F4(); var line = F4(); var prm = F4(); var prm2 = F4() }

struct MeshDraw { var verts: [MV]; var cols: Int; var rows: Int; var u: SwordU; var palette: (F4, F4, F4)? ; var key: String }
struct Shot {
  var cam = Camera(); var F = FrameU()
  var terrain: String? = nil; var T = TerrU()
  var horses: [HorseI] = []; var flags: [FlagI] = []; var torches: [TorchI] = []; var glows: [TorchI] = []
  var torchLight: [(F3, Float)] = []
  var meshes: [MeshDraw] = []
  var shardXf: [simd_float4x4]? = nil; var shardState: [F4] = []
  var waves: [[MV]] = []        // 已展开为三角形
  var overlays: [OvI] = []
}

// ---------------- args ----------------
var argv = Array(CommandLine.arguments.dropFirst())
func arg(_ k: String, _ d: String) -> String { if let i = argv.firstIndex(of: k), i + 1 < argv.count { return argv[i + 1] }; return d }
let ROOT = arg("--root", FileManager.default.currentDirectoryPath)
let sizeS = arg("--size", "960x540").split(separator: "x").map { Int($0)! }
let OW = sizeS[0], OH = sizeS[1]
let SS = Float(arg("--ss", "1.5"))!
let FPS = Float(arg("--fps", "30"))!
let T0 = Float(arg("--from", "-4"))!, T1 = Float(arg("--to", "36.8"))!
let stills = arg("--stills", "").split(separator: ",").compactMap { Float($0) }
let outDir = arg("--out", ROOT + "/out/stills")
let CLEAN = argv.contains("--clean")                                   // 封面底图: 去掉题字、侧边压暗与闪白
let CAM = arg("--cam", "").split(separator: ",").compactMap { Float($0) }   // ex,ey,ez,tx,ty,tz,fov[,roll]
let RW = Int((Float(OW) * SS).rounded()), RH = Int((Float(OH) * SS).rounded())
func log_(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }

// ---------------- metal ----------------
let device = MTLCopyAllDevices().first!
let queue = device.makeCommandQueue()!
var source = ""
for f in ["common", "terrain", "sky", "sprites", "special", "post"] { source += try! String(contentsOfFile: ROOT + "/src/\(f).metal", encoding: .utf8) + "\n" }
let library: MTLLibrary
do { let o = MTLCompileOptions(); o.fastMathEnabled = true; library = try device.makeLibrary(source: source, options: o) } catch { log_("shader error: \(error)"); exit(1) }

enum Blend { case none, premul, add, glow }
func pipe(_ v: String, _ f: String, _ formats: [MTLPixelFormat], depth: Bool, blend: Blend = .none) -> MTLRenderPipelineState {
  let d = MTLRenderPipelineDescriptor(); d.vertexFunction = library.makeFunction(name: v)!; d.fragmentFunction = library.makeFunction(name: f)!
  for (i, fm) in formats.enumerated() { d.colorAttachments[i].pixelFormat = fm }
  if depth { d.depthAttachmentPixelFormat = .depth32Float }
  let c = d.colorAttachments[0]!
  switch blend {
  case .none: break
  case .premul: c.isBlendingEnabled = true; c.sourceRGBBlendFactor = .one; c.destinationRGBBlendFactor = .oneMinusSourceAlpha; c.sourceAlphaBlendFactor = .one; c.destinationAlphaBlendFactor = .oneMinusSourceAlpha
  case .add, .glow: c.isBlendingEnabled = true; c.sourceRGBBlendFactor = .one; c.destinationRGBBlendFactor = .one; c.sourceAlphaBlendFactor = .one; c.destinationAlphaBlendFactor = .one
  }
  if blend == .glow { d.colorAttachments[1].writeMask = [] }
  do { return try device.makeRenderPipelineState(descriptor: d) } catch { log_("pipeline \(v)/\(f): \(error)"); exit(1) }
}
let sceneFmt: [MTLPixelFormat] = [.rgba16Float, .rg32Float]
let pSky = pipe("fsV", "skyF", sceneFmt, depth: true)
let pTerr = pipe("terrainV", "terrainF", sceneFmt, depth: true)
let pHorse = pipe("horseV", "horseF", sceneFmt, depth: true)
let pFlag = pipe("flagV", "flagF", sceneFmt, depth: true)
let pTorch = pipe("torchV", "torchF", sceneFmt, depth: true)
let pGlow = pipe("glowV", "glowF", sceneFmt, depth: true, blend: .glow)
let pSword = pipe("swordV", "swordF", sceneFmt, depth: true)
let pShard = pipe("shardV", "shardF", sceneFmt, depth: true)
let pWave = pipe("waveV", "waveF", sceneFmt, depth: true)
let pPost = pipe("fsV", "postF", [.rgba16Float], depth: false)
let pOv = pipe("ovV", "ovF", [.rgba16Float], depth: false, blend: .premul)
let pCopy = pipe("fsV", "copyF", [.rgba16Float], depth: false, blend: .add)
let pDown = try! device.makeComputePipelineState(function: library.makeFunction(name: "downK")!)
func dss(_ cmp: MTLCompareFunction, _ w: Bool) -> MTLDepthStencilState { let d = MTLDepthStencilDescriptor(); d.depthCompareFunction = cmp; d.isDepthWriteEnabled = w; return device.makeDepthStencilState(descriptor: d)! }
let dsSky = dss(.always, false), dsWrite = dss(.less, true), dsRead = dss(.less, false)

func target(_ f: MTLPixelFormat, _ w: Int, _ h: Int, _ usage: MTLTextureUsage, shared: Bool = false) -> MTLTexture {
  let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: f, width: w, height: h, mipmapped: false); d.usage = usage; d.storageMode = shared ? .shared : .private
  return device.makeTexture(descriptor: d)!
}
let tColor = target(.rgba16Float, RW, RH, [.renderTarget, .shaderRead])
let tAux = target(.rg32Float, RW, RH, [.renderTarget, .shaderRead])
let tDepth = target(.depth32Float, RW, RH, [.renderTarget])
let tPost = target(.rgba16Float, RW, RH, [.renderTarget, .shaderRead])
let tAccum = target(.rgba16Float, RW, RH, [.renderTarget, .shaderRead])
let tOut = target(.rgba8Unorm, OW, OH, [.shaderWrite], shared: true)

func texFrom(_ path: String, _ w: Int, _ h: Int, _ fmt: MTLPixelFormat, _ bpp: Int, mip: Bool) -> MTLTexture {
  guard let data = FileManager.default.contents(atPath: path), data.count >= w * h * bpp else { log_("missing asset \(path)"); exit(1) }
  let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: fmt, width: w, height: h, mipmapped: mip); d.usage = [.shaderRead]; d.storageMode = .shared
  let t = device.makeTexture(descriptor: d)!
  data.withUnsafeBytes { t.replace(region: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0, withBytes: $0.baseAddress!, bytesPerRow: w * bpp) }
  if mip { let c = queue.makeCommandBuffer()!; let b = c.makeBlitCommandEncoder()!; b.generateMipmaps(for: t); b.endEncoding(); c.commit(); c.waitUntilCompleted() }
  return t
}

let assets = Assets(ROOT)
let director = Director(assets)

struct TerrainRes { var h: MTLTexture; var aux: MTLTexture; var strk: MTLTexture; var ink: MTLTexture; var torch: MTLTexture }
var terrCache: [String: TerrainRes] = [:]
let blackTex: MTLTexture = { let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .r8Unorm, width: 1, height: 1, mipmapped: false); d.usage = [.shaderRead]; let t = device.makeTexture(descriptor: d)!; var z: UInt8 = 0; t.replace(region: MTLRegionMake2D(0, 0, 1, 1), mipmapLevel: 0, withBytes: &z, bytesPerRow: 1); return t }()
let TL = 1024
func terrain(_ name: String) -> TerrainRes {
  if let r = terrCache[name] { return r }
  let m = assets.terr[name]!; let g = ROOT + "/assets/gen/\(name)"
  let td = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .r8Unorm, width: TL, height: TL, mipmapped: false); td.usage = [.shaderRead]; td.storageMode = .shared
  let r = TerrainRes(h: texFrom(g + ".h", m.N, m.N, .r32Float, 4, mip: false), aux: texFrom(g + ".aux", m.N, m.N, .rgba8Unorm, 4, mip: true),
    strk: texFrom(g + ".strk", m.M, m.M, .rgba8Unorm, 4, mip: true), ink: m.ink ? texFrom(g + ".ink", m.N, m.N, .rgba8Unorm, 4, mip: true) : blackTex, torch: device.makeTexture(descriptor: td)!)
  terrCache[name] = r; return r
}
let GRID = 1536
let gridIdx: MTLBuffer = {
  var idx = [UInt32](); idx.reserveCapacity((GRID - 1) * (GRID - 1) * 6)
  for j in 0..<(GRID - 1) { for i in 0..<(GRID - 1) { let a = UInt32(j * GRID + i), b = a + 1, c = a + UInt32(GRID), d = c + 1; idx += [a, c, b, b, c, d] } }
  return device.makeBuffer(bytes: idx, length: idx.count * 4, options: .storageModeShared)!
}()
var meshIdxCache: [String: (MTLBuffer, Int)] = [:]
func meshIndex(_ cols: Int, _ rows: Int) -> (MTLBuffer, Int) {
  let k = "\(cols)x\(rows)"; if let v = meshIdxCache[k] { return v }
  var idx = [UInt32]()
  for j in 0..<(rows - 1) { for i in 0..<(cols - 1) { let a = UInt32(j * cols + i), b = a + 1, c = a + UInt32(cols), d = c + 1; idx += [a, c, b, b, c, d] } }
  let v = (device.makeBuffer(bytes: idx, length: idx.count * 4)!, idx.count); meshIdxCache[k] = v; return v
}
let glyphTex = texFrom(ROOT + "/assets/gen/glyphs.rgba", assets.glyphW, assets.glyphH, .rgba8Unorm, 4, mip: true)
let horseTex = texFrom(ROOT + "/assets/gen/horses.rgba", 3072, 2880, .rgba8Unorm, 4, mip: true)
let textTex = texFrom(ROOT + "/assets/gen/text.rgba", assets.textW, assets.textH, .rgba8Unorm, 4, mip: true)
let shardV = device.makeBuffer(bytes: director.firm.verts, length: director.firm.verts.count * MemoryLayout<ShV>.stride)!

func buf<T>(_ a: [T]) -> MTLBuffer { a.withUnsafeBytes { device.makeBuffer(bytes: $0.baseAddress!, length: $0.count)! } }

func splatTorches(_ res: TerrainRes, _ name: String, _ lights: [(F3, Float)]) {
  var img = [Float](repeating: 0, count: TL * TL); let W = assets.terr[name]!.W
  for (p, I) in lights {
    let cx = (p.x / W + 0.5) * Float(TL), cy = (p.z / W + 0.5) * Float(TL); let R = 1.05 / W * Float(TL)
    let x0 = max(0, Int(cx - R * 2.2)), x1 = min(TL - 1, Int(cx + R * 2.2)), y0 = max(0, Int(cy - R * 2.2)), y1 = min(TL - 1, Int(cy + R * 2.2))
    if x0 > x1 || y0 > y1 { continue }
    for y in y0...y1 { for x in x0...x1 { let d2 = ((Float(x) - cx) * (Float(x) - cx) + (Float(y) - cy) * (Float(y) - cy)) / (R * R); img[y * TL + x] += I * exp(-d2 * 1.7) } }
  }
  let b = img.map { UInt8(min(255, (1 - exp(-$0 * 0.9)) * 255)) }
  b.withUnsafeBytes { res.torch.replace(region: MTLRegionMake2D(0, 0, TL, TL), mipmapLevel: 0, withBytes: $0.baseAddress!, bytesPerRow: TL) }
}

func render(_ shot: Shot, weight: Float, first: Bool, finish: Bool) {
  var s = shot
  if CLEAN { s.overlays = []; s.F.impact = F4(); s.F.post.x = 0; s.F.wave.z = 0 }
  if CAM.count >= 7 { s.cam = Camera(eye: F3(CAM[0], CAM[1], CAM[2]), target: F3(CAM[3], CAM[4], CAM[5]), fov: CAM[6], roll: CAM.count > 7 ? CAM[7] : 0) }
  let aspect = Float(OW) / Float(OH)
  let (vp, cr, cu) = s.cam.matrices(aspect)
  s.F.viewProj = vp; s.F.invViewProj = vp.inverse; s.F.eye = f4(s.cam.eye, s.F.eye.w); s.F.res = F4(Float(RW), Float(RH), Float(RH) / 2160, aspect)
  s.F.camR = f4(cr, 0); s.F.camU = f4(cu, 0)
  var F = s.F
  var tres: TerrainRes? = nil
  if let n = s.terrain { tres = terrain(n); splatTorches(tres!, n, s.torchLight) }
  let cmd = queue.makeCommandBuffer()!
  let rp = MTLRenderPassDescriptor()
  rp.colorAttachments[0].texture = tColor; rp.colorAttachments[0].loadAction = .clear; rp.colorAttachments[0].storeAction = .store
  rp.colorAttachments[1].texture = tAux; rp.colorAttachments[1].loadAction = .clear; rp.colorAttachments[1].clearColor = MTLClearColorMake(10000, 0, 0, 0); rp.colorAttachments[1].storeAction = .store
  rp.depthAttachment.texture = tDepth; rp.depthAttachment.loadAction = .clear; rp.depthAttachment.clearDepth = 1; rp.depthAttachment.storeAction = .dontCare
  let e = cmd.makeRenderCommandEncoder(descriptor: rp)!
  e.setVertexBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0); e.setFragmentBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0)
  e.setRenderPipelineState(pSky); e.setDepthStencilState(dsSky); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
  e.setDepthStencilState(dsWrite)
  if let r = tres, let n = s.terrain {
    var T = s.T; let m = assets.terr[n]!; T.a.x = m.W; T.a.y = Float(m.M); T.a.w = Float(GRID); T.b.w = Float(m.N)
    e.setRenderPipelineState(pTerr); e.setVertexBytes(&T, length: MemoryLayout<TerrU>.stride, index: 1); e.setFragmentBytes(&T, length: MemoryLayout<TerrU>.stride, index: 1)
    e.setVertexTexture(r.h, index: 0); e.setFragmentTexture(r.h, index: 0); e.setFragmentTexture(r.aux, index: 1); e.setFragmentTexture(r.strk, index: 2); e.setFragmentTexture(r.ink, index: 3); e.setFragmentTexture(r.torch, index: 4)
    e.drawIndexedPrimitives(type: .triangle, indexCount: (GRID - 1) * (GRID - 1) * 6, indexType: .uint32, indexBuffer: gridIdx, indexBufferOffset: 0)
  }
  for md in s.meshes {
    var F2_ = F; if let p = md.palette { F2_.ink = p.0; F2_.accent = p.1; F2_.paper = p.2 }
    var u = md.u; let vb = buf(md.verts); let (ib, n) = meshIndex(md.cols, md.rows)
    e.setRenderPipelineState(pSword); e.setVertexBytes(&F2_, length: MemoryLayout<FrameU>.stride, index: 0); e.setFragmentBytes(&F2_, length: MemoryLayout<FrameU>.stride, index: 0)
    e.setVertexBuffer(vb, offset: 0, index: 1); e.setVertexBytes(&u, length: MemoryLayout<SwordU>.stride, index: 2); e.setFragmentBytes(&u, length: MemoryLayout<SwordU>.stride, index: 2)
    e.drawIndexedPrimitives(type: .triangle, indexCount: n, indexType: .uint32, indexBuffer: ib, indexBufferOffset: 0)
    e.setVertexBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0); e.setFragmentBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0)
  }
  if let xf = s.shardXf {
    let xb = buf(xf), sb = buf(s.shardState)
    e.setRenderPipelineState(pShard); e.setVertexBuffer(shardV, offset: 0, index: 1); e.setVertexBuffer(xb, offset: 0, index: 2); e.setVertexBuffer(sb, offset: 0, index: 3)
    e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: director.firm.verts.count)
  }
  for w in s.waves {
    e.setRenderPipelineState(pWave); e.setDepthStencilState(dsSky); e.setVertexBuffer(buf(w), offset: 0, index: 1)
    e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: w.count)
    // 浪以画家顺序叠放, 同时写入深度供后续遮挡
    e.setDepthStencilState(dss(.always, true)); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: w.count); e.setDepthStencilState(dsWrite)
  }
  if !s.horses.isEmpty { e.setRenderPipelineState(pHorse); e.setVertexBuffer(buf(s.horses), offset: 0, index: 1); e.setFragmentTexture(horseTex, index: 0); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6, instanceCount: s.horses.count) }
  if !s.flags.isEmpty { e.setRenderPipelineState(pFlag); e.setVertexBuffer(buf(s.flags), offset: 0, index: 1); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6 + 24 * 8 * 6, instanceCount: s.flags.count) }
  if !s.torches.isEmpty { e.setRenderPipelineState(pTorch); e.setVertexBuffer(buf(s.torches), offset: 0, index: 1); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6, instanceCount: s.torches.count) }
  if !s.glows.isEmpty { e.setRenderPipelineState(pGlow); e.setDepthStencilState(dsRead); e.setVertexBuffer(buf(s.glows), offset: 0, index: 1); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6, instanceCount: s.glows.count) }
  e.endEncoding()
  let rp2 = MTLRenderPassDescriptor(); rp2.colorAttachments[0].texture = tPost; rp2.colorAttachments[0].loadAction = .dontCare; rp2.colorAttachments[0].storeAction = .store
  let e2 = cmd.makeRenderCommandEncoder(descriptor: rp2)!
  e2.setVertexBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0); e2.setFragmentBytes(&F, length: MemoryLayout<FrameU>.stride, index: 0)
  e2.setRenderPipelineState(pPost); e2.setFragmentTexture(tColor, index: 0); e2.setFragmentTexture(tAux, index: 1); e2.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
  if !s.overlays.isEmpty { e2.setRenderPipelineState(pOv); e2.setVertexBuffer(buf(s.overlays), offset: 0, index: 1); e2.setFragmentTexture(glyphTex, index: 0); e2.setFragmentTexture(textTex, index: 1); e2.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6, instanceCount: s.overlays.count) }
  e2.endEncoding()
  let rp3 = MTLRenderPassDescriptor(); rp3.colorAttachments[0].texture = tAccum; rp3.colorAttachments[0].loadAction = first ? .clear : .load; rp3.colorAttachments[0].storeAction = .store
  let e3 = cmd.makeRenderCommandEncoder(descriptor: rp3)!
  var w = F4(weight, 0, 0, 0)
  e3.setRenderPipelineState(pCopy); e3.setFragmentBytes(&w, length: 16, index: 0); e3.setFragmentTexture(tPost, index: 0); e3.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3); e3.endEncoding()
  if finish {
    let c = cmd.makeComputeCommandEncoder()!; c.setComputePipelineState(pDown); c.setTexture(tAccum, index: 0); c.setTexture(tOut, index: 1)
    c.dispatchThreads(MTLSize(width: OW, height: OH, depth: 1), threadsPerThreadgroup: MTLSize(width: 16, height: 16, depth: 1)); c.endEncoding()
  }
  cmd.commit(); cmd.waitUntilCompleted()
  if let err = cmd.error { log_("gpu error \(err)"); exit(1) }
}

func frame(_ t: Float) -> [UInt8] {
  let n = director.subframes(t)
  for k in 0..<n {
    let tk = n == 1 ? t : t + ((Float(k) + 0.5) / Float(n) - 0.5) * director.shutter(t) / FPS
    autoreleasepool { render(director.shot(tk, frameTime: t), weight: 1 / Float(n), first: k == 0, finish: k == n - 1) }
  }
  var px = [UInt8](repeating: 0, count: OW * OH * 4)
  px.withUnsafeMutableBytes { tOut.getBytes($0.baseAddress!, bytesPerRow: OW * 4, from: MTLRegionMake2D(0, 0, OW, OH), mipmapLevel: 0) }
  return px
}

func savePNG(_ px: [UInt8], _ path: String) {
  let cs = CGColorSpace(name: CGColorSpace.sRGB)!
  let prov = CGDataProvider(data: Data(px) as CFData)!
  let img = CGImage(width: OW, height: OH, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: OW * 4, space: cs, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: prov, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
  let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(d, img, nil); CGImageDestinationFinalize(d)
}

if !stills.isEmpty {
  try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
  for t in stills { let a = Date(); let px = frame(t); savePNG(px, outDir + String(format: "/t%06.2f.png", t + 10)); log_(String(format: "still %.2f  %.2fs", t, -a.timeIntervalSinceNow)) }
} else {
  let n = Int(((T1 - T0) * FPS).rounded()); let writer = DispatchQueue(label: "w"); let sem = DispatchSemaphore(value: 6); let out = FileHandle.standardOutput
  let start = Date()
  for i in 0..<n {
    let t = T0 + Float(i) / FPS
    let px = frame(t); sem.wait(); writer.async { out.write(Data(px)); sem.signal() }
    if i % 60 == 0 { log_(String(format: "frame %d/%d t=%.2f  %.1f fps", i, n, t, Double(i + 1) / -start.timeIntervalSinceNow)) }
  }
  writer.sync {}
  log_(String(format: "done %d frames in %.0fs", n, -start.timeIntervalSinceNow))
}
