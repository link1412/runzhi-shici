"""Review sheets for T09's writing order: per glyph, its brush paths coloured by
time (blue → red) over the faint ink, each movement's start numbered, arrows
along it; beside it the arrival map in the same colours. → out/calli/review/"""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw

from common import OUT, font

SS = 2  # supersample for drawing
PANEL_H = 360
PER_ROW = 4
ROWS = 3


def cmap(u: float) -> tuple[int, int, int]:
    """blue → cyan → yellow → red"""
    u = float(np.clip(u, 0, 1))
    stops = [(0.0, (40, 70, 230)), (0.33, (20, 190, 220)), (0.66, (240, 200, 30)), (1.0, (225, 30, 30))]
    for (u0, c0), (u1, c1) in zip(stops, stops[1:]):
        if u <= u1:
            f = (u - u0) / (u1 - u0)
            return tuple(int(c0[i] + (c1[i] - c0[i]) * f) for i in range(3))
    return stops[-1][1]


LUT = np.array([cmap(i / 255) for i in range(256)], np.uint8)


def glyph_panels(name: str, it: dict, r: dict) -> Image.Image:
    d = r["d"]
    H, W = d.shape
    T = r["raw"]
    k = PANEL_H * SS / H
    # left: paths over the ink
    base = (255 - 70 * d[..., None].repeat(3, 2)).astype(np.uint8)
    im = Image.fromarray(base).resize((int(W * k), int(H * k)), Image.LANCZOS)
    dr = ImageDraw.Draw(im)
    for p in r["paths"]:
        xy = p.xy * k
        u = p.t / T
        for i in range(len(xy) - 1):
            dash = p.air[i] and (i // 3) % 2
            if dash:
                continue
            dr.line([tuple(xy[i]), tuple(xy[i + 1])], fill=cmap(u[i]), width=3 * SS if not p.air[i] else 2 * SS)
        # arrows every ~45 display px
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
        step = 45 * SS
        for sa in np.arange(step * 0.6, s[-1] - 10 * SS, step):
            i = int(np.searchsorted(s, sa))
            i = min(max(i, 1), len(xy) - 2)
            a, b = xy[i - 1], xy[i + 1]
            v = b - a
            n = np.hypot(*v)
            if n < 1e-6:
                continue
            v /= n
            q = np.array([-v[1], v[0]])
            tip = xy[i] + v * 6 * SS
            dr.polygon([tuple(tip), tuple(xy[i] - v * 5 * SS + q * 5 * SS), tuple(xy[i] - v * 5 * SS - q * 5 * SS)],
                       fill=cmap(u[i]))
    f = font(13 * SS)
    for n, p in enumerate(r["paths"], 1):
        x, y = p.xy[0] * k
        R = 9 * SS
        dr.ellipse([x - R, y - R, x + R, y + R], fill=(255, 255, 255), outline=cmap(p.t[0] / T), width=2 * SS)
        dr.text((x, y), str(n), fill=(0, 0, 0), font=f, anchor="mm")
    left = im.resize((im.width // SS, im.height // SS), Image.LANCZOS)

    # right: arrival
    A = r["A"]
    u = np.where(np.isfinite(A), A / T, 0)
    rgb = LUT[np.clip(u * 255, 0, 255).astype(int)].astype(np.float32)
    a = np.clip(d, 0, 1)[..., None]
    paper = np.full_like(rgb, 255)
    img = paper * (1 - a) + rgb * a
    right = Image.fromarray(img.astype(np.uint8)).resize(left.size, Image.LANCZOS)

    lab = 26
    out = Image.new("RGB", (left.width * 2 + 6, left.height + lab), (255, 255, 255))
    out.paste(left, (0, lab))
    out.paste(right, (left.width + 6, lab))
    dr = ImageDraw.Draw(out)
    dr.text((4, 3), f"{name}  {len(r['paths'])} 笔  {r.get('dur', 0):.2f}s", fill=(0, 0, 0), font=font(17))
    return out


def sheets(res: dict) -> None:
    out = OUT / "review"
    out.mkdir(parents=True, exist_ok=True)
    panels = [(name, glyph_panels(name, it, r)) for name, (it, r) in res.items()]
    for name, p in panels:
        p.save(out / f"g_{name}.png")
    per = PER_ROW * ROWS
    for k in range(0, len(panels), per):
        chunk = panels[k : k + per]
        cw = max(p.width for _, p in chunk) + 14
        ch = max(p.height for _, p in chunk) + 14
        rows = (len(chunk) + PER_ROW - 1) // PER_ROW
        sheet = Image.new("RGB", (cw * min(PER_ROW, len(chunk)), ch * rows), (236, 238, 242))
        for i, (_, p) in enumerate(chunk):
            sheet.paste(p, ((i % PER_ROW) * cw + 7, (i // PER_ROW) * ch + 7))
        a, b = chunk[0][0].split("_")[0], chunk[-1][0].split("_")[0]
        sheet.save(out / f"sheet_{a}-{b}.png")
        print(out / f"sheet_{a}-{b}.png")
