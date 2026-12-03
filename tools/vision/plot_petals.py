"""撞粉一瓣 (films/busuanzi-yongmei/docs/vision/LOG.md, brush DESIGN B8): a sheet of ?lab=petal stills (960 × 540, rendered on the Mac mini
with tools/mini.sh) and the 撞粉一瓣 petal's CIELAB along its axis (tools/vision/measure_petal.py's samples).

  python3 -I tools/vision/plot_petals.py out/stills/<name> out/stills/<close-up>_6.9.jpg out.png

<name>_<t>.jpg|png for t = 1.7, 6.9 (撞粉一瓣), 13.9 (消寒五瓣), 20.9 (笔点胭脂), 22.7, 27.9 (撞粉).
"""
import sys

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image

plt.rcParams['font.family'] = ['Songti SC', 'sans-serif']
pre, close, out = sys.argv[1:4]
PETAL = (240, 40, 720, 500)


def lab_of(p):
    im = np.asarray(Image.open(p).convert('RGB')).astype(np.float64) / 255
    lin = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ M.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


fig = plt.figure(figsize=(15, 13))
g = fig.add_gridspec(3, 3, height_ratios=[1, 1, 0.9])
panels = [(f'{pre}_1.7.jpg', PETAL, '撞粉一瓣 · 胭脂撞入后 0.3 s'), (f'{pre}_6.9.jpg', PETAL, '撞粉一瓣 · 干后'),
          (close, (0, 60, 960, 540), '撞粉一瓣 · 干后,近看(6 mm 宽)'),
          (f'{pre}_20.9.jpg', PETAL, '笔点胭脂 · 白云笔的水带着胭脂'), (f'{pre}_22.7.jpg', PETAL, '撞粉 · 白粉撞入胭脂后 0.3 s'),
          (f'{pre}_27.9.jpg', PETAL, '撞粉 · 干后')]
for i, (p, box, title) in enumerate(panels):
    a = fig.add_subplot(g[i // 3, i % 3])
    a.imshow(Image.open(p).crop(box))
    a.set_title(title)
    a.axis('off')
a = fig.add_subplot(g[2, 0:2])
a.imshow(Image.open(f'{pre}_13.9.jpg').crop((40, 180, 920, 370)))
a.set_title('消寒五瓣:上阴、下晴、左风、右雨、雪当中')
a.axis('off')
a = fig.add_subplot(g[2, 2])
L = lab_of(f'{pre}_6.9.png')
H, W, _ = L.shape
k = W / 22
ys = np.arange(0.5, 10.01, 0.1)
prof = np.array([L[int(H / 2 - (y - 5) * k) - 3:int(H / 2 - (y - 5) * k) + 3, int(W / 2) - 3:int(W / 2) + 3].reshape(-1, 3).mean(0) for y in ys])
a.plot(ys, prof[:, 0], 'k-', label='L*')
a.plot(ys, prof[:, 1], '-', color='#c23', label='a*')
a.set_xlabel('沿瓣的中线,从瓣根起(mm)')
a.set_ylim(-5, 100)
a.legend(fontsize=9)
a.set_title('撞粉一瓣 · 干后的剖面')
fig.tight_layout()
fig.savefig(out, dpi=60, pil_kwargs={"quality": 85} if out.endswith(".jpg") else {})
