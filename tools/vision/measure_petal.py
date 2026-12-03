"""撞粉一瓣 (films/busuanzi-yongmei/docs/vision/LOG.md): CIELAB along a petal of ?lab=petal — its axis from the base up, in a 960 × 540
still of the 撞粉一瓣 shot (view: centre (0, 5) mm, 22 mm across) — and of the bare paper beside it.

  python3 -I tools/vision/measure_petal.py out/stills/<name>_6.9.png
"""
import sys

import numpy as np
from PIL import Image

im = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float64) / 255
H, W, _ = im.shape
k, cx, cy = W / 22, 0.0, 5.0
lin = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4)
M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
xyz = lin @ M.T / np.array([0.9505, 1.0, 1.089])
f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
lab = np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def at(x, y, r=0.25):
    px, py = int(W / 2 + (x - cx) * k), int(H / 2 - (y - cy) * k)
    d = max(1, int(r * k))
    return lab[py - d:py + d, px - d:px + d].reshape(-1, 3).mean(0)


paper = at(9.5, 5)
print(f'paper        L* {paper[0]:5.1f} a* {paper[1]:5.1f} b* {paper[2]:5.1f}')
for y in np.arange(1.0, 10.01, 0.5):
    c = at(0, y)
    print(f'axis y {y:4.1f} mm  L* {c[0]:5.1f} a* {c[1]:5.1f} b* {c[2]:5.1f}   ΔE to paper {np.linalg.norm(c - paper):5.1f}')
