// Sub-frame accumulation for offline renders (motion blur + jittered AA).
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> acc: array<vec4f>;
@group(0) @binding(2) var<uniform> u: vec4u; // x = width, y = height, z = 1 to overwrite

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.x || id.y >= u.y) { return; }
  let i = id.y * u.x + id.x;
  let s = textureLoad(src, vec2i(id.xy), 0);
  if (u.z == 1u) { acc[i] = s; } else { acc[i] = acc[i] + s; }
}
