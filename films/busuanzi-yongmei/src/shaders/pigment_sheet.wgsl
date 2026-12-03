// A small sheet painted in pigments (films/busuanzi-yongmei/docs/brush/DESIGN.md B8: 撞粉一瓣, the 消寒图's petals), seen from above:
// the procedural xuan (media/paper.ts) lit by the paper light (media/paper-light.ts), and on it what the pigment
// medium left (media/pigment.ts) — in 16 bands, as the colour pipeline paints (packages/engine/src/pigments/km.ts): a layer on
// the face (particles and the dye they took up, gathered in the paper's hollows) over the mat (fibres, the dyes
// bound in it, as deep as they went: from the face down to twice their mean depth, bare fibre below) over the
// backing. Bands to XYZ under D65 to linear sRGB, then the key light, the fill, the fibres' sheen, the face's
// own reflection (as paper_lab.wgsl INK_DEPTH) and glints off standing water.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"
#include "vision/unmix.wgsl"

struct SU {
  res: vec2f, field: f32, exposure: f32,        // px; the frame's width (mm); exposure
  center: vec2f, simMin: vec2f,                  // the frame's centre, the sim's min corner (mm)
  simSize: vec2f, texel: vec2f,                  // the sim's size (mm); the paper texture's texel (uv)
  roiMin: vec2f, roiSize: vec2f,                 // the paper texture's window (mm)
  keyDir: vec3f, keyI: f32,
  keyCol: vec3f, fillI: f32,
  diffuse: vec4f,                                // weights of E, E1, E2 and the shadow lift
  hScale: f32, hCap: f32, sheen: f32, view: f32, // relief scale and cap (mm); fibre sheen; debug view
  pig: vec4f,                                    // per channel its pigment (PALETTE index; < 0: none)
  gran: vec4f,                                   // per channel how it gathers in the hollows
  outline: vec4f,                                // the outline's stand-in: width (mm), coats of 墨, on, 0
  capRef: f32, backing: f32, waterMm: f32, simW: f32,  // water a coat is counted against; the backing; mm per water unit; sim cells across
};
@group(0) @binding(0) var<uniform> u: SU;
@group(0) @binding(1) var<uniform> cst: array<vec4f, CST_N4>;
@group(0) @binding(2) var paperA: texture_2d<f32>;
@group(0) @binding(3) var paperB: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
@group(0) @binding(5) var lightE: texture_2d<f32>;
@group(0) @binding(6) var lightE1: texture_2d<f32>;
@group(0) @binding(7) var lightE2: texture_2d<f32>;
@group(0) @binding(8) var inkOut: texture_2d<f32>;    // the ink sim's: wetness, coarse, fine, water mark
@group(0) @binding(9) var waterTex: texture_2d<f32>;  // the ink sim's standing water: height (water units), …
@group(0) @binding(10) var pigFace: texture_2d<f32>;
@group(0) @binding(11) var pigMat: texture_2d<f32>;
@group(0) @binding(12) var pigMatZ: texture_2d<f32>;
@group(0) @binding(13) var sampC: sampler;
@group(0) @binding(14) var<storage, read> edge: array<f32>;   // the sheet's outline: signed distance (mm) per sim cell
@group(0) @binding(15) var<storage, read> lutW: array<u32>;   // (unmix.wgsl's; unused here)

const SKIN = 0.1;          // the thinnest a pool of dye lies (share of the thickness), as paper_lab INK_SKIN
const FACE_A = 0.5;        // the face's roughness and the scale of its own reflection, as paper_lab INK_FACE_*
const FACE_K = 0.75;

fn uvOf(p: vec2f) -> vec2f { return (p - u.roiMin) / u.roiSize; }
fn surfH(p: vec2f, lod: f32) -> f32 {
  let h = textureSampleLevel(paperA, samp, uvOf(p), lod).g * u.hScale;
  return u.hCap * (1.0 - exp(-h / u.hCap));
}

// the outline's signed distance at p (bilinear over the sim's cells)
fn edgeAt(p: vec2f) -> f32 {
  let W = i32(u.simW);
  let H = i32(f32(W) * u.simSize.y / u.simSize.x + 0.5);
  let q = (p - u.simMin) / u.simSize * vec2f(f32(W), f32(H)) - 0.5;
  let i0 = vec2i(floor(q));
  let f = q - floor(q);
  let hi = vec2i(W - 1, H - 1);
  let a = clamp(i0, vec2i(0), hi);
  let b = clamp(i0 + vec2i(1, 1), vec2i(0), hi);
  let e00 = edge[a.y * W + a.x];
  let e10 = edge[a.y * W + b.x];
  let e01 = edge[b.y * W + a.x];
  let e11 = edge[b.y * W + b.x];
  return mix(mix(e00, e10, f.x), mix(e01, e11, f.x), f.y);
}

fn chanK(c: u32, i: u32) -> f32 { return C(O_K + u32(u.pig[c]) * NB + i); }
fn chanS(c: u32, i: u32) -> f32 { return C(O_S + u32(u.pig[c]) * NB + i); }

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let pix = in.pos.xy;
  let pixMm = u.field / u.res.x;
  let p = u.center + vec2f(pix.x - 0.5 * u.res.x, 0.5 * u.res.y - pix.y) * pixMm;
  let texMm = u.roiSize.x * u.texel.x;
  let lod = max(0.0, log2(pixMm / texMm));
  let uv = uvOf(p);
  let A = textureSampleLevel(paperA, samp, uv, lod);
  let B = textureSampleLevel(paperB, samp, uv, lod);
  let Ab = textureSampleLevel(paperA, samp, uv, lod + 2.0);
  let mass = max(mix(A.r, Ab.r, 0.5), 0.5);
  // ink and dye sit more on the denser fibres, and on the top ones (paper_lab's onFiber)
  let fibN = A.r / max(Ab.r, 0.5);
  let top = 1.0 - exp(-1.5 * A.a);
  let onMat = 0.75 * pow(max(fibN, 0.0), 1.6) * (0.55 + 0.45 * top) + 0.25;
  // the relief: its normal, and the hollows the face's particles gather in
  let e = max(texMm * exp2(lod), 0.5 * texMm);
  let hx = surfH(p + vec2f(e, 0.0), lod) - surfH(p - vec2f(e, 0.0), lod);
  let hy = surfH(p + vec2f(0.0, e), lod) - surfH(p - vec2f(0.0, e), lod);
  let n = normalize(vec3f(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
  let hollow = (textureSampleLevel(paperA, samp, uv, lod + 3.0).g - A.g) * u.hScale / max(u.hCap, 1e-4);

  // what the sims left here
  let suv = (p - u.simMin) / u.simSize;
  var face = vec4f(0.0);
  var mat = vec4f(0.0);
  var matZ = vec4f(0.0);
  var wet = 0.0;
  var standing = 0.0;
  var wn = vec3f(0.0, 0.0, 1.0);
  if (all(suv >= vec2f(0.0)) && all(suv <= vec2f(1.0))) {
    face = max(textureSampleLevel(pigFace, sampC, suv, 0.0), vec4f(0.0));
    mat = max(textureSampleLevel(pigMat, sampC, suv, 0.0), vec4f(0.0));
    matZ = max(textureSampleLevel(pigMatZ, sampC, suv, 0.0), vec4f(0.0));
    wet = clamp(textureSampleLevel(inkOut, sampC, suv, 0.0).r, 0.0, 1.0);
    let cell = u.simSize / vec2f(textureDimensions(waterTex));
    let w0 = textureSampleLevel(waterTex, sampC, suv, 0.0).r * u.waterMm;
    standing = smoothstep(0.1 * u.hCap, 0.3 * u.hCap, w0);
    let wx = textureSampleLevel(waterTex, sampC, suv + vec2f(1.0, 0.0) / vec2f(textureDimensions(waterTex)), 0.0).r
           - textureSampleLevel(waterTex, sampC, suv - vec2f(1.0, 0.0) / vec2f(textureDimensions(waterTex)), 0.0).r;
    let wy = textureSampleLevel(waterTex, sampC, suv + vec2f(0.0, 1.0) / vec2f(textureDimensions(waterTex)), 0.0).r
           - textureSampleLevel(waterTex, sampC, suv - vec2f(0.0, 1.0) / vec2f(textureDimensions(waterTex)), 0.0).r;
    wn = normalize(vec3f(-wx * u.waterMm / (2.0 * cell.x), -wy * u.waterMm / (2.0 * cell.y), 1.0));
  }
  // coats: the face's particles gathered in the hollows, the mat's dyes on the fibres
  var gf = vec4f(0.0);
  var gm = vec4f(0.0);
  for (var c = 0u; c < 4u; c++) {
    if (u.pig[c] < 0.0) { continue; }
    // (a ridge keeps some of a fine one — the particles lie in the fibres' mesh, not only between — and none of a
    // coarse one: granulation)
    gf[c] = face[c] / u.capRef * clamp(1.0 + u.gran[c] * 3.0 * hollow, 0.35 * (1.0 - u.gran[c]), 3.0);
    gm[c] = mat[c] / u.capRef * onMat;
  }
  let mSum = mat.x + mat.y + mat.z + mat.w;
  let d = clamp(2.0 * (matZ.x + matZ.y + matZ.z + matZ.w) / max(mSum, 1e-6), SKIN, 1.0);
  // the outline drawn round the sheet (a stand-in for the painter's 圈, in 墨: index 0)
  var inkC = 0.0;
  if (u.outline.z > 0.5) {
    let ed = abs(edgeAt(p) + 0.5 * u.outline.x);
    inkC = u.outline.y * (1.0 - smoothstep(0.35 * u.outline.x, 0.5 * u.outline.x + pixMm, ed)) * onMat;
  }

  if (u.view > 0.5) {
    var v = vec3f(0.0);
    if (u.view < 1.5) { v = vec3f(0.3 * (gf.x + gf.y + gf.z + gf.w)); }
    else if (u.view < 2.5) { v = vec3f(0.5 * (gm.x + gm.y + gm.z + gm.w)); }
    else if (u.view < 3.5) { v = vec3f(select(0.85, 1.0 - d, mSum > 0.01)); }
    else { v = vec3f(wet, standing, 0.0); }
    return vec4f(srgb_to_linear(clamp(v, vec3f(0.0), vec3f(1.0))), 1.0);
  }

  // 16 bands: [face] over [mat: dyed top share d | bare fibre] over the backing
  let PS = C(O_SHEET);
  let Sw = PS * (1.0 - 0.75 * wet);                 // water in the pores cuts the fibres' scattering
  let Rg = u.backing * (1.0 - 0.35 * wet);
  var xyz = vec3f(0.0);
  var wY = 0.0;
  for (var i = 0u; i < NB; i++) {
    let Kp = C(O_PKS + i) * PS;
    var kM = inkC * C(O_K + i);
    var sM = inkC * C(O_S + i);
    var kF = 0.0;
    var sF = 0.0;
    for (var c = 0u; c < 4u; c++) {
      if (u.pig[c] < 0.0) { continue; }
      kM += gm[c] * chanK(c, i);
      sM += gm[c] * chanS(c, i);
      kF += gf[c] * chanK(c, i);
      sF += gf[c] * chanS(c, i);
    }
    let s1 = kmSlab(Kp * d * mass + kM, Sw * d * mass + sM);
    let s2 = kmSlab(Kp * (1.0 - d) * mass, Sw * (1.0 - d) * mass);
    var R = over(s1.x, s1.y, over(s2.x, s2.y, Rg));
    if (kF + sF > 0.0) {
      let f = kmSlab(kF, sF);
      R = over(f.x, f.y, R);
    }
    let W = vec3f(C(O_WX + i), C(O_WY + i), C(O_WZ + i));
    xyz += R * W;
    wY += W.y;
  }
  let Rd = max(xyzToLinearSrgb(xyz / wY), vec3f(0.0));
  let cover = 1.0 - exp(-(gf.x + gf.y + gf.z + gf.w));   // how much of the fibres the face's particles hide

  // light: as paper_lab.wgsl shadePaper
  let L = normalize(u.keyDir);
  let V = vec3f(0.0, 0.0, 1.0);
  let e0 = textureSampleLevel(lightE, samp, uv, lod);
  let e1 = textureSampleLevel(lightE1, samp, uv, max(lod - 1.0, 0.0));
  let e2 = textureSampleLevel(lightE2, samp, uv, max(lod - 3.0, 0.0));
  var eKey = u.diffuse.x * e0.r + u.diffuse.y * e1.r + u.diffuse.z * e2.r;
  eKey = mix(eKey, max(L.z, 0.0), u.diffuse.w * (1.0 - smoothstep(0.0, 0.3, eKey)));
  let E = u.keyI * u.keyCol;
  let ang = 0.5 * atan2(B.g, B.r);
  var T = vec3f(cos(ang), sin(ang), 0.0);
  T = normalize(T - n * dot(T, n));
  let tl = dot(T, L);
  let tv = dot(T, V);
  let kk = max(0.0, sqrt(max(0.0, 1.0 - tl * tl)) * sqrt(max(0.0, 1.0 - tv * tv)) - tl * tv);
  let fres = 0.044 + 0.956 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  let spec = u.sheen * fres * pow(kk, 40.0) * B.b * (1.0 - exp(-2.0 * A.a)) * e0.r * (1.0 - cover) * (1.0 - standing);
  let ao = mix(1.0, e1.g, 0.8);
  let fill = u.fillI * ao * (0.6 + 0.4 * n.z);
  var col = Rd * (E * eKey + vec3f(fill)) + E * spec;
  // the face's own reflection (paper_lab INK_DEPTH)
  {
    let H = normalize(L + V);
    let nh = max(dot(n, H), 0.0);
    let a2 = FACE_A * FACE_A;
    let D = a2 / (3.14159265 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    let F = 0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    let fr = FACE_K * min(3.14159265 * D * F / (4.0 * max(dot(n, L), 0.1) * max(dot(n, V), 0.1)), 0.2);
    col += (fr * E * eKey + 0.04 * vec3f(fill)) * (1.0 - standing);
  }
  // standing water: a smooth surface, the key's glint off it
  if (standing > 0.0) {
    let H = normalize(L + V);
    let nh = max(dot(wn, H), 0.0);
    let a2 = 0.08 * 0.08;
    let D = a2 / (3.14159265 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    let F = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    col += standing * min(3.14159265 * D * F / (4.0 * max(dot(wn, L), 0.1)), 4.0) * E * max(L.z, 0.0) * 0.5;
  }
  return vec4f(col * u.exposure, 1.0);
}
