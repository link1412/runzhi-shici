// 山: the outline (勾), then the world's layer as the painting takes it (films/busuanzi-yongmei/src/shan.ts). Where a nearer form
// stands against something farther — a ridge against the mist behind it, a pillar against the sky — the painter
// draws its edge: a line on the near form's side of it, its weight pressed and lifted along it (the line's weight
// from shan.wgsl, fixed on the surface, so the line does not crawl as the camera moves), finer and paler far off,
// broken where the brush runs dry, and the mist taking it as it takes the rest.
// Out: the layer for painting.wgsl, eight halves in one texture (the painting binds as many textures as the mini's
// GPU allows, less one): 墨 coarse, 墨 fine; 花青, 赭石; 胭脂 over 蛤粉, 蛤粉; how much of what lies behind it is
// hidden, its depth (m along the view: the cards nearer than it come before it).

struct U {
  res: vec4f,    // width, height (px); the line's width (px at this size); its ink
  look: vec4f,   // unused × 4
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var inA: texture_2d<f32>;
@group(0) @binding(2) var inB: texture_2d<f32>;
@group(0) @binding(3) var inD: texture_2d<f32>;
@group(0) @binding(4) var outW: texture_storage_2d<rgba32uint, write>;

fn depthAt(q: vec2i) -> f32 {
  let mx = vec2i(i32(u.res.x) - 1, i32(u.res.y) - 1);
  return textureLoad(inD, clamp(q, vec2i(0), mx), 0).r;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (f32(gid.x) >= u.res.x || f32(gid.y) >= u.res.y) { return; }
  let q = vec2i(gid.xy);
  let A = textureLoad(inA, q, 0);
  let B = textureLoad(inB, q, 0);
  let D = textureLoad(inD, q, 0);
  let d0 = D.r;
  var line = 0.0;
  if (d0 < 59000.0) {
    // its weight here: pressed and lifted along the edge (B.w: noise on the surface), lighter far off
    let wgt = B.w;
    let far = 1.0 - 0.65 * smoothstep(800.0, 12000.0, d0);
    let r = u.res.z * far * (0.45 + 1.1 * wgt);
    // the brush lifts off now and then (the line breaks)
    let lift = smoothstep(0.12, 0.3, wgt);
    // what is farther round it, within the line's width: the more and the farther, the surer the edge
    var e = 0.0;
    for (var k = 0; k < 12; k++) {
      let a = f32(k) * 0.5235988;
      for (var s = 1; s <= 2; s++) {
        let o = vec2f(cos(a), sin(a)) * r * f32(s) * 0.5;
        let dk = depthAt(q + vec2i(round(o)));
        let gap = (dk - d0) / max(d0, 1.0);
        e = max(e, smoothstep(0.03, 0.12, gap) * (1.0 - 0.35 * f32(s - 1)));
      }
    }
    line = u.res.w * e * lift * far * D.g;
  }
  textureStore(outW, q, vec4u(pack2x16float(vec2f(A.x + line, A.y + 0.25 * line)), pack2x16float(A.zw),
    pack2x16float(B.xy), pack2x16float(vec2f(B.z, min(d0, 65000.0)))));
}
