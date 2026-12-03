// Hashes and noise. All deterministic, no textures.

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn pcg2(v: vec2u) -> u32 { return pcg(v.x ^ pcg(v.y)); }
fn pcg3(v: vec3u) -> u32 { return pcg(v.x ^ pcg(v.y ^ pcg(v.z))); }
fn u01(h: u32) -> f32 { return f32(h >> 8u) * (1.0 / 16777216.0); }

fn hash21(p: vec2f) -> f32 { return u01(pcg2(bitcast<vec2u>(vec2i(floor(p))))); }
fn hash22(p: vec2f) -> vec2f {
  let h = pcg2(bitcast<vec2u>(vec2i(floor(p))));
  return vec2f(u01(h), u01(pcg(h)));
}
fn hash31(p: vec3f) -> f32 { return u01(pcg3(bitcast<vec3u>(vec3i(floor(p))))); }

// Interleaved gradient noise (Jimenez 2014) for dithering.
fn ign(p: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

// Gradient noise 2D, range ~[-1, 1].
fn grad2(ip: vec2f, f: vec2f) -> f32 {
  let h = hash21(ip) * 6.2831853;
  return dot(vec2f(cos(h), sin(h)), f);
}
fn gnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = grad2(i, f);
  let b = grad2(i + vec2f(1.0, 0.0), f - vec2f(1.0, 0.0));
  let c = grad2(i + vec2f(0.0, 1.0), f - vec2f(0.0, 1.0));
  let d = grad2(i + vec2f(1.0, 1.0), f - vec2f(1.0, 1.0));
  return 1.4142 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn fbm(p: vec2f, oct: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < oct; i++) {
    s += a * gnoise(q);
    q = mat2x2f(1.6, 1.2, -1.2, 1.6) * q + vec2f(17.3, -9.1);
    a *= 0.5;
  }
  return s;
}
// Value noise 3D in [0,1] (for animated fields).
fn vnoise3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash31(i);
  let n100 = hash31(i + vec3f(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3f(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3f(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3f(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3f(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3f(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3f(1.0, 1.0, 1.0));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y), mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}

// Periodic gradient noise: lattice wraps every `period` cells (integer), so a
// texture built from it tiles. fbmP doubles frequency per octave (no rotation)
// to stay periodic.
fn grad2p(ip: vec2f, f: vec2f, period: vec2f) -> f32 {
  let w = ip - period * floor(ip / period);
  let h = hash21(w) * 6.2831853;
  return dot(vec2f(cos(h), sin(h)), f);
}
fn gnoiseP(p: vec2f, period: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = grad2p(i, f, period);
  let b = grad2p(i + vec2f(1.0, 0.0), f - vec2f(1.0, 0.0), period);
  let c = grad2p(i + vec2f(0.0, 1.0), f - vec2f(0.0, 1.0), period);
  let d = grad2p(i + vec2f(1.0, 1.0), f - vec2f(1.0, 1.0), period);
  return 1.4142 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn fbmP(p: vec2f, period: vec2f, oct: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  var per = period;
  for (var i = 0; i < oct; i++) {
    // integer lattice offsets decorrelate octaves without breaking the period
    s += a * gnoiseP(q + vec2f(f32(i) * 17.0, f32(i) * 31.0), per);
    q = q * 2.0;
    per = per * 2.0;
    a *= 0.5;
  }
  return s;
}
