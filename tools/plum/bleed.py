"""The bleed tables (画笔 B5; packages/engine/src/brush/bleed.ts): how far the ink spreads past the hair, per brush, wetness,
speed and width, measured on the plum lab's 洇 shot.

    PORT=5176 node tools/render.mjs still --t 18.9 --w 2480 --h 2080 --params "lab=plum&clean" --name yin20
    PORT=5176 node tools/render.mjs eval --params "lab=plum" --js "film.lab.shotInfo(18.9)"  > info.json (the JSON part)
    python3 -I tools/plum/bleed.py out/stills/yin20.png info.json [--out packages/engine/assets/brush]

For each line, over its middle third (10–20 mm of 30): the visible width is the run of pixels across it darker
than 72% of the paper around it (Y02's threshold for the woodblock's ink: the same eye on both), the median
over the columns; the swept width is the stroke compiler's own check of what the hair swept there
(packages/engine/assets/brush/strokes-plum.json); the bleed is half their difference. Writes bleed-<brush>.json and prints
the table.
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out = Path(sys.argv[sys.argv.index('--out') + 1]) if '--out' in sys.argv else Path('packages/engine/assets/brush')
    img = np.asarray(Image.open(args[0]).convert('L')).astype(float)
    info = json.loads(Path(args[1]).read_text())
    kept = json.loads(Path('packages/engine/assets/brush/strokes-plum.json').read_text())
    H, W = img.shape
    v = info['view']
    k = W / v['field']  # px per mm (square pixels)

    def px(x, y):
        return W / 2 + (x - v['cx']) * k, H / 2 - (y - v['cy']) * k

    rows = []
    for s in info['strokes']:
        _, brush, wet, width, speed = s['id'].split('-')
        (x0, y0), (x1, _) = s['path'][0], s['path'][-1]
        widths = []
        for xm in np.arange(x0 + 10, x0 + 20, 1 / k):
            cx, cy = px(xm, y0)
            c = int(round(cx))
            r0, r1 = int(cy - 4 * k), int(cy + 4 * k)
            band = img[r0:r1, c]
            paper = np.median(img[r0 - int(2 * k):r1 + int(2 * k), c - int(3 * k):c + int(3 * k)][
                img[r0 - int(2 * k):r1 + int(2 * k), c - int(3 * k):c + int(3 * k)] > 200])
            dark = band < 0.72 * paper
            # the run through the line's centre
            mid = int(cy) - r0
            if not dark[mid - 2:mid + 3].any():
                widths.append(0.0)
                continue
            m = mid - 2 + int(np.argmax(dark[mid - 2:mid + 3]))
            a = m
            while a > 0 and dark[a - 1]:
                a -= 1
            b = m
            while b < len(dark) - 1 and dark[b + 1]:
                b += 1
            widths.append((b - a + 1) / k)
        vis = float(np.median(widths))
        rep = kept[s['id']]['report']
        got = [g for a, g in zip(rep['at'], rep['got']) if g is not None and 10 <= a <= 20]
        swept = float(np.mean(got))
        rows.append(dict(brush=brush, wet=float(wet), width=float(width), speed=float(speed), visible=vis, swept=swept,
                         bleed=(vis - swept) / 2, gaps=float(np.mean(np.array(widths) == 0))))

    for brush in sorted({r['brush'] for r in rows}):
        rs = [r for r in rows if r['brush'] == brush]
        wets = sorted({r['wet'] for r in rs})
        speeds = sorted({r['speed'] for r in rs})
        widths = sorted({r['width'] for r in rs})
        tab = [[[0.0 for _ in widths] for _ in speeds] for _ in wets]
        print(f'{brush}: bleed each side (mm) [visible / swept]')
        for r in rs:
            tab[wets.index(r['wet'])][speeds.index(r['speed'])][widths.index(r['width'])] = round(max(0.0, r['bleed']), 3)
            print(f"  wet {r['wet']:.1f}  speed {r['speed']:5.0f}  width {r['width']:.2f}:  {r['bleed']:+.3f}"
                  f"   [{r['visible']:.2f} / {r['swept']:.2f}]" + (f"  broken {100 * r['gaps']:.0f}%" if r['gaps'] > 0 else ''))
        table = dict(
            brush=brush,
            method=('plum lab 洇 shot (?lab=plum, src/paint/plum/lab-plan.ts yinShot): straight 30 mm lines of 浓墨 '
                    '(inkC 1.0) on the lab xuan (InkSim XUAN_INK, 0.1 mm cells), compiled to the swept width; '
                    'rendered 20 px/mm, read ~5 s after painting. Visible = run of pixels darker than 0.72 x the '
                    'local paper (Y02 threshold) across the middle third, median over columns; swept = the '
                    'compiler check; bleed = (visible - swept) / 2, floored at 0. tools/plum/bleed.py'),
            wet=wets, speed=speeds, width=widths, bleed=tab,
            rows=rs,
        )
        (out / f'bleed-{brush}.json').write_text(json.dumps(table, ensure_ascii=False, indent=1))
        print(f'  -> {out / f"bleed-{brush}.json"}')


main()
