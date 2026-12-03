// Color transforms.

fn srgb_to_linear1(c: f32) -> f32 {
  return select(pow((c + 0.055) / 1.055, 2.4), c / 12.92, c <= 0.04045);
}
fn linear_to_srgb1(c: f32) -> f32 {
  return select(1.055 * pow(c, 1.0 / 2.4) - 0.055, c * 12.92, c <= 0.0031308);
}
fn srgb_to_linear(c: vec3f) -> vec3f {
  return vec3f(srgb_to_linear1(c.r), srgb_to_linear1(c.g), srgb_to_linear1(c.b));
}
fn linear_to_srgb(c: vec3f) -> vec3f {
  return vec3f(linear_to_srgb1(c.r), linear_to_srgb1(c.g), linear_to_srgb1(c.b));
}
fn luma(c: vec3f) -> f32 {
  return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}
// hex like 0xF2EDE3 (sRGB) -> linear
fn hex_lin(h: u32) -> vec3f {
  let c = vec3f(f32((h >> 16u) & 255u), f32((h >> 8u) & 255u), f32(h & 255u)) / 255.0;
  return srgb_to_linear(c);
}
