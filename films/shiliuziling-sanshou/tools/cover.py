"""封面: 渲染器出的无字底图 + 宋体刻版题字。用法: cover.py  (读 out/cover/bg{34,43}, 写 out/cover/)"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]; D = ROOT/"out/cover"
TTC = "/System/Library/Fonts/Supplemental/Songti.ttc"
def face(style):
    for i in range(12):
        fam, st = ImageFont.truetype(TTC, 40, index=i).getname()
        if "SC" in fam and st == style: return i
    raise SystemExit("no face " + style)
def rgb(h): return np.array([(h>>16)&255, (h>>8)&255, h&255], np.float32)/255
INK, CREAM, RED = rgb(0x06101f), rgb(0xf7ebca), rgb(0xc8301a)
def column(size_wh, text, cx, top, S, gap, style):
    """竖排文字蒙版, 返回 0..1"""
    im = Image.new("L", size_wh, 0); d = ImageDraw.Draw(im); font = ImageFont.truetype(TTC, S, index=face(style))
    for k, ch in enumerate(text): d.text((cx, top + S*0.5 + k*S*gap), ch, font=font, fill=255, anchor="mm")
    return np.array(im, np.float32)/255
def carve(m, seed, amt):
    """刀口: 边缘轻微毛糙"""
    n = ndi.gaussian_filter(np.random.default_rng(seed).standard_normal(m.shape).astype(np.float32), amt)
    n /= n.std() + 1e-6
    return np.clip((ndi.gaussian_filter(m, 1.0) - 0.5 + n*0.07)*2.2 + 0.5, 0, 1)
def over(bg, mask, col):
    return bg*(1 - mask[..., None]) + col*mask[..., None]
def shift(m, dx, dy): return ndi.shift(m, (dy, dx), order=1, mode="constant")
def grain(shape, seed):
    r = np.random.default_rng(seed)
    wood = ndi.gaussian_filter(r.standard_normal(shape).astype(np.float32), (1.2, 22)); wood /= wood.std()
    tooth = ndi.gaussian_filter(r.standard_normal(shape).astype(np.float32), 0.9); tooth /= tooth.std()
    return wood*0.022 + tooth*0.022
def title(img, text, cx, top, S, gap, style, seed, depth=1.0):
    H, W = img.shape[:2]
    m = carve(column((W, H), text, cx, top, S, gap, style), seed, 2.2)
    big = ndi.grey_dilation(m, size=(max(3, int(S*0.05)),)*2)
    halo = np.clip(ndi.gaussian_filter(big, S*0.11)*1.5, 0, 1)
    img = over(img, halo*0.72*depth, INK)                                     # 衬暗, 保证压在亮云上也清楚
    off = S*0.038
    img = over(img, np.clip(shift(big, off, off), 0, 1), RED)                 # 套色错版: 朱色底版
    img = over(img, ndi.gaussian_filter(ndi.grey_dilation(m, size=(max(3, int(S*0.022)),)*2), 0.8), INK)
    fill = np.clip(CREAM[None, None] * (1 + grain((H, W), seed + 7))[..., None], 0, 1)
    return img*(1 - m[..., None]) + fill*m[..., None]
def seal(img, cx, cy, S):
    H, W = img.shape[:2]
    a = Image.new("L", (W, H), 0); d = ImageDraw.Draw(a); x0, y0 = cx - S//2, cy - S//2
    d.rounded_rectangle((x0, y0, x0+S, y0+S), radius=int(S*0.06), fill=255)
    t = Image.new("L", (W, H), 0); dt = ImageDraw.Draw(t); font = ImageFont.truetype(TTC, int(S*0.44), index=face("Black"))
    dt.rounded_rectangle((x0+S*0.055, y0+S*0.055, x0+S*0.945, y0+S*0.945), radius=int(S*0.03), outline=255, width=max(2, S//40))
    for k, ch in enumerate("长征"): dt.text((x0+S*0.5, y0+S*(0.285+0.43*k)), ch, font=font, fill=255, anchor="mm")
    a = carve(np.array(a, np.float32)/255, 4, 2.0); t = np.array(t, np.float32)/255
    img = over(img, np.clip(ndi.gaussian_filter(a, S*0.12)*1.2, 0, 1)*0.45, INK)
    img = over(img, a, RED)
    return over(img, t*a, CREAM)
def make(name, bg, out, S, cx, top):
    img = np.array(Image.open(bg).convert("RGB"), np.float32)/255
    H, W = img.shape[:2]; gap = 1.08; S = int(S*H); cx = int(cx*W); top = int(top*H)
    img = title(img, "十六字令三首", cx, top, S, gap, "Black", 3)
    bottom = top + int(S*(1 + 5*gap))
    a = int(S*0.34); ax = cx - int(S*0.88); seal_s = int(S*0.50)
    seal_cy = bottom - seal_s//2 - int(S*0.02)
    atop = seal_cy - seal_s//2 - int(S*0.16) - int(a*(1 + 2*1.2))
    img = title(img, "毛泽东", ax, atop, a, 1.2, "Bold", 11, depth=0.9)
    img = seal(img, ax, seal_cy, seal_s)
    res = Image.fromarray((np.clip(img, 0, 1)*255 + 0.5).astype(np.uint8))
    res.save(out.with_suffix(".png")); res.save(out.with_suffix(".jpg"), quality=95, subsampling=0)
    print(name, res.size, "title", S, "px")
bg = {k: next((D/f"bg{k}").glob("*.png")) for k in ("34", "43")}
make("3x4", bg["34"], D/"shiliuziling_cover_3x4", 0.103, 0.832, 0.085)
make("4x3", bg["43"], D/"shiliuziling_cover_4x3", 0.113, 0.855, 0.065)
