"""描's side-by-sides (画笔 B5): each p.5 figure as the woodblock prints it (the scan) beside the lab's render
of it, the same region at the same scale.

    python3 -I tools/plum/sidebyside.py <scan p04_0.jpg> <render.png> <cx> <cy> <field> <leaf> <out_dir>

<render.png> is a clean still of a 描 shot (?lab=plum&clean) framed at (cx, cy) mm, <field> mm wide;
<leaf> right|left picks the figures (packages/engine/assets/brush/plum-y02-p5.json). Writes <out_dir>/miao_<figure>.png and
<out_dir>/miao_<leaf>.png (all of the leaf's figures in a row).
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def font(size):
    for f in ['/System/Library/Fonts/Supplemental/Songti.ttc', '/System/Library/Fonts/STHeiti Medium.ttc',
              '/System/Library/Fonts/PingFang.ttc']:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def main():
    scan_p, render_p, cx, cy, field, leaf, out = sys.argv[1:8]
    cx, cy, field = float(cx), float(cy), float(field)
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    data = json.loads(Path('packages/engine/assets/brush/plum-y02-p5.json').read_text())
    scan = Image.open(scan_p).convert('RGB')
    ren = Image.open(render_p).convert('RGB')
    W, H = ren.size
    k = W / field
    pairs = []
    for f in data['figures']:
        if f['leaf'] != leaf:
            continue
        s = f['pxPerMm']
        ox, oy = f['originPx']
        x0, y0, x1, y1 = f['cropPx']
        m = 4 * s  # 4 mm margin
        x0, y0, x1, y1 = x0 - m, y0 - m, x1 + m, y1 + m

        def to_render(px, py):
            X, Y = (px - ox) / s, -(py - oy) / s  # sheet mm
            return W / 2 + (X - cx) * k, H / 2 - (Y - cy) * k

        a = scan.crop(tuple(int(round(v)) for v in (x0, y0, x1, y1)))
        rx0, ry0 = to_render(x0, y0)
        rx1, ry1 = to_render(x1, y1)
        b = ren.crop(tuple(int(round(v)) for v in (rx0, ry0, rx1, ry1))).resize(a.size, Image.LANCZOS)
        gap, top = 24, 56
        c = Image.new('RGB', (a.width * 2 + gap, a.height + top), 'white')
        c.paste(a, (0, top))
        c.paste(b, (a.width + gap, top))
        d = ImageDraw.Draw(c)
        d.text((4, 8), f"{f['name']} · 芥子园(刻本)", fill='black', font=font(26))
        d.text((a.width + gap + 4, 8), '画笔(白云浓墨)', fill='black', font=font(26))
        # 10 mm scale bar
        d.line([(8, c.height - 12), (8 + 10 * s, c.height - 12)], fill=(200, 40, 40), width=3)
        c.save(out / f"miao_{f['name']}.png")
        pairs.append(c)
    Hh = max(p.height for p in pairs)
    row = Image.new('RGB', (sum(p.width for p in pairs) + 40 * (len(pairs) - 1), Hh), 'white')
    x = 0
    for p in pairs:
        row.paste(p, (x, 0))
        x += p.width + 40
    row.save(out / f'miao_{leaf}.png')
    print(out / f'miao_{leaf}.png', row.size)


main()
