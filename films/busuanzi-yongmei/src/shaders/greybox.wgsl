// 卜算子·咏梅: the 3-D greybox (films/busuanzi-yongmei/src/greybox.ts). The world of films/busuanzi-yongmei/src/world.ts ray-marched as
// distance fields: the cliff with its fall (water → ice → water), the gorge, the stream and the pool, the broken
// bridge, Lu You's plum and the plum on the top with its 81 消寒 petals. Lit by the sun and the full moon where the
// sky clock puts them, seen through an eye that adapts and loses colour at night, then the overlay (HUD, maps,
// weather) on top.
#include "common/fullscreen.wgsl"
#include "common/color.wgsl"
#include "common/noise.wgsl"

struct U {
  camPos: vec4f,  // w: tan(fov/2)
  camF: vec4f,    // w: aspect
  camR: vec4f,    // w: film time
  camU: vec4f,    // w: radians per pixel
  sunDir: vec4f,  // w: sun beam (exposed)
  moonDir: vec4f, // w: moon beam (exposed)
  sunRGB: vec4f,  // w: sun altitude (°)
  moonRGB: vec4f, // w: moon altitude (°)
  skyRGB: vec4f,  // w: chroma (0 rods … 1 cones)
  skyTop: vec4f,  // w: haze (1/m)
  skyHor: vec4f,  // w: sky light (exposed, horizontal)
  glow: vec4f,    // w: clouds
  world: vec4f,   // ice, snow cover, snow on the plum, light (the sun's edge on the cliff, cliff heights from the top)
  world2: vec4f,  // bloom (山花), sag of the plum's tip (m), sway (m), moon disc visibility
  tree0: vec4f,   // bounding sphere
  tree1: vec4f,
  trees: vec4f,   // first cluster, count (tree 0), first, count (tree 1)
  root0: vec4f,   // the plum's root; w: days
  lean0: vec4f,   // the plum's lean (horizontal unit)
  res: vec4f,     // width, height, jitter
  bridge: vec4f,  // the bridge's middle (it spans along x)
  misc: vec4f,    // rain, overcast (not read yet: for wet stone), mist (1/m at the floor), mist scale height (m)
};

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> caps: array<vec4f>;
@group(0) @binding(2) var<storage, read> discs: array<vec4f>;
@group(0) @binding(3) var<storage, read> clus: array<vec4f>;
@group(0) @binding(4) var<storage, read> dye: array<f32>;
@group(0) @binding(5) var overlayTex: texture_2d<f32>;
@group(0) @binding(6) var samp: sampler;

const CLIFF_H = 333.0;
const PI = 3.14159265;
const M_ROCK = 1.0;
const M_ICE = 3.0;
const M_WATER = 4.0;
const M_BRIDGE = 5.0;
const M_WOOD = 6.0;
const M_FLOWER = 7.0;
const M_PETAL = 8.0;
const M_BUD = 9.0;
const M_LYWOOD = 10.0;
const M_LYFLOWER = 11.0;

// ------------------------------------------------------------------------------------------- the terrain (world.ts)

fn streamX(z: f32) -> f32 { return -50.0 * sin(z * PI / 240.0) + 18.0 * (sin(z * 0.0057 + 1.0) - sin(1.0)); }
fn faceZs(x: f32) -> f32 { return -16.0 * exp(-x * x / 392.0) + 0.0025 * x * x; }
fn topYs(x: f32, z: f32) -> f32 {
  return CLIFF_H - 0.24 * max(z, 0.0) - 5.0 * exp(-x * x / 12.5) + (55.0 + 40.0 * smoothstep(30.0, -30.0, x)) * smoothstep(40.0, 150.0, abs(x))
    + 330.0 * smoothstep(-300.0, -2600.0, z) * smoothstep(150.0, -700.0, x);
}
fn wallXs(y: f32, z: f32) -> f32 { return 170.0 + 0.16 * max(z, 0.0) + 0.22 * y; }
fn wallTops(z: f32) -> f32 { return CLIFF_H - 60.0 - 0.22 * max(z, 0.0); }
fn floorYs(x: f32, z: f32) -> f32 {
  let s = abs(x - streamX(z));
  return -0.02 * z - 1.6 * (1.0 - smoothstep(2.0, 6.0, s)) + 0.08 * max(s - 6.0, 0.0)
    - 3.5 * (1.0 - smoothstep(18.0, 32.0, length(vec2f(x, z - 18.0))))
    + 14.0 * (1.0 - smoothstep(0.0, 45.0, z - faceZs(x))) * smoothstep(14.0, 40.0, abs(x));
}
fn waterY(z: f32) -> f32 { return -0.6 - 0.02 * z; }

// only the stream's channel and the pool hold water: hollows in the floor elsewhere stay dry
fn waterSdf(p: vec3f) -> f32 {
  let ch = (abs(p.x - streamX(p.z)) - 7.0) * 0.8;
  let pool = length(vec2f(p.x, p.z - 18.0)) - 30.0;
  return max(p.y - waterY(p.z), min(ch, pool));
}

// the noise is calmed where things stand: the plum's crack, the bridge, Lu You's plum
fn calm(p: vec3f) -> f32 {
  let a = smoothstep(4.0, 30.0, length(p - u.root0.xyz));
  let b = smoothstep(10.0, 40.0, length(p.xz - u.bridge.xz));
  return a * b;
}

// x: the face's z, y: the top
fn cliffShape(p: vec3f, k: f32) -> vec2f {
  // vertical joints (stretched along y) and big bays
  let n = 24.0 * gnoise(vec2f(p.x * 0.0045, p.y * 0.002 + 1.0)) + 9.0 * gnoise(vec2f(p.x * 0.011, p.y * 0.006))
    + 3.5 * gnoise(vec2f(p.x * 0.045, p.y * 0.012 + 7.0)) + 1.2 * gnoise(vec2f(p.x * 0.16, p.y * 0.03 + 3.0));
  let fz = faceZs(p.x) + n * k * smoothstep(0.0, 26.0, abs(p.x));
  let ty = topYs(p.x, p.z) + k * (6.0 * fbm(p.xz * 0.008, 3) + 60.0 * fbm(p.xz * 0.0012 + 3.0, 3) * smoothstep(-150.0, -900.0, p.z)
    + 60.0 * smoothstep(40.0, 150.0, abs(p.x)) * fbm(p.xz * 0.008 + 9.0, 3));
  return vec2f(fz, ty);
}

fn terrain(p: vec3f, near: f32) -> f32 {
  let k = calm(p);
  let cs = cliffShape(p, k);
  let gx = 0.005 * p.x;
  let dCliff = max((p.z - cs.x) * inverseSqrt(1.0 + gx * gx + 0.35), (p.y - cs.y) * 0.75);
  let wn = 14.0 * gnoise(vec2f(p.y * 0.01, p.z * 0.006) + 11.0) + 4.0 * gnoise(vec2f(p.y * 0.04, p.z * 0.03));
  let dWall = max((wallXs(p.y, p.z) + wn - abs(p.x)) * 0.85, (p.y - wallTops(p.z) - 25.0 * fbm(vec2f(p.z * 0.004, sign(p.x)), 2)) * 0.75);
  let fl = floorYs(p.x, p.z) + k * (1.6 * gnoise(p.xz * 0.02) + 0.5 * gnoise(p.xz * 0.09));
  let dFloor = (p.y - fl) * 0.8;
  var d = min(min(dCliff, dWall), dFloor);
  // rock at arm's length (the push passes the edge; the plum's crack)
  if (near > 0.0) {
    d += near * (0.35 * (vnoise3(p * 0.9) - 0.5) + 0.1 * (vnoise3(p * 3.7) - 0.5));
  }
  return d;
}

// ------------------------------------------------------------------------------------------- the fall and the bridge

// ice at height y: frozen by the ice param, thawed again where the morning light has passed
fn litBelow(y: f32) -> f32 {
  let edge = CLIFF_H * (1.0 - u.world.w);
  return smoothstep(edge - 4.0, edge + 4.0, y) * step(0.0, u.world.w);
}
fn iceAt(y: f32) -> f32 { return u.world.x * (1.0 - litBelow(y)); }

// the fall: a ribbon of water; frozen, a curtain of columns hanging from the lip, narrow there and spreading down,
// built up into a cone of ice at the foot
fn fall(p: vec3f) -> f32 {
  let ic = iceAt(p.y);
  let below = 1.0 - clamp(p.y / (CLIFF_H - 5.0), 0.0, 1.0);
  let col = 0.5 + 0.5 * gnoise(vec2f(p.x * 0.4, p.y * 0.01 + 3.0));
  let w = mix(4.0, 3.5 + 10.0 * pow(below, 0.6) + 2.5 * col, ic);
  let th = mix(0.6, 0.8 + 3.2 * col * col + 10.0 * exp(-max(p.y, 0.0) / 18.0), ic);
  let d = max(max(abs(p.x) - w, p.z - faceZs(p.x) - th), max(p.y - (CLIFF_H - 5.0), -p.y - 3.0));
  return d * 0.6;
}

fn sdBox(p: vec3f, b: vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}

fn bridgeSdf(p: vec3f) -> f32 {
  let q = p - u.bridge.xyz;
  if (length(q) > 30.0) { return length(q) - 20.0; }
  let block = sdBox(q - vec3f(0.0, 1.5, 0.0), vec3f(5.4, 1.6, 1.0));
  let arch = length(q.xy - vec2f(0.0, -1.0)) - 3.3;
  var d = max(block, -arch);
  // the break: a jagged gap left of the middle
  let jag = 0.5 * gnoise(vec2f(q.y * 1.7, q.z * 2.3)) + 0.3 * gnoise(vec2f(q.y * 5.0, q.z * 4.0));
  d = max(d, -(sdBox(q - vec3f(-0.5, 2.2, 0.0), vec3f(0.8 + jag * 0.7, 2.6, 2.0))));
  return d;
}

// ------------------------------------------------------------------------------------------- the trees

fn sdCap(p: vec3f, a: vec3f, b: vec3f, ra: f32, rb: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

fn sdDisc(p: vec3f, c: vec3f, n: vec3f, r: f32, h: f32, rd: f32) -> f32 {
  let q = p - c;
  let y = dot(q, n);
  let x = length(q - n * y);
  let d = vec2f(x - r, abs(y) - h);
  return min(max(d.x, d.y), 0.0) + length(max(d, vec2f(0.0))) - rd;
}

struct Hit {
  d: f32,
  mat: f32,
  petal: f32,
};

fn mapTree(p: vec3f, first: u32, count: u32, best: f32) -> Hit {
  var h = Hit(best, 0.0, -1.0);
  for (var i = first; i < first + count; i++) {
    let cc = clus[2u * i];
    if (length(p - cc.xyz) - cc.w > h.d) { continue; }
    let rg = clus[2u * i + 1u];
    let c0 = u32(rg.x);
    for (var j = c0; j < c0 + u32(rg.y); j++) {
      let a = caps[3u * j];
      let b = caps[3u * j + 1u];
      let d = sdCap(p, a.xyz, b.xyz, a.w, b.w);
      if (d < h.d) { h = Hit(d, caps[3u * j + 2u].x, -1.0); }
    }
    let d0 = u32(rg.z);
    for (var j = d0; j < d0 + u32(rg.w); j++) {
      let c = discs[3u * j];
      let n = discs[3u * j + 1u];
      let m = discs[3u * j + 2u];
      let d = sdDisc(p, c.xyz, n.xyz, c.w, n.w, m.z);
      if (d < h.d) { h = Hit(d, m.x, m.y); }
    }
  }
  return h;
}

// the plum's branches bend like a cantilever: the tip sags under snow, springs on 俏, sways in the wind
fn bendPlum(p: vec3f) -> vec3f {
  let q = p - u.root0.xyz;
  let s = max(dot(q.xz, u.lean0.xz), 0.0) / 2.0;
  let side = vec3f(-u.lean0.z, 0.0, u.lean0.x);
  return p - vec3f(0.0, u.world2.y * s * s, 0.0) - side * (u.world2.z * s * s);
}

// ------------------------------------------------------------------------------------------- the scene

fn mapD(p: vec3f, near: f32) -> Hit {
  var h = Hit(terrain(p, near), M_ROCK, -1.0); // rock, ground and plateau: surface() tells them apart by place
  let dw = waterSdf(p);
  if (dw < h.d) { h = Hit(dw, M_WATER, -1.0); }
  let df = fall(p);
  if (df < h.d) { h = Hit(df, M_ICE, -1.0); }
  let db = bridgeSdf(p);
  if (db < h.d) { h = Hit(db, M_BRIDGE, -1.0); }
  let b0 = length(p - u.tree0.xyz) - u.tree0.w;
  if (b0 < h.d) {
    let t = mapTree(bendPlum(p), u32(u.trees.x), u32(u.trees.y), h.d / 0.9);
    if (t.d * 0.9 < h.d) { h = Hit(t.d * 0.9, t.mat, t.petal); }
  }
  let b1 = length(p - u.tree1.xyz) - u.tree1.w;
  if (b1 < h.d) {
    let t = mapTree(p, u32(u.trees.z), u32(u.trees.w), h.d);
    if (t.d < h.d) { h = t; }
  }
  return h;
}

fn nearOf(t: f32) -> f32 { return 1.0 - smoothstep(20.0, 60.0, t); }

fn normalAt(p: vec3f, t: f32) -> vec3f {
  let e = max(0.0004, t * u.camU.w * 0.5);
  let nr = nearOf(t);
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * mapD(p + k.xyy * e, nr).d + k.yyx * mapD(p + k.yyx * e, nr).d
    + k.yxy * mapD(p + k.yxy * e, nr).d + k.xxx * mapD(p + k.xxx * e, nr).d);
}

fn shadow(p: vec3f, l: vec3f, t0: f32) -> f32 {
  var res = 1.0;
  var t = t0;
  for (var i = 0; i < 64; i++) {
    let d = mapD(p + l * t, 0.0).d;
    res = min(res, 10.0 * d / t);
    if (res < 0.01) { return 0.0; }
    t += clamp(d * 0.9, t0 * 0.5, 120.0);
    if (t > 3000.0) { break; }
  }
  return clamp(res, 0.0, 1.0);
}

fn ao(p: vec3f, n: vec3f, s: f32) -> f32 {
  var o = 0.0;
  var w = 1.0;
  for (var i = 1; i <= 4; i++) {
    let h = s * f32(i);
    o += w * max(h - mapD(p + n * h, 0.0).d, 0.0) / h;
    w *= 0.6;
  }
  return clamp(1.0 - 0.5 * o, 0.0, 1.0);
}

// ------------------------------------------------------------------------------------------- the sky

fn skyCol(rd: vec3f, withDiscs: bool) -> vec3f {
  let h = rd.y;
  var c = mix(u.skyHor.rgb, u.skyTop.rgb, sqrt(clamp(h, 0.0, 1.0)));
  if (h < 0.0) { c = u.skyHor.rgb * 0.8; }
  // the twilight glow towards the sun, along the horizon
  let sh = normalize(vec3f(u.sunDir.x, 0.0, u.sunDir.z) + vec3f(1e-5));
  let rh = normalize(vec3f(rd.x, 0.0, rd.z) + vec3f(1e-5));
  c += u.glow.rgb * pow(max(dot(rh, sh), 0.0), 3.0) * exp(-7.0 * max(h, 0.0));
  if (withDiscs) {
    // the moon: a disc with a little 月海, dimmed and warmed by the air near the horizon
    let md = dot(rd, u.moonDir.xyz);
    let airM = 1.0 / max(u.moonDir.y + 0.035, 0.035);
    let ext = exp(-0.06 * airM) * vec3f(1.0, 0.92, 0.8);
    if (md > 0.99995) {
      let mx = normalize(cross(u.moonDir.xyz, vec3f(0.0, 1.0, 0.0)));
      let my = cross(mx, u.moonDir.xyz);
      let q = vec2f(dot(rd, mx), dot(rd, my)) / 0.00454;
      let rr = length(q);
      let mare = 1.0 - 0.28 * smoothstep(0.45, 0.75, fbm(q * 1.6 + 3.0, 3) + 0.5);
      let disc = 1.0 - smoothstep(0.97, 1.03, rr);
      // the air in front of the moon is lit too: the disc adds to the sky (pale by day, not a hole in it)
      // (kept a little brighter than the sky it sits in: by day a pale disc, 日月同天)
      let lum = u.moonRGB.rgb * ext * u.moonDir.w * 1.6e4 * mare;
      c += max(lum, c * 0.45 * mare) * disc * select(0.0, u.world2.w, u.moonRGB.w > -0.5);
    }
    c += u.moonRGB.rgb * ext * u.moonDir.w * 0.6 * pow(max(md, 0.0), 2000.0) * u.world2.w;
    // the sun
    let sd = dot(rd, u.sunDir.xyz);
    if (sd > 0.99996) { c = u.sunRGB.rgb * u.sunDir.w * 4.0e4; }
    c += u.sunRGB.rgb * u.sunDir.w * 0.25 * pow(max(sd, 0.0), 400.0);
  }
  return c;
}

// ------------------------------------------------------------------------------------------- materials

const RED = vec3f(0.62, 0.035, 0.05);   // 胭脂 on paper, roughly

// 胭脂 朱砂 藤黄 白粉 石青 石绿
fn flowerPigment(i: u32) -> vec3f {
  var pal = array<vec3f, 6>(vec3f(0.6, 0.04, 0.12), vec3f(0.75, 0.12, 0.04), vec3f(0.8, 0.5, 0.03),
    vec3f(0.92, 0.9, 0.86), vec3f(0.06, 0.18, 0.5), vec3f(0.1, 0.32, 0.12));
  return pal[min(i, 5u)];
}

struct Surf {
  alb: vec3f,
  spec: f32,   // water/ice reflectance
  trans: f32,  // petals: light through them
};

fn surface(p: vec3f, n: vec3f, h: Hit, t: f32) -> Surf {
  var s = Surf(vec3f(0.25), 0.0, 0.0);
  let time = u.camR.w;
  let snowCover = u.world.y * (1.0 - litBelow(p.y) * smoothstep(0.0, 1.0, u.world.w * 3.0));
  if (h.mat == M_ROCK) {
    // rock, ground or plateau: by where it is and which way it faces
    let isFloor = p.y < floorYs(p.x, p.z) + 6.0 && n.y > 0.5;
    let streak = 0.75 + 0.25 * gnoise(vec2f(p.x * 0.3, p.y * 0.02));
    s.alb = select(vec3f(0.2, 0.19, 0.18) * streak, vec3f(0.24, 0.22, 0.18), isFloor);
    // snow on what faces up
    let sn = smoothstep(0.5, 0.75, n.y + 0.08 * gnoise(p.xz * 0.05)) * snowCover;
    s.alb = mix(s.alb, vec3f(0.9, 0.91, 0.93), sn);
    // 山花烂漫: where the light has come, colour opens in drifts (washes of pigment shading into one another,
    // 泼彩), thick on ledges and slopes, with flowers as dots in them
    if (u.world2.x > 0.0) {
      let lit = litBelow(p.y) * u.world2.x;
      let drift = smoothstep(0.0, 0.3, fbm(p.xz * 0.01 + vec2f(p.y * 0.01, 3.0), 3)) * smoothstep(-0.25, 0.4, n.y);
      let hue = clamp(0.5 + 0.9 * fbm(p.xz * 0.004 + vec2f(p.y * 0.004, 17.0), 2), 0.0, 0.999) * 5.0;
      let wash = mix(flowerPigment(u32(hue)), flowerPigment(u32(hue) + 1u), fract(hue));
      let cell = floor(p / 3.0);
      let fp = (cell + 0.5 + (vec3f(hash31(cell + 7.0), hash31(cell + 13.0), hash31(cell + 19.0)) - 0.5) * 0.8) * 3.0;
      let r = 0.5 + 0.8 * hash31(cell + 29.0);
      let dotOn = step(hash31(cell + 0.5), 0.8 * drift) * (1.0 - smoothstep(r * 0.6, r, length(p - fp)));
      s.alb = mix(s.alb, wash, 0.5 * drift * lit);
      s.alb = mix(s.alb, flowerPigment(u32(hash31(cell + 3.0) * 5.99)), dotOn * lit);
    }
  } else if (h.mat == M_ICE) {
    let ic = iceAt(p.y);
    let foam = smoothstep(0.1, 0.9, 0.5 + 0.5 * gnoise(vec2f(p.x * 0.6, (p.y + time * 14.0) * 0.07)));
    let water = mix(vec3f(0.08, 0.1, 0.11), vec3f(0.8, 0.82, 0.83), foam * 0.85);
    s.alb = mix(water, vec3f(0.72, 0.8, 0.86), ic);
    s.spec = mix(0.05, 0.03, ic);
  } else if (h.mat == M_WATER) {
    // the pool and the stream: frozen at night (snowed on), open again once the light reaches the foot
    let ic = iceAt(0.0);
    s.alb = mix(vec3f(0.035, 0.045, 0.05), vec3f(0.78, 0.82, 0.86), ic);
    s.spec = mix(0.3, 0.05, ic);
  } else if (h.mat == M_BRIDGE) {
    s.alb = vec3f(0.36, 0.35, 0.33) * (0.85 + 0.15 * gnoise(p.xy * 2.0));
    s.alb = mix(s.alb, vec3f(0.9), smoothstep(0.6, 0.85, n.y) * snowCover);
  } else if (h.mat == M_WOOD || h.mat == M_LYWOOD) {
    s.alb = vec3f(0.055, 0.045, 0.04);
    if (h.mat == M_WOOD) {
      s.alb = mix(s.alb, vec3f(0.9, 0.91, 0.93), smoothstep(0.35, 0.6, n.y) * u.world.z);
    }
  } else if (h.mat == M_FLOWER || h.mat == M_LYFLOWER) {
    s.alb = select(vec3f(0.88, 0.86, 0.84), vec3f(0.92, 0.84, 0.86), h.mat == M_LYFLOWER);
    s.trans = 0.5;
  } else if (h.mat == M_PETAL) {
    let k = u32(max(h.petal, 0.0));
    s.alb = mix(vec3f(0.9, 0.88, 0.86), RED, dye[k]);
    s.trans = 0.45;
  } else if (h.mat == M_BUD) {
    s.alb = vec3f(0.3, 0.07, 0.08);
  }
  return s;
}

// ------------------------------------------------------------------------------------------- lighting

fn sunBand(p: vec3f) -> f32 {
  // the shadow of the eastern ridge going down the cliff (the light param), and the sun up at all
  let edge = CLIFF_H * (1.0 - u.world.w);
  return smoothstep(edge - 1.5, edge + 1.5, p.y);
}

fn shade(p: vec3f, n: vec3f, rd: vec3f, h: Hit, t: f32) -> vec3f {
  let s = surface(p, n, h, t);
  let thin = h.mat >= M_WOOD;
  let eps = max(0.002, t * u.camU.w * 2.0);
  let po = p + n * eps * 2.0;
  // the key light: the sun once it is up, else the moon
  var key = vec3f(0.0);
  let sunOn = u.sunDir.w > 0.0;
  if (sunOn) {
    let ndl = dot(n, u.sunDir.xyz);
    let back = select(0.0, s.trans * max(-ndl, 0.0), thin);
    let band = sunBand(p);
    if ((ndl > 0.0 || back > 0.0) && band > 0.0) {
      let sh = shadow(po, u.sunDir.xyz, eps * 4.0);
      key += u.sunRGB.rgb * u.sunDir.w * (max(ndl, 0.0) + back) * sh * band;
    }
  }
  if (u.moonDir.w > 0.0) {
    let ndl = dot(n, u.moonDir.xyz);
    let back = select(0.0, s.trans * max(-ndl, 0.0), thin);
    if (ndl > 0.0 || back > 0.0) {
      var sh = 1.0;
      if (!sunOn || u.moonDir.w > u.sunDir.w) { sh = shadow(po, u.moonDir.xyz, eps * 4.0); }
      key += u.moonRGB.rgb * u.moonDir.w * (max(ndl, 0.0) + back) * sh * (1.0 - u.glow.w);
    }
  }
  let occ = ao(po, n, clamp(t * 0.012, 0.02, 25.0));
  let amb = u.skyRGB.rgb * u.skyHor.w * (0.62 + 0.38 * n.y) * occ;
  var c = s.alb * (key + amb);
  if (s.spec > 0.0 && h.mat != M_WATER) {
    let r = reflect(rd, n);
    let f = s.spec + (1.0 - s.spec) * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    c = mix(c, skyCol(r, false), f * 0.8);
  }
  return c;
}

// aerial perspective: haze thinning with height (scale height 450 m), coloured like the horizon sky
fn haze(c: vec3f, ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let H = 450.0;
  let k = u.skyTop.w;
  let a = exp(-max(ro.y, -50.0) / H);
  let dy = rd.y * t;
  var od: f32;
  if (abs(dy) < 1e-3) { od = k * a * t; } else { od = k * a * t * (1.0 - exp(-dy / H)) / (dy / H); }
  let tr = exp(-od);
  let sky = skyCol(normalize(vec3f(rd.x, max(rd.y, 0.02), rd.z)), false);
  return c * tr + sky * (1.0 - tr);
}

// ------------------------------------------------------------------------------------------- water and mist

// the water's surface: long ripples carried down the stream, and in the rain each drop ringing out
fn ripple(xz: vec2f) -> f32 {
  let time = u.camR.w;
  var h = 0.02 * gnoise(xz * vec2f(0.5, 0.2) + vec2f(0.0, -0.4 * time)) + 0.008 * gnoise(xz * vec2f(1.7, 0.9) + vec2f(0.2 * time, -1.1 * time));
  if (u.misc.x > 0.0) {
    let g = xz * 1.5;
    let cell = floor(g);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let c = cell + vec2f(f32(i), f32(j));
        let ph = fract(time * 0.9 + hash21(c + 31.0));
        let d = length(g - c - hash22(c)) - ph * 1.2;
        h += u.misc.x * 0.006 * (1.0 - ph) * sin(d * 25.0) * exp(-d * d * 30.0);
      }
    }
  }
  return h;
}

fn waterNormal(p: vec3f) -> vec3f {
  let e = 0.04;
  let h0 = ripple(p.xz);
  return normalize(vec3f(-(ripple(p.xz + vec2f(e, 0.0)) - h0) / e, 1.0, -(ripple(p.xz + vec2f(0.0, e)) - h0) / e));
}

// open water mirrors the world (the bridge's arch and its reflection make a ring); frozen and snowed on, it does not
fn waterMirror(base: vec3f, p: vec3f, rd: vec3f, t: f32) -> vec3f {
  let ic = iceAt(0.0);
  if (ic > 0.98) { return base; }
  let n = waterNormal(p);
  let r = reflect(rd, n);
  let rr = normalize(vec3f(r.x, max(r.y, 0.005), r.z));
  let f = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  let q0 = p + vec3f(0.0, 0.03, 0.0);
  var s = 0.05;
  var found = false;
  var h = Hit(1e9, 0.0, -1.0);
  for (var i = 0; i < 160; i++) {
    h = mapD(q0 + rr * s, nearOf(t + s));
    if (h.d < (t + s) * u.camU.w * 0.8) {
      found = true;
      break;
    }
    s += h.d;
    if (s > 6000.0) { break; }
  }
  var rc: vec3f;
  if (found && h.mat != M_WATER) {
    let q = q0 + rr * s;
    rc = haze(shade(q, normalAt(q, t + s), rr, h, t + s), q0, rr, s);
  } else {
    rc = skyCol(rr, true);
  }
  // more mirror than physics would give (2 % head-on): in the painting the water is the paper, and what it
  // mirrors is a pale wash
  return mix(base, rc, (0.4 + 0.6 * f) * (1.0 - ic));
}

// the valley's mist (misc.z its density at the floor, 1/m; misc.w its scale height, m), in banks, lit by the sky
// and scattering the key light forward: what the painting leaves blank
fn mistAt(p: vec3f) -> f32 {
  let hgt = max(p.y + 0.02 * p.z, 0.0);
  let banks = clamp(0.55 + 0.9 * fbm(p.xz * 0.004 + vec2f(0.02 * u.camR.w, 3.0), 3), 0.0, 1.0);
  // the morning sun burns it off where it has come
  return u.misc.z * exp(-hgt / u.misc.w) * (0.2 + 0.8 * banks) * (1.0 - 0.75 * litBelow(p.y));
}

fn mist(c: vec3f, ro: vec3f, rd: vec3f, tEnd: f32, px: vec2f) -> vec3f {
  if (u.misc.z <= 0.0) { return c; }
  let top = 5.0 * u.misc.w;
  var t0 = 0.0;
  var t1 = min(tEnd, 6000.0);
  if (ro.y > top) {
    if (rd.y >= -1e-4) { return c; }
    t0 = (top - ro.y) / rd.y;
  } else if (rd.y > 1e-4) {
    t1 = min(t1, (top - ro.y) / rd.y);
  }
  if (t1 <= t0) { return c; }
  let N = 24;
  let dt = (t1 - t0) / f32(N);
  let jit = ign(px);
  var T = 1.0;
  var L = vec3f(0.0);
  for (var i = 0; i < N; i++) {
    let p = ro + rd * (t0 + (f32(i) + jit) * dt);
    let sig = mistAt(p);
    if (sig < 1e-7) { continue; }
    var light = u.skyHor.rgb * 0.95;
    if (u.sunDir.w > 0.0) {
      light += u.sunRGB.rgb * u.sunDir.w * sunBand(p) * (0.15 + 0.6 * pow(max(dot(rd, u.sunDir.xyz), 0.0), 6.0));
    }
    if (u.moonDir.w > 0.0) {
      light += u.moonRGB.rgb * u.moonDir.w * (1.0 - u.glow.w) * (0.15 + 0.6 * pow(max(dot(rd, u.moonDir.xyz), 0.0), 6.0));
    }
    let a = 1.0 - exp(-sig * dt);
    L += T * a * light;
    T *= 1.0 - a;
  }
  return c * T + L;
}

// ------------------------------------------------------------------------------------------- the eye

// rods see by V'(λ): on linear sRGB, Y' ≈ −0.091 R + 0.741 G + 0.350 B (white = 1)
fn eye(c: vec3f) -> vec3f {
  let ys = max(dot(c, vec3f(-0.091, 0.741, 0.35)), 0.0);
  let night = ys * vec3f(0.8, 0.88, 1.0);
  return mix(night, c, u.skyRGB.w);
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let res = u.res.xy;
  let px = in.uv * res + u.res.zw;
  let sx = (2.0 * px.x / res.x - 1.0) * u.camF.w;
  let sy = 1.0 - 2.0 * px.y / res.y;
  let ro = u.camPos.xyz;
  let rd = normalize(u.camF.xyz + (sx * u.camR.xyz + sy * u.camU.xyz) * u.camPos.w);

  var t = 0.02;
  var hit = Hit(1e9, 0.0, -1.0);
  var found = false;
  for (var i = 0; i < 300; i++) {
    let p = ro + rd * t;
    let h = mapD(p, nearOf(t));
    if (h.d < t * u.camU.w * 0.6) {
      hit = h;
      found = true;
      break;
    }
    t += h.d;
    if (t > 9000.0) { break; }
  }

  var c: vec3f;
  if (found) {
    let p = ro + rd * t;
    let n = normalAt(p, t);
    c = shade(p, n, rd, hit, t);
    if (hit.mat == M_WATER) { c = waterMirror(c, p, rd, t); }
    c = haze(c, ro, rd, t);
  } else {
    c = skyCol(rd, true);
  }
  c = mist(c, ro, rd, select(6000.0, t, found), px);
  c = aces(eye(c));

  // the overlay (premultiplied sRGB) over the frame
  let o = textureSampleLevel(overlayTex, samp, in.uv, 0.0);
  if (o.a > 0.0) {
    c = mix(c, srgb_to_linear(clamp(o.rgb / o.a, vec3f(0.0), vec3f(1.0))), o.a);
  }
  return vec4f(c, 1.0);
}
