"""T01 for 《卜算子·咏梅》: segment Mao's manuscript M1 (cleaned by clean.py) into glyphs and punctuation, with an
ink mask and an ink density map per item (4× the scan) and an index with Mao's layout.

    python3 -I films/busuanzi-yongmei/assets/calligraphy/t01/clean.py      # first: the watermark off, the pages as density
    python3 -I films/busuanzi-yongmei/assets/calligraphy/t01/segment.py

The manuscript is four pages of 行草 (450 px wide scans). They are laid side by side as one sheet, right to left
(page 1 rightmost), tops aligned: page k's pixel (x, y) is the sheet's (x + (4 − k)·450, y). Every coordinate in
index.json is in sheet px ("scan px"), like 浪淘沙's B/W scan.

What is written and where is read by eye (the 450 px scans, checked against a photographed book plate of the same
manuscript): ITEMS gives each glyph a rectangle on its page; every ink component goes to the rectangle that holds
most of it (EXCLUDE holds what the film does not write: the preface 仿陆游，反其意而用之。, the 附陆游卜算子咏梅词一首
note, the page numbers). Where Mao's brush ran on from one character into the next in one stroke, CUTS gives a short
line across the thread; the ink on either side goes to its own glyph (split = "cut"). FORCE hands a component to a
glyph whatever the rectangles say (a thread that leaves its glyph's box).

Ink: density > CORE is a glyph's body; the faint edge (density > EDGE) within 1.5 px of a body goes with the body it
borders; anything fainter or further off is paper (the paper's foxing and dust). Specks under SPECK px further than
SPECK_GAP px from their glyph's own ink are paper too (listed in segmentation.json).

Outputs (this directory): glyphs/NN_字.png (ink mask, 4×), density/NN_字.png (ink density, 4×), index.json,
segmentation.json, labels.png (per page, the owner of every ink pixel), sheet_columns.png, sheet_glyphs.png,
sheet_density.png.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
CLEAN = HERE / "clean"
SCALE = 4
MARGIN = 12
PAGE_W = 450
PAGES = [1, 2, 3, 4]
CORE = 0.30
EDGE = 0.03
SPECK, SPECK_GAP = 3, 5
FONT = "/System/Library/Fonts/STHeiti Medium.ttc"

# (page, column, char, kind, rect x0, y0, x1, y1 on the page). Columns are numbered over the whole manuscript in
# reading order, counting only the columns the film writes from (1 卜算子, 2 咏梅, 3 风雨送春归，…, 13 the date).
ITEMS = [
    # page 1: 卜算子 | 咏梅 (仿陆游 below it, and the next column 反其意而用之。, are the preface) | 风雨送春归， | 飞雪迎春到。
    (1, 1, "卜", "glyph", (345, 8, 432, 210)),
    (1, 1, "算", "glyph", (295, 195, 447, 352)),
    (1, 1, "子", "glyph", (340, 352, 447, 458)),
    (1, 2, "咏", "glyph", (272, 62, 332, 136)),
    (1, 2, "梅", "glyph", (245, 136, 336, 250)),
    (1, 3, "风", "glyph", (95, 8, 205, 122)),
    (1, 3, "雨", "glyph", (85, 122, 200, 225)),
    (1, 3, "送", "glyph", (100, 222, 195, 320)),
    (1, 3, "春", "glyph", (80, 320, 190, 452)),
    (1, 3, "归", "glyph", (85, 440, 210, 636)),
    (1, 3, "，", "punct", (203, 600, 225, 636)),
    (1, 4, "飞", "glyph", (3, 15, 100, 162)),
    (1, 4, "雪", "glyph", (3, 162, 100, 300)),
    (1, 4, "迎", "glyph", (3, 300, 95, 392)),
    (1, 4, "春", "glyph", (3, 392, 95, 512)),
    (1, 4, "到", "glyph", (3, 512, 90, 636)),
    (1, 4, "。", "punct", (63, 604, 88, 636)),
    # page 2: 已是悬崖百丈冰， | 犹有花枝俏。 | 俏也不争春， | 只把春来
    (2, 5, "已", "glyph", (380, 15, 410, 55)),
    (2, 5, "是", "glyph", (360, 55, 445, 215)),
    (2, 5, "悬", "glyph", (335, 215, 445, 355)),
    (2, 5, "崖", "glyph", (350, 350, 420, 470)),
    (2, 5, "百", "glyph", (370, 466, 415, 522)),
    (2, 5, "丈", "glyph", (355, 522, 440, 592)),
    (2, 5, "冰", "glyph", (360, 592, 418, 636)),
    (2, 5, "，", "punct", (418, 610, 440, 636)),
    (2, 6, "犹", "glyph", (250, 10, 350, 160)),
    (2, 6, "有", "glyph", (285, 175, 345, 262)),
    (2, 6, "花", "glyph", (255, 262, 350, 405)),
    (2, 6, "枝", "glyph", (245, 405, 350, 540)),
    (2, 6, "俏", "glyph", (245, 540, 322, 636)),
    (2, 6, "。", "punct", (322, 610, 345, 636)),
    (2, 7, "俏", "glyph", (155, 100, 250, 295)),
    (2, 7, "也", "glyph", (180, 295, 240, 350)),
    (2, 7, "不", "glyph", (170, 350, 240, 412)),
    (2, 7, "争", "glyph", (165, 412, 235, 535)),
    (2, 7, "春", "glyph", (170, 540, 232, 636)),
    (2, 7, "，", "punct", (233, 610, 250, 636)),
    (2, 8, "只", "glyph", (10, 15, 130, 128)),
    (2, 8, "把", "glyph", (5, 128, 130, 268)),
    (2, 8, "春", "glyph", (35, 268, 120, 385)),
    (2, 8, "来", "glyph", (50, 385, 150, 620)),
    # page 3: 报。待到山花 | 烂漫时， | 她在丛中
    (3, 9, "报", "glyph", (295, 5, 440, 295)),
    (3, 9, "。", "punct", (410, 265, 435, 290)),
    (3, 9, "待", "glyph", (345, 290, 410, 368)),
    (3, 9, "到", "glyph", (345, 368, 410, 455)),
    (3, 9, "山", "glyph", (345, 465, 425, 522)),
    (3, 9, "花", "glyph", (345, 522, 430, 630)),
    (3, 10, "烂", "glyph", (195, 25, 300, 180)),
    (3, 10, "漫", "glyph", (195, 200, 340, 350)),
    (3, 10, "时", "glyph", (155, 350, 335, 636)),
    (3, 10, "，", "punct", (330, 560, 348, 600)),
    (3, 11, "她", "glyph", (20, 15, 190, 175)),
    (3, 11, "在", "glyph", (100, 128, 155, 205)),
    (3, 11, "丛", "glyph", (15, 205, 190, 465)),
    (3, 11, "中", "glyph", (40, 450, 150, 636)),
    # page 4: 笑。 | 一九六二年一月作 (the date; 附陆游卜算子咏梅词一首 left of it)
    (4, 12, "笑", "glyph", (330, 10, 435, 185)),
    (4, 12, "。", "punct", (395, 188, 432, 222)),
    (4, 13, "一", "glyph", (385, 268, 420, 284)),
    (4, 13, "九", "glyph", (390, 284, 425, 303)),
    (4, 13, "六", "glyph", (380, 303, 420, 334)),
    (4, 13, "二", "glyph", (390, 334, 420, 360)),
    (4, 13, "年", "glyph", (385, 360, 420, 440)),
    (4, 13, "一", "glyph", (385, 443, 420, 462)),
    (4, 13, "月", "glyph", (385, 462, 420, 515)),
    (4, 13, "作", "glyph", (370, 518, 435, 600)),
]

# what the film does not write (page, rect, what)
EXCLUDE = [
    (1, (418, 5, 450, 40), "page number 1"),
    (1, (225, 250, 340, 445), "preface 仿陆 (below 咏梅)"),
    (1, (225, 445, 447, 636), "preface 游，"),
    (1, (185, 80, 250, 598), "preface 反其意而用之。"),
    (2, (415, 5, 450, 40), "page number 2"),
    (2, (0, 0, 15, 15), "scan edge"),
    (3, (415, 5, 450, 40), "page number 3"),
    (4, (418, 8, 450, 45), "page number 4"),
    (4, (130, 60, 350, 636), "附陆游卜算子咏梅词一首"),
]

# where one stroke runs on into the next character: (page, polyline across the thread, what)
CUTS = [
    (1, [(388, 351), (396, 358), (404, 365)], "算 → 子: the right vertical of 算's 廾 runs down into 子's first bar"),
    (1, [(116, 120), (128, 132), (140, 152)], "风 → 雨: 风's left 撇 ends where 雨's first 横 starts"),
    (1, [(126, 336), (142, 320), (180, 314)], "送 → 春: 辶's rising sweep turns back down into 春"),
    (2, [(381, 515), (390, 521), (399, 528)], "百 → 丈: a thread from 百's foot into 丈"),
    (3, [(365, 363), (374, 371), (383, 379)], "待 → 到: a thread from 寺's hook into 至"),
]

# (page, x, y on a component, char of the item it goes to, why)
FORCE = [
    (3, 168, 500, "漫", "the hairline 漫's last stroke trails down to where 时 starts"),
]


def load_density(p: int) -> np.ndarray:
    return np.asarray(Image.open(CLEAN / f"p{p}_density.png"), np.float32) / 255.0


def raster_line(shape, pts, width=1.5) -> np.ndarray:
    """a polyline, width px thick"""
    H, W = shape
    m = np.zeros(shape, bool)
    yy, xx = np.mgrid[0:H, 0:W]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        vx, vy = x1 - x0, y1 - y0
        L2 = vx * vx + vy * vy
        t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / L2, 0, 1)
        dist = np.hypot(xx - (x0 + t * vx), yy - (y0 + t * vy))
        m |= dist <= width / 2 + 0.25
    return m


def segment_page(p: int, items: list[dict], log: dict) -> tuple[np.ndarray, np.ndarray]:
    d = load_density(p)
    H, W = d.shape
    core = d > CORE
    cutmask = np.zeros_like(core)
    for cp, pts, what in CUTS:
        if cp == p:
            cutmask |= raster_line(core.shape, pts)
    lab, n = ndi.label(core & ~cutmask, np.ones((3, 3)))
    rects = [(it["id"], it["rect"]) for it in items] + [(-(i + 1), r) for i, (ep, r, _) in enumerate(EXCLUDE) if ep == p]
    owner_of = np.zeros(n + 1, np.int32)
    sizes = ndi.sum(np.ones_like(d), lab, np.arange(n + 1)).astype(int)
    for c in range(1, n + 1):
        ys, xs = np.nonzero(lab == c)
        best, best_n, best_area = 0, 0, 1e18
        for rid, (x0, y0, x1, y1) in rects:
            k = int(((xs >= x0) & (xs < x1) & (ys >= y0) & (ys < y1)).sum())  # pixels inside: the most wins
            area = (x1 - x0) * (y1 - y0)
            if k > best_n or (k == best_n and k > 0 and area < best_area):
                best, best_n, best_area = rid, k, area
        owner_of[c] = best
    for fp, x, y, ch, why in FORCE:
        if fp == p and lab[y, x]:
            target = [it for it in items if it["char"] == ch]
            assert len(target) == 1, (p, ch)
            owner_of[lab[y, x]] = target[0]["id"]
            log["forced"].append(dict(page=p, at=[x, y], to=ch, why=why))
    own = owner_of[lab]
    own[lab == 0] = 0
    # the cut lines' own ink: to the piece it touches most
    cy, cx = np.nonzero(core & cutmask)
    if len(cy):
        _, (iy, ix) = ndi.distance_transform_edt(own == 0, return_indices=True)
        own[cy, cx] = own[iy[cy, cx], ix[cy, cx]]
    # specks: small pieces far from their glyph's own (larger) ink are the paper's
    for c in range(1, n + 1):
        o = owner_of[c]
        if o <= 0 or sizes[c] >= SPECK:
            continue
        big = np.isin(lab, [k for k in range(1, n + 1) if owner_of[k] == o and sizes[k] >= SPECK])
        if not big.any():
            continue
        dist = ndi.distance_transform_edt(~big)
        if dist[lab == c].min() > SPECK_GAP:
            own[lab == c] = 0
            ys, xs = np.nonzero(lab == c)
            log["specks"].append(dict(page=p, at=[int(xs.mean()), int(ys.mean())], px=int(sizes[c]),
                                      near=[it["char"] for it in items if it["id"] == o][0]))
    for c in range(1, n + 1):
        if owner_of[c] == 0:
            ys, xs = np.nonzero(lab == c)
            log["unclaimed"].append(dict(page=p, at=[int(xs.mean()), int(ys.mean())], px=int(sizes[c])))
    # the faint edge: to the nearest body within 1.5 px
    body = own > 0
    dist, (iy, ix) = ndi.distance_transform_edt(~body, return_indices=True)
    edge = (~body) & (d > EDGE) & (dist <= 1.5)
    own = np.where(edge, own[iy, ix], own)
    own = np.where(own < 0, 0, own)  # excluded text is paper to us
    for it in items:
        m = own == it["id"]
        assert m.any(), f"no ink for {it['n']} {it['char']}"
    for cp, pts, what in CUTS:
        if cp != p:
            continue
        line = raster_line(core.shape, pts, 3.0)
        touched = sorted({int(o) for o in np.unique(own[line & core]) if o > 0})
        for it in items:
            if it["id"] in touched:
                it["split"] = "cut"
        log["cuts"].append(dict(page=p, line=pts, what=what, items=[i for i in touched]))
    return own, d


def upscale(a: np.ndarray, mask: bool) -> Image.Image:
    im = Image.fromarray(np.uint8(np.clip(np.round(a), 0, 255)), "L")
    im = im.resize((im.width * SCALE, im.height * SCALE), Image.Resampling.LANCZOS)
    before = np.array(im)
    after = np.array(im.filter(ImageFilter.GaussianBlur(0.45)))
    if mask:
        after = np.where(before >= 128, np.maximum(after, 128), np.minimum(after, 127))
    after[before < 3] = 0
    after[after > 252] = 255
    return Image.fromarray(after.astype(np.uint8), "L")


def stem(it: dict) -> str:
    return f"{it['n']:02d}_{it['char']}" if it["kind"] == "glyph" else f"{it['n']:02d}_p1"


def font(size):
    return ImageFont.truetype(FONT, size)


def main() -> None:
    for sub in ("glyphs", "density"):
        (HERE / sub).mkdir(exist_ok=True)
        for f in (HERE / sub).glob("*.png"):
            f.unlink()
    items = []
    n_glyph = 0
    for i, (p, col, ch, kind, rect) in enumerate(ITEMS, 1):
        if kind == "glyph":
            n_glyph += 1
        items.append(dict(id=i, page=p, col=col, char=ch, kind=kind, rect=rect, split="clean",
                          n=n_glyph if kind == "glyph" else None))
    # punctuation takes the number of the glyph it follows (as 浪淘沙's NN_p1)
    last = 0
    for it in items:
        if it["kind"] == "glyph":
            last = it["n"]
        else:
            it["n"] = last
    log = dict(cuts=[], forced=[], specks=[], unclaimed=[])
    pages = {}
    for p in PAGES:
        its = [it for it in items if it["page"] == p]
        pages[p] = segment_page(p, its, log)
    labels = np.zeros((max(v[0].shape[0] for v in pages.values()), PAGE_W * len(PAGES)), np.uint16)
    for p, (own, d) in pages.items():
        labels[: own.shape[0], (4 - p) * PAGE_W : (5 - p) * PAGE_W] = own
    Image.fromarray(labels).save(HERE / "labels.png")

    index = []
    for it in items:
        own, d = pages[it["page"]]
        m = own == it["id"]
        ys, xs = np.nonzero(m)
        ox = (4 - it["page"]) * PAGE_W
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        Hp, Wp = d.shape
        cx0, cy0 = max(x0 - MARGIN, 0), max(y0 - MARGIN, 0)
        cx1, cy1 = min(x1 + MARGIN, Wp), min(y1 + MARGIN, Hp)
        w = np.where(m, d, 0)
        cw = w[cy0:cy1, cx0:cx1]
        alpha = np.clip(cw / 0.45, 0, 1) * 255
        s = stem(it)
        upscale(alpha, True).save(HERE / "glyphs" / f"{s}.png")
        upscale(cw * 255, False).save(HERE / "density" / f"{s}.png")
        wt = w[m]
        cx = float((xs * wt).sum() / wt.sum()) + ox
        cy = float((ys * wt).sum() / wt.sum())
        index.append(dict(
            id=it["id"], n=it["n"], char=it["char"], kind=it["kind"], col=it["col"], page=it["page"],
            split=it["split"], bbox=[int(x0 + ox), int(y0), int(x1 - x0), int(y1 - y0)],
            centroid=[round(cx, 4), round(cy, 4)], inkArea=int((d[m] > CORE).sum()),
            cropBox=[int(cx0 + ox), int(cy0), int(cx1 - cx0), int(cy1 - cy0)],
            file=f"glyphs/{s}.png", density=f"density/{s}.png"))
    (HERE / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1))
    (HERE / "segmentation.json").write_text(json.dumps(dict(
        sheet=f"page k's pixel (x, y) is the sheet's (x + (4 − k)·{PAGE_W}, y)", core=CORE, edge=EDGE,
        items=[dict(id=it["id"], page=it["page"], char=it["char"], rect=it["rect"]) for it in items],
        exclude=[dict(page=p, rect=r, what=w) for p, r, w in EXCLUDE], **log), ensure_ascii=False, indent=1))
    sheets(index, pages, labels)
    print(f"{sum(1 for i in index if i['kind'] == 'glyph')} glyphs, {sum(1 for i in index if i['kind'] != 'glyph')} "
          f"punctuation; cuts {len(log['cuts'])}, specks dropped {len(log['specks'])}, unclaimed {len(log['unclaimed'])}")


def sheets(index, pages, labels) -> None:
    # the pages with every item's bbox, number and character
    H = labels.shape[0]
    dens = np.zeros(labels.shape, np.float32)
    for p, (own, d) in pages.items():
        dens[: d.shape[0], (4 - p) * PAGE_W : (5 - p) * PAGE_W] = np.where(own > 0, d, d * 0.25)
    k = 2
    base = (255 - dens * 200).astype(np.uint8)
    rng = np.random.default_rng(5)
    cols = rng.integers(30, 200, (len(index) + 1, 3))
    rgb = np.stack([base] * 3, -1).astype(np.float32)
    tint = cols[labels].astype(np.float32)
    a = (labels > 0)[..., None] * 0.55
    rgb = rgb * (1 - a) + tint * a * (dens[..., None] * 0.7 + 0.3) + rgb * a * 0
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize((labels.shape[1] * k, H * k), Image.LANCZOS)
    dr = ImageDraw.Draw(im)
    f = font(16)
    for g in index:
        x, y, w, h = g["bbox"]
        c = tuple(int(v) for v in cols[g["id"]])
        dr.rectangle([x * k, y * k, (x + w) * k, (y + h) * k], outline=c, width=2 if g["split"] == "clean" else 4)
        lab = f"{g['id']}{g['char']}"
        dr.text((x * k + 2, y * k + 1), lab, fill=(200, 0, 0) if g["split"] == "cut" else (0, 0, 160), font=f)
    for p in PAGES[1:]:
        X = (4 - p + 1) * PAGE_W * k
        dr.line([(X, 0), (X, H * k)], fill=(160, 160, 160), width=2)
    im.save(HERE / "sheet_columns.png")

    def grid(kind: str, path: Path):
        cells = []
        for g in index:
            a = np.asarray(Image.open(HERE / g[kind]))
            t = Image.fromarray(255 - a)
            t.thumbnail((150, 190))
            cells.append((g, t))
        cw, ch = 160, 220
        per = 12
        rows = (len(cells) + per - 1) // per
        sheet = Image.new("RGB", (cw * per, ch * rows), (255, 255, 255))
        dr = ImageDraw.Draw(sheet)
        for i, (g, t) in enumerate(cells):
            X, Y = (i % per) * cw, (i // per) * ch
            sheet.paste(t, (X + (cw - t.width) // 2, Y + 24))
            dr.text((X + 4, Y + 2), f"{g['id']} {g['char']}", fill=(0, 0, 0), font=font(16))
            if g["split"] == "cut":
                dr.polygon([(X + cw - 18, Y), (X + cw, Y), (X + cw, Y + 18)], fill=(220, 30, 30))
        sheet.save(path)

    grid("file", HERE / "sheet_glyphs.png")
    grid("density", HERE / "sheet_density.png")


if __name__ == "__main__":
    main()
