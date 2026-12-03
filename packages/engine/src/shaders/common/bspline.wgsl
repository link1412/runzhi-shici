// Cubic B-spline filtering from four bilinear taps (Sigg & Hadwiger 2005): C² smooth, so a surface
// rebuilt from a coarse grid (a bead's height field) refracts and reflects without cell facets.
// `s` must be a linear, clamp-to-edge sampler.
fn bspline(t: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(t));
  let st = uv * dims - 0.5;
  let i = floor(st);
  let f = st - i;
  let f2 = f * f; let f3 = f2 * f;
  let w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  let w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  let w3 = f3 / 6.0;
  let g0 = w0 + w1; let g1 = w2 + w3;
  let h0 = (i - 1.0 + w1 / g0 + 0.5) / dims;
  let h1 = (i + 1.0 + w3 / g1 + 0.5) / dims;
  let a = textureSampleLevel(t, s, vec2f(h0.x, h0.y), 0.0);
  let b = textureSampleLevel(t, s, vec2f(h1.x, h0.y), 0.0);
  let c = textureSampleLevel(t, s, vec2f(h0.x, h1.y), 0.0);
  let d = textureSampleLevel(t, s, vec2f(h1.x, h1.y), 0.0);
  return g0.y * (g0.x * a + g1.x * b) + g1.y * (g0.x * c + g1.x * d);
}

fn fresnelSchlick(cosI: f32, n: f32) -> f32 {
  let r0 = (n - 1.0) / (n + 1.0);
  let f0 = r0 * r0;
  return f0 + (1.0 - f0) * pow(1.0 - clamp(cosI, 0.0, 1.0), 5.0);
}
