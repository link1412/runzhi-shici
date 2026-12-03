// Washes (渲染): water and ink laid by a broad soft brush passing over the sheet (host: media/wash.ts). A pass is
// a map over the sim's cells, made ahead of time by the painter (packages/engine/src/paint/frame/swath.ts): how wet the brush
// leaves each cell (a saturation it brings the paper up to), when it gets there (s), and the coarse and fine ink
// per unit of the water it gives. While the brush is over a cell it gives water toward that saturation, as the
// brush source does (brush/deposit.wgsl give): the paper takes what it is short of, a cell already wet takes
// little. A pour (撞水, 点墨 into a wet wash) instead lets go of its water whatever is there — so much per cell over
// its time, standing where the paper is full. The sim does the rest — the spreading into dry paper, the soft edge,
// the water marks as it dries.

struct WU {
  W: u32, H: u32, pour: u32, _b: u32,
  dt: f32,   // the sim's step (s)
  rate: f32, // how fast the brush's water goes in while it is over a cell (1/s)
  dur: f32,  // how long it is over a cell (s)
  _c: f32,
};
@group(0) @binding(0) var<uniform> U: WU;
@group(0) @binding(1) var<storage, read_write> surf: array<vec4f>;
@group(0) @binding(2) var<storage, read> rhoV: array<vec4f>;
@group(0) @binding(3) var<storage, read> stat: array<vec4f>;
@group(0) @binding(4) var<storage, read> clock: array<u32>;
// per cell: saturation it is brought to (0: not touched), arrival (s), coarse ink, fine ink per unit water
@group(0) @binding(5) var<storage, read> wash: array<vec4f>;

@compute @workgroup_size(16, 16)
fn give(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= U.W || id.y >= U.H) { return; }
  let k = id.y * U.W + id.x;
  let m = wash[k];
  if (m.x <= 0.0) { return; }
  let t = f32(clock[0]) * U.dt;
  if (t < m.y || t >= m.y + U.dur) { return; }
  let cap = stat[U.W * U.H + k].x;
  var s = surf[k];
  var dW = m.x * cap * U.dt / U.dur;
  if (U.pour == 0u) {
    let have = (rhoV[k].x + s.x) / max(cap, 1e-6);
    if (have >= m.x) { return; }
    dW = (m.x - have) * cap * (1.0 - exp(-U.rate * U.dt));
  }
  s += vec4f(dW, dW * m.z, dW * m.w, 0.0);
  surf[k] = s;
}
