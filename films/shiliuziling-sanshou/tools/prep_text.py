"""宋体(刻版字体)题字 -> 图集 R=字 G=外晕 B=印文"""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/"assets/gen"
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
TTC = "/System/Library/Fonts/Supplemental/Songti.ttc"
faces = {}
for i in range(12):
    try:
        f = ImageFont.truetype(TTC, 40, index=i); faces[f.getname()] = i
    except Exception: break
def face(style):
    for (fam, st), i in faces.items():
        if "SC" in fam and st == style: return i
    raise SystemExit(f"no face {style}: {faces}")
def column(text, size, style="Bold", gap=1.08):
    font = ImageFont.truetype(TTC, size, index=face(style))
    pad = int(size*0.35); cell = int(size*gap)
    W = size + pad*2 + int(size*0.2); H = cell*len(text) + pad*2
    im = Image.new("L", (W, H), 0); d = ImageDraw.Draw(im); y = pad
    for ch in text:
        if ch == "—":
            d.rectangle((pad+size*0.46, y, pad+size*0.46+max(2,size//18), y+cell), fill=255)
        elif ch in "，。":
            d.text((pad+size*0.5+size*0.62, y+size*0.5-size*0.52), ch, font=font, fill=255, anchor="mm")
        else:
            d.text((pad+size*0.5, y+size*0.5), ch, font=font, fill=255, anchor="mm")
        y += cell
    a = np.array(im, np.float32)/255
    halo = np.clip(ndi.gaussian_filter(ndi.grey_dilation(a, size=(int(size*0.12),)*2), size*0.06)*1.3, 0, 1)
    return np.stack([a, halo, np.zeros_like(a), np.ones_like(a)], -1), dict(pad=pad, cell=cell, size=size)
def seal(chars, size):
    S = size; im = Image.new("L", (S+40, S+40), 0); d = ImageDraw.Draw(im)
    d.rounded_rectangle((20,20,S+20,S+20), radius=int(S*0.06), fill=255)
    tx = Image.new("L", (S+40,S+40), 0); dt = ImageDraw.Draw(tx)
    font = ImageFont.truetype(TTC, int(S*0.44), index=face("Black"))
    dt.rounded_rectangle((20+S*0.055, 20+S*0.055, 20+S*0.945, 20+S*0.945), radius=int(S*0.03), outline=255, width=max(2, S//40))
    for k,ch in enumerate(chars): dt.text((20+S*0.5, 20+S*(0.285+0.43*k)), ch, font=font, fill=255, anchor="mm")
    a = np.array(im, np.float32)/255; b = np.array(tx, np.float32)/255
    rng = np.random.default_rng(4); n = ndi.gaussian_filter(rng.standard_normal(a.shape), 2.0)
    a = np.clip((ndi.gaussian_filter(a, 1.5) - 0.5 + n*0.35)*3 + 0.5, 0, 1)
    return np.stack([a, a, b, np.ones_like(a)], -1), dict(pad=20, cell=S, size=S)
items = {
    "q1": column("上有骷髅山，", 80),
    "q2": column("下有八宝山，", 80),
    "q3": column("离天三尺三。", 80),
    "q4": column("人过要低头，", 80),
    "q5a": column("马过要", 80),
    "q5b": column("下鞍。", 80),
    "src": column("——湖南民谣", 52, "Regular", 1.12),
    "title": column("十六字令三首", 156, "Black", 1.1),
    "author": column("毛泽东", 70, "Bold", 1.3),
    "date": column("一九三四年——一九三五年", 52, "Bold", 1.14),
    "seal": seal("长征", 190),
}
AW = 2048; x = y = rowh = 0; rects = {}
for k,(arr,meta) in items.items():
    h,w = arr.shape[:2]
    if x+w > AW: x = 0; y += rowh+8; rowh = 0
    rects[k] = dict(rect=[x,y,w,h], **meta); x += w+8; rowh = max(rowh,h)
AH = y+rowh+8
atlas = np.zeros((AH,AW,4), np.uint8)
for k,(arr,meta) in items.items():
    x,y,w,h = rects[k]["rect"]; atlas[y:y+h, x:x+w] = (arr*255+0.5).astype(np.uint8)
atlas.tofile(OUT/"text.rgba")
json.dump(dict(w=AW, h=AH, items=rects), open(OUT/"text.json","w"), ensure_ascii=False)
Image.fromarray(atlas[...,0]).save(ROOT/"out/text_atlas.png")
print(faces, AW, AH)
