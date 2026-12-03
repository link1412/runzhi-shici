// One mip level of a render texture from the level above: the mean of each 2 × 2 block (a pixel that
// spans many sim cells reads their average instead of one of them).

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn down(@builtin(global_invocation_id) id: vec3u) {
  let d = textureDimensions(dst);
  if (id.x >= d.x || id.y >= d.y) { return; }
  let hi = vec2i(textureDimensions(src)) - vec2i(1);
  let p = vec2i(id.xy) * 2;
  let s = textureLoad(src, min(p, hi), 0) + textureLoad(src, min(p + vec2i(1, 0), hi), 0)
    + textureLoad(src, min(p + vec2i(0, 1), hi), 0) + textureLoad(src, min(p + vec2i(1, 1), hi), 0);
  textureStore(dst, vec2i(id.xy), 0.25 * s);
}
