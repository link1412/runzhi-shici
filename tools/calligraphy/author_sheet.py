"""Authoring sheets for strokes.txt: each glyph's ink on a percent grid (x, y of
its crop, 0..100), the skeleton in red, so waypoints can be read off by eye.

    python3 tools/calligraphy/author_sheet.py [stem ...]       (CALLI_POEM=yongmei for 咏梅)
"""
from __future__ import annotations

import sys

import numpy as np
from PIL import Image, ImageDraw
from skimage.morphology import skeletonize

from common import OUT, density, font, items, stem

PER = 3


def panel(it: dict) -> Image.Image:
    d = density(it)
    h, w = d.shape
    sk = skeletonize(d > 0.35)
    m = 40  # margin for labels
    img = np.full((h, w, 3), 255, np.float32)
    img *= (1 - 0.8 * d)[..., None]
    img[sk] = (230, 30, 30)
    im = Image.new("RGB", (w + 2 * m, h + 2 * m), (255, 255, 255))
    im.paste(Image.fromarray(img.astype(np.uint8)), (m, m))
    dr = ImageDraw.Draw(im)
    f = font(14)
    for p in range(0, 101, 5):
        x = m + p / 100 * (w - 1)
        y = m + p / 100 * (h - 1)
        col = (90, 140, 255) if p % 10 == 0 else (200, 215, 255)
        dr.line([(x, m), (x, m + h)], fill=col, width=1)
        dr.line([(m, y), (m + w, y)], fill=col, width=1)
        if p % 10 == 0:
            dr.text((x - 7, 4), str(p), fill=(40, 70, 200), font=f)
            dr.text((x - 7, m + h + 6), str(p), fill=(40, 70, 200), font=f)
            dr.text((4, y - 8), str(p), fill=(40, 70, 200), font=f)
            dr.text((m + w + 6, y - 8), str(p), fill=(40, 70, 200), font=f)
    dr.text((m + 4, m + 2), stem(it), fill=(0, 120, 0), font=font(22))
    return im


def single(its) -> None:
    out = OUT / "author1"
    out.mkdir(parents=True, exist_ok=True)
    for it in its:
        p = panel(it)
        k = 820 / p.height
        p.resize((int(p.width * k), int(p.height * k)), Image.LANCZOS).save(out / f"{stem(it)}.png")


def main() -> None:
    if sys.argv[1:2] == ["--single"]:
        sel = set(sys.argv[2:])
        single([it for it in items() if not sel or stem(it) in sel])
        return
    sel = set(sys.argv[1:])
    its = [it for it in items() if not sel or stem(it) in sel]
    out = OUT / "author"
    out.mkdir(parents=True, exist_ok=True)
    for k in range(0, len(its), PER):
        ps = [panel(it) for it in its[k : k + PER]]
        W = sum(p.width for p in ps)
        H = max(p.height for p in ps)
        sheet = Image.new("RGB", (W, H), (255, 255, 255))
        x = 0
        for p in ps:
            sheet.paste(p, (x, 0))
            x += p.width
        name = "_".join(stem(it).split("_")[0] for it in its[k : k + PER])
        sheet.save(out / f"a_{name}.png")
        print(out / f"a_{name}.png", sheet.size)


if __name__ == "__main__":
    main()
