# 卜算子·咏梅's covers: Mao's own title, his columns 1–2 (卜算子 咏梅) as on his page — each glyph's cleaned density
# (T01, 4× the scan) where he put it — laid large on a still of the film as ink: the paper under the strokes darkened
# toward 墨 (multiply, so the paper's tooth and colour stay under it); optionally a paper-coloured wash behind it where
# it crosses the picture (烘托, as the subtitles do).
#
# The still: the film without its 题画 and subtitles, on the mini (never locally), e.g.
#   PORT=5186 node tools/render.mjs stills --ts 30.0 --w 2560 --h 1440 \
#     --params "film=yongmei&animatic=painted&bake&clean&nosub&hide=ti" --name cov
# then (crop and title in the still's px; the cover is the crop's size unless --size)
#   python3 tools/calligraphy/cover.py out/stills/cov_30.0.png out/covers/ym_cover_4x3.jpg --crop 300,0,1920,1440 --title 323,70,1260
#   python3 tools/calligraphy/cover.py out/stills/cov_30.0.png out/covers/ym_cover_3x4.jpg --crop 0,0,1080,1440 --title 336,50,1230
import argparse, json, os
import numpy as np
from PIL import Image, ImageFilter

T01 = os.path.join(os.path.dirname(__file__), '../../films/busuanzi-yongmei/assets/calligraphy/t01')
# the title's glyphs (index.json ids) and the density's scale over the scan
TITLE = (1, 2, 3, 4, 5)
S = 4
PAPER = np.array([0.955, 0.94, 0.905], np.float32)
INK = np.array([0.075, 0.068, 0.062], np.float32)


def title_block():
    """the title's density (0..1), his columns 1–2 at S× the scan, cropped to the glyphs' boxes"""
    gl = [g for g in json.load(open(f'{T01}/index.json')) if g['id'] in TITLE]
    x0 = min(g['cropBox'][0] for g in gl); y0 = min(g['cropBox'][1] for g in gl)
    x1 = max(g['cropBox'][0] + g['cropBox'][2] for g in gl); y1 = max(g['cropBox'][1] + g['cropBox'][3] for g in gl)
    acc = np.zeros(((y1 - y0) * S, (x1 - x0) * S), np.float32)
    for g in gl:
        d = np.asarray(Image.open(f"{T01}/{g['density']}"), np.float32) / 255
        ox, oy = (g['cropBox'][0] - x0) * S, (g['cropBox'][1] - y0) * S
        win = acc[oy:oy + d.shape[0], ox:ox + d.shape[1]]
        np.maximum(win, d[:win.shape[0], :win.shape[1]], out=win)
    return acc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('still'); ap.add_argument('out')
    ap.add_argument('--crop', required=True, help='x,y,w,h in the still')
    ap.add_argument('--size', help='W,H of the cover (default: the crop)')
    ap.add_argument('--title', required=True, help="the block's centre x, top y, height (cover px)")
    ap.add_argument('--ink', type=float, default=0.92)
    ap.add_argument('--halo', type=float, default=0.0)
    a = ap.parse_args()

    x, y, w, h = map(int, a.crop.split(','))
    W, H = map(int, a.size.split(',')) if a.size else (w, h)
    bg = Image.open(a.still).convert('RGB').crop((x, y, x + w, y + h))
    if (W, H) != (w, h): bg = bg.resize((W, H), Image.LANCZOS)
    img = np.asarray(bg, np.float32) / 255

    d = title_block()
    cx, top, th = map(float, a.title.split(','))
    tw = d.shape[1] * th / d.shape[0]
    blk = np.asarray(Image.fromarray((d * 255).astype(np.uint8)).resize((round(tw), round(th)), Image.LANCZOS), np.float32) / 255
    D = np.zeros((H, W), np.float32)
    ox, oy = round(cx - tw / 2), round(top)
    bx0, by0 = max(0, -ox), max(0, -oy)
    bx1, by1 = min(blk.shape[1], W - ox), min(blk.shape[0], H - oy)
    D[oy + by0:oy + by1, ox + bx0:ox + bx1] = blk[by0:by1, bx0:bx1]

    if a.halo > 0:
        g = np.asarray(Image.fromarray((D * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(th * 0.035)), np.float32) / 255
        g = np.clip(g * 4, 0, 1)[..., None] * a.halo
        img = img * (1 - g) + PAPER * g
    k = np.clip(D * a.ink, 0, 1)[..., None]
    img = img * (1 - k + INK * k)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(a.out, quality=95)
    print(a.out, W, H, 'title', round(tw), round(th), 'at', ox, oy)


if __name__ == '__main__':
    main()
