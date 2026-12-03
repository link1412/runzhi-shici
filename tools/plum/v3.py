"""V3 (画笔 B5; plum.md §10): each 描 stroke's width profile, as painted, against the woodblock's.

    python3 -I tools/plum/v3.py <render_r.png> <cx> <cy> <field> <render_l.png> <cx> <cy> <field> [--plot out.png]

The renders are clean stills of the two 描 shots (?lab=plum&clean). Along each stroke's centre line (its
intent's path, packages/engine/assets/brush/plum-y02-p5.json; run on along its end tangents to where the ink ends, as Y02's
skeleton reaches the end of the mask) at 64 points evenly by length: the inscribed diameter of the
pixels darker than 72% of the paper (Y02's threshold and Y02's measure: twice the distance transform at the
centre line); over the stroke's own maximum. Prints,
per stroke, how far that is from the woodblock's own profile (mean |Δ|), and whether the tail (s ≥ 0.8) lies
in p.5's 10–90% band (Y02 stats_p5 normalised_width_profile): the share of its samples inside. A stroke's
profile includes what overlaps it, as Y02's does (the mask is the union).
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt


def bilinear(img, x, y):
    h, w = img.shape
    x0 = np.clip(np.floor(x).astype(int), 0, w - 2)
    y0 = np.clip(np.floor(y).astype(int), 0, h - 2)
    fx, fy = x - x0, y - y0
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy)
            + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)


def resample(path, n):
    p = np.asarray(path, float)
    seg = np.hypot(*np.diff(p, axis=0).T)
    L = np.concatenate([[0], np.cumsum(seg)])
    t = np.linspace(0, L[-1], n)
    x = np.interp(t, L, p[:, 0])
    y = np.interp(t, L, p[:, 1])
    tx, ty = np.gradient(x), np.gradient(y)
    nn = np.hypot(tx, ty) + 1e-9
    return x, y, tx / nn, ty / nn


def profile(edt, view, path):
    """the inscribed diameter at 64 points along the centre line: twice the distance (the mask's Euclidean
    distance transform, as Y02 measured the woodblock) to the nearest pixel lighter than the threshold"""
    H, W = edt.shape
    cx, cy, field = view
    k = W / field
    # the centre line run on along its end tangents to where the ink ends (at most 3 mm): Y02's skeleton
    # reaches the end of the mask, and the painted ink goes on past the intent's last point (the hair's
    # tip trails, a 回 turns back over it, the ink bleeds)
    p = np.asarray(path, float)
    def run_on(a, b):
        t = (a - b) / (np.hypot(*(a - b)) + 1e-9)
        last = a
        for d in np.arange(0.05, 3.0, 0.05):
            q = a + d * t
            i, j = int(round(W / 2 + (q[0] - cx) * k)), int(round(H / 2 - (q[1] - cy) * k))
            if not (0 <= i < W and 0 <= j < H) or edt[j, i] <= 0:
                break
            last = q
        return last
    p = np.vstack([run_on(p[0], p[1]), p, run_on(p[-1], p[-2])])
    x, y, _, _ = resample(p, 64)
    px = W / 2 + (x - cx) * k
    py = H / 2 - (y - cy) * k
    # the largest distance within 0.3 mm of the centre line's point (the line may sit a little off the
    # rendered trace's ridge)
    out = []
    r = max(1, int(round(0.3 * k)))
    for i in range(64):
        a, b = int(round(px[i])), int(round(py[i]))
        win = edt[max(0, b - r):b + r + 1, max(0, a - r):a + r + 1]
        out.append(2 * float(win.max()) / k if win.size else 0.0)
    return np.array(out)


def main():
    a = [v for v in sys.argv[1:] if not v.startswith('--')]
    plot = sys.argv[sys.argv.index('--plot') + 1] if '--plot' in sys.argv else None
    renders = {'right': (a[0], tuple(map(float, a[1:4]))), 'left': (a[4], tuple(map(float, a[5:8])))}
    data = json.loads(Path('packages/engine/assets/brush/plum-y02-p5.json').read_text())
    band = data['band']
    p10, p90, mean = np.array(band['p10']), np.array(band['p90']), np.array(band['mean'])
    s = np.linspace(0, 1, 64)
    tail = s >= 0.8
    rows = []
    for leaf, (path, view) in renders.items():
        img = np.asarray(Image.open(path).convert('L')).astype(float)
        paper = np.median(img[img > np.percentile(img, 30)])
        edt = distance_transform_edt(img < 0.72 * paper)
        for f in data['figures']:
            if f['leaf'] != leaf:
                continue
            for st in f['strokes']:
                # (a 出's last point is the run-on past the woodblock's end, tools/plum/y02.ts: measured from the
                # woodblock's own extent, then on to where the ink ends)
                w = profile(edt, view, st['path'][:-1] if st['shou'] == '出' else st['path'])
                ours = w / max(w.max(), 1e-6)
                y02 = np.array(st['y02']['profile'])
                inband = ((ours >= p10) & (ours <= p90))
                rows.append(dict(fig=f['name'], id=st['id'], shou=st['shou'], qi=st['qi'], ours=ours, y02=y02, w=w,
                                 d=float(np.mean(np.abs(ours - y02))), tail_in=float(inband[tail].mean()),
                                 all_in=float(inband.mean())))
    print('stroke                  起 收  |ours−Y02|  tail in band  all in band   max w (mm)')
    for r in rows:
        print(f"{r['fig']:8s} {r['id']}   {r['qi']} {r['shou']}   {r['d']:.2f}       {100 * r['tail_in']:4.0f}%        {100 * r['all_in']:4.0f}%      {r['w'].max():.2f}")
    tails = [r['tail_in'] for r in rows]
    print(f"tail samples in band: {100 * np.mean(tails):.0f}% (strokes with all tail samples in: {sum(t == 1 for t in tails)}/{len(tails)});"
          f" 出 strokes: {100 * np.mean([r['tail_in'] for r in rows if r['shou'] == '出']):.0f}%")
    allp = np.array([r['ours'] for r in rows])
    print('our mean profile vs Y02 mean (every 8th s):')
    print('  s    ' + ' '.join(f'{v:.2f}' for v in s[::8]) + f' {s[-1]:.2f}')
    print('  ours ' + ' '.join(f'{v:.2f}' for v in allp.mean(0)[::8]) + f' {allp.mean(0)[-1]:.2f}')
    print('  Y02  ' + ' '.join(f'{v:.2f}' for v in mean[::8]) + f' {mean[-1]:.2f}')
    print('  p10  ' + ' '.join(f'{v:.2f}' for v in p10[::8]) + f' {p10[-1]:.2f}')
    print('  p90  ' + ' '.join(f'{v:.2f}' for v in p90[::8]) + f' {p90[-1]:.2f}')
    if plot:
        from PIL import ImageDraw
        Wp, Hp = 1200, 520
        im = Image.new('RGB', (Wp, Hp), 'white')
        d = ImageDraw.Draw(im)
        X = lambda v: 60 + v * 1100
        Y = lambda v: 480 - v * 420
        d.polygon([(X(v), Y(q)) for v, q in zip(s, p90)] + [(X(v), Y(q)) for v, q in zip(s[::-1], p10[::-1])], fill=(225, 232, 245))
        d.line([(X(v), Y(q)) for v, q in zip(s, mean)], fill=(60, 90, 200), width=3)
        for r in rows:
            d.line([(X(v), Y(q)) for v, q in zip(s, r['ours'])], fill=(200, 120, 110) if r['shou'] == '出' else (170, 170, 170), width=1)
        d.line([(X(v), Y(q)) for v, q in zip(s, allp.mean(0))], fill=(200, 40, 30), width=3)
        for g in [0, 0.25, 0.5, 0.75, 1]:
            d.text((X(g) - 8, 488), f'{g:.2f}', fill='black')
            d.text((20, Y(g) - 6), f'{g:.2f}', fill='black')
        d.line([(X(0.8), 40), (X(0.8), 480)], fill=(120, 120, 120))
        d.text((70, 10), 'V3: width / own max over s. blue: Y02 p.5 mean, band 10-90%; red: ours mean (thin: each stroke; pink: 收 出)', fill='black')
        im.save(plot)
        print(plot)


main()
