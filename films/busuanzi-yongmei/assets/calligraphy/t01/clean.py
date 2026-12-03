"""Clean M1 (毛泽东手书《卜算子·咏梅》, 一九六二年一月作; 中央档案馆, published by 国家档案局 2013-12-05 and 中新网
2013-12-16): take the semi-transparent 「中央档案馆」 watermark off the four 450 px pages and turn them into ink
density on one sheet.

    python3 -I films/busuanzi-yongmei/assets/calligraphy/t01/clean.py

The watermark is the same image on every page (an embossed caption: a white body over a black drop shadow), set a
few px higher on the shorter pages. Its two layers are measured on the paper of all four pages (where a page has
no ink there): per pixel the white layer's opacity αw and the black shadow's αb, from the three channels' offset
from the paper (D_c = αw·(255 − P_c) − αb·P_c, least squares). Where ink runs under it, the composite is
inverted: in = (out − 255·αw) / (1 − αw − αb). Nothing is painted in: what comes back is the ink the scan holds
under the watermark (the white layer is at most ~0.8 opaque, so the ink under it is still there, lifted). On
paper the remaining faint outline is lighter than the paper, so it has no density. 

Outputs (this directory): clean/p{1..4}.png (the cleaned page, RGB), clean/p{1..4}_density.png (ink density,
0 = paper, 255 = darkest ink), clean/watermark.png (the measured αw, αb and footprint), clean/review_p{k}.jpg
(the watermark band before and after, 2×), clean/sheet_density.png (the four pages side by side, right to left,
as the segmentation's sheet). Deterministic.
"""
from __future__ import annotations

import glob
import json
import warnings
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "raw"
OUT = HERE / "clean"
PAGES = [1, 2, 3, 4]
INK_T = 115  # mean-channel value below which a pixel is surely ink (the watermark's shadow never gets this dark)
OFFS = {1: 0.0, 2: -3.25, 3: -4.0, 4: -4.75}  # the watermark's vertical offset from page 1's (measured: wm_fit)
BAND = (335, 445, 25, 425)  # where it is (page 1 rows, columns)
H0 = 636  # page 1's height: the frame the watermark is measured in
SHEET_GAP = 0  # px between pages on the sheet
EVIDENCE = 0.3  # inverted density under the letters that says the scan has ink there
CORE = 0.55  # a trace under the footprint that never gets this dark is the watermark's residue
FLOOR = 0.14  # density under the footprint below which it is the watermark's residue, not ink


def page_path(p: int) -> Path:
    return Path(glob.glob(str(RAW / f"mao_yongmei_zydag_1962-01_p{p}_chinanews_*.jpg"))[0])


def load(p: int) -> np.ndarray:
    return np.asarray(Image.open(page_path(p)).convert("RGB")).astype(np.float32)


def paper_of(a: np.ndarray, ink: np.ndarray, size=41) -> np.ndarray:
    """the paper under everything: a median of the page with the ink taken out (nearest paper fills it)"""
    bg = np.empty_like(a)
    hole = ndi.binary_dilation(ink, iterations=2)
    _, (iy, ix) = ndi.distance_transform_edt(hole, return_indices=True)
    for c in range(3):
        bg[..., c] = ndi.median_filter(a[..., c][iy, ix], size=size)
    return bg


def shift_rows(m: np.ndarray, dy: float, h: int) -> np.ndarray:
    """page-1 frame → a page whose watermark sits dy rows lower (dy < 0: higher)"""
    return ndi.shift(m, (dy,) + (0,) * (m.ndim - 1), order=1, mode="constant")[:h]


def measure(pages: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """the watermark's offset from paper (median over the pages' paper), then αw, αb and its footprint"""
    stack = np.full((len(pages), H0, pages[1].shape[1], 3), np.nan, np.float32)
    for i, (p, a) in enumerate(pages.items()):
        ink = a.mean(2) < INK_T
        D = a - paper_of(a, ink)
        h = a.shape[0]
        Dp = np.pad(D, ((0, H0 - h), (0, 0), (0, 0)), mode="edge")
        ok = np.pad(~ndi.binary_dilation(ink, iterations=2), ((0, H0 - h), (0, 0)))
        back = np.stack([ndi.shift(Dp[..., c], (-OFFS[p], 0), order=1, mode="nearest") for c in range(3)], -1)
        okb = ndi.shift(ok.astype(np.float32), (-OFFS[p], 0), order=1) > 0.99
        back[~okb] = np.nan
        stack[i] = back
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        T = np.nanmedian(stack, 0)
    T = np.where(np.isfinite(T), T, 0.0)
    P = np.median(np.stack([np.median(a[50:300, 150:300].reshape(-1, 3), 0) for a in pages.values()]), 0)
    A = np.stack([255 - P, -P], 1)
    al = T @ np.linalg.pinv(A).T
    aw, ab = al[..., 0], al[..., 1]
    band = np.zeros(aw.shape, bool)
    y0, y1, x0, x1 = BAND
    band[y0:y1, x0:x1] = True
    M = ndi.binary_dilation(((ndi.gaussian_filter(aw, 0.7) > 0.18) | (ndi.gaussian_filter(ab, 0.7) > 0.06)) & band,
                            iterations=1)
    aw = np.where(M, np.clip(aw, 0, 0.92), 0).astype(np.float32)
    ab = np.where(M, np.clip(ab, 0, 0.6), 0).astype(np.float32)
    return aw, ab, M, T


def fill_seams(d: np.ndarray, reach=(1, 2)) -> np.ndarray:
    """a pixel lighter than the ink on both sides of it (N–S, E–W or a diagonal, at 1 or 2 px) is lifted to the
    lighter of those two sides"""
    out = d.copy()
    pad = max(reach)
    q = np.pad(d, pad, mode="edge")
    H, W = d.shape
    at = lambda dy, dx: q[pad + dy : pad + dy + H, pad + dx : pad + dx + W]
    for r in reach:
        for dy, dx in ((r, 0), (0, r), (r, r), (r, -r)):
            both = np.minimum(at(dy, dx), at(-dy, -dx))
            out = np.where(both > d + 0.2, np.maximum(out, both), out)
    return out


def density_of(a: np.ndarray, bg: np.ndarray, ink0: float) -> np.ndarray:
    """0 = paper … 1 = the page's darkest ink, from the luminance against the paper under it"""
    l = a @ np.array([0.299, 0.587, 0.114], np.float32)
    lb = bg @ np.array([0.299, 0.587, 0.114], np.float32)
    return np.clip((lb - l - 6) / np.maximum(lb - ink0 - 6, 1), 0, 1)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    pages = {p: load(p) for p in PAGES}
    aw, ab, M, T = measure(pages)
    vis = np.concatenate([np.clip(aw * 255, 0, 255), np.clip(ab * 255 * 2.5, 0, 255), M * 255.0], 0)
    Image.fromarray(vis[np.r_[320:460, H0 + 320:H0 + 460, 2 * H0 + 320:2 * H0 + 460]].astype(np.uint8)).save(
        OUT / "watermark.png")
    stats = {}
    dens = {}
    for p, a in pages.items():
        h = a.shape[0]
        w, b = shift_rows(aw, OFFS[p], h), shift_rows(ab, OFFS[p], h)
        Mk = shift_rows(M.astype(np.float32), OFFS[p], h) > 0.01
        inv = (a - 255 * w[..., None]) / np.maximum(1 - w - b, 0.08)[..., None]
        clean = np.where(Mk[..., None], np.clip(inv, 0, 255), a)
        ink = clean.mean(2) < INK_T
        bg = paper_of(clean, ink)
        ink0 = float(np.percentile(clean.mean(2)[ink], 3))
        d = density_of(clean, bg, ink0)
        # under the footprint the watermark's outline leaves a faint residue (its edges are sharper than the
        # measured layers, and each page sits a fraction of a px off the others): below FLOOR it is not ink; and a
        # faint trace that lies wholly in the footprint and nowhere reaches true ink darkness (CORE) is the outline
        # of the watermark's own letters, not a stroke (a hairline of Mao's runs on out of the footprint)
        d = np.where(Mk & (d < FLOOR), 0, d)
        lab, n = ndi.label(d > 0, np.ones((3, 3)))
        if n:
            idx = np.arange(1, n + 1)
            peak = ndi.maximum(d, lab, idx)
            inside = ndi.minimum(Mk.astype(np.uint8), lab, idx) > 0
            residue = np.isin(lab, idx[(peak < CORE) & inside])
            d = np.where(residue, 0, d)
        # the seams the letters' edges leave across a stroke: where the letters are (L) the inversion divides by
        # little, and a fraction of a px of misregistration leaves a lighter hairline through the ink. A pixel
        # lighter than the ink on both sides of it (along N–S, E–W or a diagonal, 1–2 px off; 3 px where the scan
        # itself shows some ink there) is raised to the lighter of those two sides; and inside a stroke (its 3×3
        # median well into the ink) a pixel is raised to that median. Only ever raised, never past a stroke's edge
        L = ndi.binary_dilation(Mk & ((w > 0.2) | (b > 0.1)), iterations=1) & Mk
        d = np.where(L, fill_seams(d, (1, 2)), d)
        d = np.where(L & (d >= EVIDENCE), fill_seams(d, (3,)), d)
        med = ndi.median_filter(d, size=3)
        d = np.where(L & (med > 0.6), np.maximum(d, med), d)
        render = bg - (bg - ink0) * d[..., None]
        clean = np.where(Mk[..., None], render, clean)
        dens[p] = d
        Image.fromarray(np.clip(clean, 0, 255).astype(np.uint8)).save(OUT / f"p{p}.png")
        Image.fromarray(np.round(d * 255).astype(np.uint8)).save(OUT / f"p{p}_density.png")
        y0, y1 = int(BAND[0] + OFFS[p]) - 12, int(BAND[1] + OFFS[p]) + 12
        rv = np.concatenate([a[y0:y1], clean[y0:y1]], 0).astype(np.uint8)
        im = Image.fromarray(rv)
        im.resize((im.width * 2, im.height * 2), Image.LANCZOS).save(OUT / f"review_p{p}.jpg", quality=88)
        stats[p] = dict(size=[a.shape[1], h], offset=OFFS[p], footprint_px=int(Mk.sum()),
                        ink_under_watermark_px=int((Mk & (d > 0.35)).sum()), ink0=round(ink0, 1),
                        max_alpha_white_on_ink=round(float(w[Mk & (d > 0.35)].max(initial=0)), 3))
    # the sheet: pages right to left (page 1 rightmost), tops aligned
    Wp = pages[1].shape[1]
    sheet = np.zeros((H0, len(PAGES) * Wp + (len(PAGES) - 1) * SHEET_GAP), np.uint8)
    for i, p in enumerate(PAGES):
        x = (len(PAGES) - 1 - i) * (Wp + SHEET_GAP)
        sheet[: dens[p].shape[0], x : x + Wp] = np.round(dens[p] * 255)
    Image.fromarray(sheet).save(OUT / "sheet_density.png")
    (OUT / "clean.json").write_text(json.dumps(dict(
        sources={p: page_path(p).name for p in PAGES}, page_width=Wp, sheet_gap=SHEET_GAP,
        sheet="page k's pixel (x, y) is sheet (x + (4 − k)·(page_width + gap), y)",
        watermark=dict(model="out = in·(1 − αw − αb) + 255·αw", offsets=OFFS, pages=stats)),
        ensure_ascii=False, indent=1))
    print(json.dumps(stats, indent=1))


if __name__ == "__main__":
    main()
