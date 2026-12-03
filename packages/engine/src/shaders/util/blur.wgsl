// Separable Gaussian blur (one axis per dispatch), float textures.
// Reads level 0 of `src` (bind a single-mip view), writes `dst` of the same size.
struct BU {
  dir: vec2f, sigma: f32, wrap: f32,
};
@group(0) @binding(0) var<uniform> B: BU;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;

fn addr(q: vec2i, sz: vec2i) -> vec2i {
  if (B.wrap > 0.5) { return (q % sz + sz) % sz; }
  return clamp(q, vec2i(0), sz - 1);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = vec2i(textureDimensions(src));
  let ip = vec2i(id.xy);
  if (ip.x >= sz.x || ip.y >= sz.y) { return; }
  let r = i32(ceil(3.0 * B.sigma));
  let d = vec2i(B.dir);
  var acc = vec4f(0.0);
  var wsum = 0.0;
  for (var k = -r; k <= r; k++) {
    let w = exp(-f32(k * k) / (2.0 * B.sigma * B.sigma));
    acc += textureLoad(src, addr(ip + d * k, sz), 0) * w;
    wsum += w;
  }
  textureStore(dst, ip, acc / wsum);
}
