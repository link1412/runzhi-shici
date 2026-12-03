"""Pack every glyph's ink and arrival into one atlas for the runtime (packages/engine/src/media/calligraphy.ts).

    python3 tools/calligraphy/pack.py        (write.py runs it at the end)

→ <t09>/atlas.json + atlas.bin.gz (assets/calligraphy/t09/ for 浪淘沙, films/busuanzi-yongmei/assets/calligraphy/t09/ for 咏梅) (gzip; the browser inflates it, DecompressionStream). The .bin
is two planes of w × h texels, row 0 at the top:
  1. rg8unorm: (ink density 0..1, its 湿晕: the density blurred a little, where water spreads round fresh ink)
  2. r16float: arrival, 0..1 of the glyph's writing window. Paper carries the nearest ink's time, so a bilinear
     tap at an edge never mixes in a 'never'; where there is no ink the density is 0 anyway.
Each glyph's rect is its bbox plus MARGIN scan px, at ATLAS_SCALE texels per scan px (the scan's own detail, 2×
over: the 4× density maps are upsampled from it), GUTTER texels between rects."""
from __future__ import annotations

import json

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from common import OUT, SCALE, T01, T09

ATLAS_SCALE = 2  # texels per scan px
MARGIN = 5  # scan px round the bbox (the 湿晕 reaches ~3)
ATLAS_W = 2048
HALO_SIGMA = 1.6  # scan px
GUTTER = 8  # texels between rects: the runtime's 3 mip levels never mix two glyphs


def main() -> None:
    idx = json.loads((T09 / "index.json").read_text())
    gs = [g for g in idx["glyphs"] if g["arrival"]]
    k = SCALE // ATLAS_SCALE
    planes = []
    for g in gs:
        bx, by, bw, bh = g["bbox"]
        cx, cy, cw, ch = g["cropBox"]
        x0, y0 = max(bx - MARGIN, cx), max(by - MARGIN, cy)
        x1, y1 = min(bx + bw + MARGIN, cx + cw), min(by + bh + MARGIN, cy + ch)
        d = np.asarray(Image.open(T01 / g["density"].replace("../t01/", "")), np.float32) / 255
        a = np.asarray(Image.open(T09 / g["arrival"]), np.float32)
        never = a >= 65535
        _, (iy, ix) = ndi.distance_transform_edt(never, return_indices=True)
        a = a[iy, ix] / 65534
        sl = (slice((y0 - cy) * SCALE, (y1 - cy) * SCALE), slice((x0 - cx) * SCALE, (x1 - cx) * SCALE))
        d, a = d[sl], a[sl]
        # box-average down to the atlas (area-correct ink); arrival the same, it is smooth across a texel
        H, W = d.shape[0] // k, d.shape[1] // k
        d = d[: H * k, : W * k].reshape(H, k, W, k).mean((1, 3))
        a = a[: H * k, : W * k].reshape(H, k, W, k).mean((1, 3))
        halo = ndi.gaussian_filter(d, HALO_SIGMA * ATLAS_SCALE)
        halo = np.clip(halo / max(halo.max(), 1e-6) * 1.6, 0, 1)
        planes.append((g, x0, y0, d, halo, a))

    # shelf packing, tallest first
    order = sorted(range(len(planes)), key=lambda i: -planes[i][3].shape[0])
    pos = {}
    x = y = GUTTER
    shelf = 0
    for i in order:
        h, w = planes[i][3].shape
        if x + w + GUTTER > ATLAS_W:
            x, y, shelf = GUTTER, y + shelf + GUTTER, 0
        pos[i] = (x, y)
        x += w + GUTTER
        shelf = max(shelf, h)
    AH = (y + shelf + GUTTER + 7) // 8 * 8
    rg = np.zeros((AH, ATLAS_W, 2), np.uint8)
    ar = np.zeros((AH, ATLAS_W), np.float16)
    meta = {}
    for i, (g, x0, y0, d, halo, a) in enumerate(planes):
        px, py = pos[i]
        h, w = d.shape
        rg[py : py + h, px : px + w, 0] = np.round(d * 255)
        rg[py : py + h, px : px + w, 1] = np.round(halo * 255)
        ar[py : py + h, px : px + w] = a
        meta[str(g["id"])] = dict(
            char=g["char"], rect=[px, py, w, h],
            # the rect's top-left in the manuscript's scan px, and its size there
            origin=[x0, y0], size=[w / ATLAS_SCALE, h / ATLAS_SCALE],
        )
    import gzip
    (T09 / "atlas.bin.gz").write_bytes(gzip.compress(rg.tobytes() + ar.tobytes(), 9, mtime=0))
    (T09 / "atlas.json").write_text(json.dumps(dict(
        w=ATLAS_W, h=AH, scale=ATLAS_SCALE,
        planes=["rg8unorm: density, 湿晕", "r16float: arrival 0..1 of the glyph's window"],
        glyphs=meta), ensure_ascii=False, separators=(",", ":")))
    print(f"atlas {ATLAS_W}×{AH}, {(rg.nbytes + ar.nbytes) / 1e6:.1f} MB")
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rg[..., 0]).save(OUT / "atlas_density.png")


if __name__ == "__main__":
    main()
