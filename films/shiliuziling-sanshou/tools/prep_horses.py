"""Muybridge 1878/1887 奔马(B 组 16 帧, 公有领域)-> 4x4 图集: R=人马剪影 G=SDF B=骑手 A=仅马SDF"""
import json, os
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]
SRC = Path(os.environ.get("GALLOP_SRC", ROOT.parents[2] / "shici-dlh-material/assets/gallop/t03"))   # 奔马素材不在仓库里, 见 README
OUT = ROOT / "assets/gen"
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
J = json.load(open(SRC/"joints.json"))["sequences"]["B"]
CW, CH = 768, 576; HPX = 250.0; GX, GY = 384, 520; SPREAD = 24.0
atlas = np.zeros((CH*5, CW*4, 4), np.uint8); meta = []
def sdf_of(m):
    din = ndi.distance_transform_edt(m); dout = ndi.distance_transform_edt(~m)
    return np.clip(0.5 + (din - dout)/(2*SPREAD), 0, 1)
JA = json.load(open(SRC/"joints.json"))["sequences"]["A"]
jobs = [("B", fr) for fr in J["frames"][:16]] + [("A", [f for f in JA["frames"] if f["id"] == 12][0])]
for k, (seq, fr) in enumerate(jobs):
    n = fr["id"]
    full = Image.open(SRC/seq/"alpha"/f"{n:02d}.png"); horse = Image.open(SRC/seq/"alpha_horse"/f"{n:02d}.png")
    t = fr["transform"]; s = HPX/(t["height_px"]*4)          # alpha 是 4x 源像素
    ox = GX - t["body_center_x_px"]*4*s; oy = GY - t["ground_y_px"]*4*s
    def place(im):
        w, h = im.size
        r = im.resize((max(1,int(round(w*s*2))), max(1,int(round(h*s*2)))), Image.LANCZOS)
        c = Image.new("L", (CW*2, CH*2), 0); c.paste(r, (int(round(ox*2)), int(round(oy*2))))
        return np.array(c.resize((CW, CH), Image.LANCZOS), np.float32)/255
    f = place(full); h = place(horse)
    f = np.maximum(f, h*0)
    fm = f > 0.5; hm = h > 0.5
    rider = fm & ~ndi.binary_dilation(hm, iterations=2)
    rider = ndi.binary_opening(rider, iterations=2)
    lab, nn = ndi.label(rider)
    if nn:
        ar = ndi.sum(rider, lab, range(1, nn+1)); rider = lab == (np.argmax(ar)+1)
    ys, xs = np.nonzero(rider)
    top = ys.min(); head_sel = ys < top + 24
    hx, hy = float(xs[head_sel].mean()), float(top)
    low = ys > np.percentile(ys, 92)
    seatx, seaty = float(xs[low].mean()), float(ys.max())
    right = xs > np.percentile(xs, 94)
    handx, handy = float(xs[right].mean()), float(ys[right].mean())
    r = np.zeros((CH, CW, 4), np.float32)
    r[...,0] = f; r[...,1] = sdf_of(fm); r[...,2] = ndi.gaussian_filter(ndi.binary_dilation(rider, iterations=2).astype(np.float32)*f, 0.6); r[...,3] = sdf_of(hm)
    cy, cx = k//4, k%4
    atlas[cy*CH:(cy+1)*CH, cx*CW:(cx+1)*CW] = (r*255+0.5).astype(np.uint8)
    meta.append(dict(head=[hx/CW, hy/CH], seat=[seatx/CW, seaty/CH], hand=[handx/CW, handy/CH]))
atlas.tofile(OUT/"horses.rgba")
json.dump(dict(cw=CW, ch=CH, cols=4, rows=5, hpx=HPX, ground=[GX/CW, GY/CH], frames=meta), open(OUT/"horses.json","w"))
prev = np.stack([255-atlas[...,0]]*3, -1).astype(np.uint8)
prev[...,0] = np.where(atlas[...,2]>128, 220, prev[...,0])
im = Image.fromarray(prev)
from PIL import ImageDraw
d = ImageDraw.Draw(im)
for k,m in enumerate(meta):
    cy, cx = k//4, k%4
    for key, col in (("head",(0,200,0)), ("hand",(0,0,255)), ("seat",(255,140,0))):
        x = cx*CW + m[key][0]*CW; y = cy*CH + m[key][1]*CH; d.ellipse((x-7,y-7,x+7,y+7), fill=col)
    d.line((cx*CW, cy*CH+GY, (cx+1)*CW, cy*CH+GY), fill=(120,120,120))
im.resize((CW*2, CH*5//2)).save(ROOT/"out/horses.png")
print("ok")
