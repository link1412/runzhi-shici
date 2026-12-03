"""墨的深度 (films/busuanzi-yongmei/docs/vision/LOG.md): the ?lab=brushink 墨色 shot's tonal ramp, measured off two stills — the ink
spread evenly through the sheet (&depth=0) and kept in depth — with the depth view, and crops of 三墨 and 一蘸多笔
before and after. Stills are 960 × 540, rendered on the Mac mini (tools/mini.sh; MINI_DIR names the mirror there):

  export MINI_DIR=<the mirror directory on the render machine>
  tools/mini.sh run 'mkdir -p out/stills && R="node tools/render.mjs stills --w 960 --h 540 --sub 1 --q preview" &&
    PORT=5185 $R --ts 17.9,27.4,41.4 --params "lab=brushink&depth=0" --name d0 &&
    PORT=5185 $R --ts 17.9,27.4,41.4 --params "lab=brushink" --name d1 &&
    PORT=5185 $R --ts 41.4 --params "lab=brushink&view=14" --name d1v'
  tools/mini.sh pull out/stills/d0_41.4.png …   (each still, png and jpg)
  python3 -I tools/vision/plot_ink_depth.py out/stills/d0 out/stills/d1 out/stills/d1v out.png
"""
import sys

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image

plt.rcParams['font.family'] = ['Songti SC', 'sans-serif']
before, after, depthv, out = sys.argv[1:5]
RAMP = [2, 1, 0.5, 0.25, 0.13, 0.06, 0.03]


def load(p):
    return np.asarray(Image.open(p).convert('RGB')).astype(np.float64) / 255


def lstar(im):
    lin = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4)
    Y = lin @ np.array([0.2126, 0.7152, 0.0722])
    return np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)


def ramp(p):
    """per row: mean L* of the wet line's core, and the 10th percentile of the dry line's (its inked fibres)"""
    L = lstar(load(p))
    H, W = L.shape
    k, cx, cy = W / 178, 75, 0

    def box(x0, x1, y0, y1):
        return L[int(H / 2 - (y1 - cy) * k):int(H / 2 - (y0 - cy) * k), int(W / 2 + (x0 - cx) * k):int(W / 2 + (x1 - cx) * k)]
    wet = [box(15, 35, 24 - 8 * r - 0.6, 24 - 8 * r + 0.6).mean() for r in range(len(RAMP))]
    dry = [np.percentile(box(95, 115, 24 - 8 * r - 0.6, 24 - 8 * r + 0.6), 10) for r in range(len(RAMP))]
    return np.array(wet), np.array(dry), box(140, 160, -40, -30).mean()


wb, db, pb = ramp(f'{before}_41.4.png')
wa, da, pa = ramp(f'{after}_41.4.png')
fig = plt.figure(figsize=(16, 14))
g = fig.add_gridspec(3, 2, height_ratios=[1.2, 1, 1])
a = fig.add_subplot(g[0, 0])
a.semilogx(RAMP, wb, 'o--', color='#999', label='湿笔 · 墨摊满纸厚（之前）')
a.semilogx(RAMP, wa, 'o-', color='k', label='湿笔 · 墨有深度')
a.semilogx(RAMP, db, 's--', color='#c99', label='枯笔着墨的纤维 · 之前')
a.semilogx(RAMP, da, 's-', color='#a22', label='枯笔着墨的纤维 · 墨有深度')
for y, name in [(24, '焦 / 浓'), (40, '次'), (58, '淡'), (74, '水')]:
    a.axhline(y, color='#ddd', lw=0.8, zorder=0)
    a.text(0.022, y + 1, name, color='#777', fontsize=10)
a.set_xlabel('粗墨（每单位水）')
a.set_ylabel('L*（纸 ≈ 100）')
a.set_ylim(0, 100)
a.set_xlim(0.02, 2.6)
a.legend(fontsize=9, loc='lower left')
a.set_title('墨色：浓墨逐次加水（2 · 1 · 0.5 · 0.25 · 0.13 · 0.06 · 0.03）')
b = fig.add_subplot(g[0, 1])
im = np.concatenate([np.asarray(Image.open(f'{after}_41.4.jpg').convert('RGB').crop((0, 110, 640, 430))),
                     np.asarray(Image.open(f'{depthv}_41.4.jpg').convert('RGB').crop((0, 110, 640, 430)))], axis=0)
b.imshow(im)
b.set_title('墨有深度；下：深度（白在纸面，黑透过纸厚）')
b.axis('off')
for i, (t, crop, name) in enumerate([(17.9, (0, 40, 800, 520), '三墨'), (27.4, (0, 40, 960, 470), '一蘸多笔')]):
    for j, (src, lab) in enumerate([(before, '之前'), (after, '墨有深度')]):
        b = fig.add_subplot(g[1 + i, j])
        b.imshow(Image.open(f'{src}_{t}.jpg').crop(crop))
        b.set_title(f'{name} · {lab}')
        b.axis('off')
fig.tight_layout()
fig.savefig(out, dpi=64)
print('paper L*', round(pb, 1), round(pa, 1))
for r, x in enumerate(RAMP):
    print(f'{x:5.2f}  wet {wb[r]:5.1f} → {wa[r]:5.1f}   dry fibres {db[r]:5.1f} → {da[r]:5.1f}')
