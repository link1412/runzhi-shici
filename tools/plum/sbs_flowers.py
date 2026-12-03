"""圈花 / 点花 / 生枝 side by side (画笔 B5): crops of the manual's pages over the lab's renders, at one scale.

    python3 -I tools/plum/sbs_flowers.py <pairs.json> <out.png>

pairs.json: {"pxPerMm": 10, "scanPxPerMm": 11.826, "pairs": [{"label": "...",
  "scan": {"file": "p09_0.jpg", "box": [x0, y0, x1, y1]},             (full-resolution scan px)
  "render": {"file": "quan.png", "view": [cx, cy, field], "box": [x0, y0, x1, y1]}}, ...]}  (sheet mm, y up)
Each column: the scan's crop above (scaled to pxPerMm), the render's crop below (the same).
"""

import json
import sys

from PIL import Image, ImageDraw, ImageFont


def main():
    cfg = json.load(open(sys.argv[1]))
    k = cfg['pxPerMm']
    cols = []
    for p in cfg['pairs']:
        s = p['scan']
        im = Image.open(s['file']).convert('L').crop(tuple(s['box']))
        f = k / cfg.get('scanPxPerMm', 11.826)
        top = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.LANCZOS)
        r = p['render']
        ren = Image.open(r['file']).convert('L')
        cx, cy, field = r['view']
        q = ren.width / field
        x0, y0, x1, y1 = r['box']
        box = (round(ren.width / 2 + (x0 - cx) * q), round(ren.height / 2 - (y1 - cy) * q),
               round(ren.width / 2 + (x1 - cx) * q), round(ren.height / 2 - (y0 - cy) * q))
        bot = ren.crop(box)
        bot = bot.resize((max(1, round(bot.width * k / q)), max(1, round(bot.height * k / q))), Image.LANCZOS)
        cols.append((p['label'], top, bot))
    pad, lab = 8, 18
    W = sum(max(t.width, b.width) for _, t, b in cols) + pad * (len(cols) + 1)
    H = lab + max(t.height for _, t, _ in cols) + pad + max(b.height for _, _, b in cols) + 2 * pad
    out = Image.new('L', (W, H), 255)
    d = ImageDraw.Draw(out)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/STHeiti Medium.ttc', 13)
    except OSError:
        font = ImageFont.load_default()
    x = pad
    rowB = lab + max(t.height for _, t, _ in cols) + pad
    for label, t, b in cols:
        w = max(t.width, b.width)
        d.text((x, 2), label, fill=0, font=font)
        out.paste(t, (x + (w - t.width) // 2, lab))
        out.paste(b, (x + (w - b.width) // 2, rowB))
        x += w + pad
    out.save(sys.argv[2])
    print(sys.argv[2], out.size)


main()
