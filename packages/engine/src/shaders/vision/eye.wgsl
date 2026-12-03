// The eye per pixel (packages/engine/src/vision/eye.ts perceive(), films/busuanzi-yongmei/docs/vision/DESIGN.md §3): a stimulus (X, Y, Z in cd m⁻²,
// V scotopic cd m⁻²) → the percept's CIELAB (white discounted, for the painter) and linear sRGB (for the eye panel).
// Everything per frame that does not depend on the pixel comes from the CPU (eyeFrame) in EyeF.
// Needs defines LMAX MMAX SMAX D65W_X D65W_Y D65W_Z CHROMA_FLOOR.

struct EyeF {
  e0: vec4f, // pupil area (mm²), α1, α2 (× readiness), CIE 191 m
  e1: vec4f, // the white's rod-intruded L′ M′ S′ (Td), its mesopic luminance (cd m⁻²)
  e2: vec4f, // the white's Y, V; degree of adaptation D; display gain (brightness × transient)
  e3: vec4f, // chroma gain of the adapting level; rod readiness; night-blue a*, b* per 100 L*
};

const LAB_E: f32 = 0.008856451679; // (6/29)³
fn labF(t: f32) -> f32 { return select(t / 0.12841855 + 0.137931034, pow(max(t, 0.0), 1.0 / 3.0), t > LAB_E); }
fn labFi(f: f32) -> f32 { return select(0.12841855 * (f - 0.137931034), f * f * f, f > 0.206896552); }

fn xyzToLab(c: vec3f, w: vec3f) -> vec3f {
  let x = labF(c.x / w.x);
  let y = labF(c.y / w.y);
  let z = labF(c.z / w.z);
  return vec3f(116.0 * y - 16.0, 500.0 * (x - y), 200.0 * (y - z));
}
fn labToXyz(l: vec3f, w: vec3f) -> vec3f {
  let fy = (l.x + 16.0) / 116.0;
  return vec3f(w.x * labFi(fy + l.y / 500.0), w.y * labFi(fy), w.z * labFi(fy - l.z / 200.0));
}
fn xyzToLinearSrgb(c: vec3f) -> vec3f {
  return vec3f(
    3.2404542 * c.x - 1.5371385 * c.y - 0.4985314 * c.z,
    -0.969266 * c.x + 1.8760108 * c.y + 0.041556 * c.z,
    0.0556434 * c.x - 0.2040259 * c.y + 1.0572252 * c.z,
  );
}
// Smith–Pokorny from CIE 1931 (L + M = Y, S = Z)
fn lmsOf(c: vec3f) -> vec3f {
  return vec3f(0.15514 * c.x + 0.54312 * c.y - 0.03286 * c.z, -0.15514 * c.x + 0.45684 * c.y + 0.03286 * c.z, c.z);
}
fn lmsToXyz(c: vec3f) -> vec3f {
  return vec3f(2.94481291 * c.x - 3.50097799 * c.y + 0.21180869 * c.z, 1.00004 * (c.x + c.y), c.z);
}
fn d65White() -> vec3f { return vec3f(D65W_X, D65W_Y, D65W_Z); }

const V0: f32 = 0.402001177; // 683 / 1699
fn mesopicLum(Lp: f32, Ls: f32, m: f32) -> f32 { return (m * Lp + (1.0 - m) * Ls * V0) / (m + (1.0 - m) * V0); }

fn intrude(st: vec4f, E: EyeF) -> vec3f {
  let c = lmsOf(st.xyz);
  let R = st.w * E.e0.x;
  return vec3f(c.x * E.e0.x + E.e0.y * R / LMAX, c.y * E.e0.x + E.e0.y * R / MMAX, c.z * E.e0.x + E.e0.z * R / SMAX);
}

fn labOfRatios(r: vec3f) -> vec3f {
  let w = lmsOf(d65White());
  return xyzToLab(lmsToXyz(r * w), d65White());
}

struct Percept { lab: vec3f, eye: vec3f, gain: f32, rod: f32, };

fn perceive(st: vec4f, E: EyeF) -> Percept {
  let q = intrude(st, E);
  let W = E.e1.xyz;
  let m = E.e0.w;
  let Lstar = 116.0 * labF(max(mesopicLum(st.y, st.w, m), 0.0) / max(E.e1.w, 1e-12)) - 16.0;
  let tdPx = st.y * E.e0.x;
  let coneSeen = tdPx * tdPx / (tdPx * tdPx + CHROMA_FLOOR * CHROMA_FLOOR);
  let gain = E.e3.x * coneSeen;
  var ratio = 1.0;
  if (st.y > 0.0) { ratio = (st.w / E.e2.y) / (st.y / E.e2.x); }
  let rod = (1.0 - m) * (1.0 - coneSeen) * E.e3.y * clamp((ratio - 1.0) / 0.5, 0.0, 1.0);
  let nb = rod * Lstar / 100.0;
  // complete adaptation (the painter)
  let eq = labOfRatios(q / W);
  var k = 0.0;
  if (eq.x > 0.5) { k = Lstar / eq.x * gain; }
  var o: Percept;
  o.lab = vec3f(Lstar, eq.y * k + nb * E.e3.z, eq.z * k + nb * E.e3.w);
  // the eye: degree D, the rest keeps the white's own tint against D65
  let wd = lmsOf(d65White());
  let wl = (W.x + W.y) / (wd.x + wd.y);
  let D = E.e2.z;
  let eq2 = labOfRatios(D * (q / W) + (1.0 - D) * (q / (wl * wd)));
  var k2 = 0.0;
  if (eq2.x > 0.5) { k2 = Lstar / eq2.x * gain; }
  let eyeLab = vec3f(Lstar, eq2.y * k2 + nb * E.e3.z, eq2.z * k2 + nb * E.e3.w);
  o.eye = xyzToLinearSrgb(labToXyz(eyeLab, d65White()) * E.e2.w);
  o.gain = gain;
  o.rod = rod;
  return o;
}
