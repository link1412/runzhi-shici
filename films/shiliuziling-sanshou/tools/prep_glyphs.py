"""手迹字形 -> 图集: R=墨密度 G=SDF(0.5=边, ±32px) B,A=arrival(16bit, 外扩到墨外)"""
import json, os, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]
LIB = Path(os.environ.get("MAO_POETRY_LIBRARY", ROOT.parents[2] / "mao-poetry-delivery/library")) / "poems/shiliuziling"   # 手迹图库不在仓库里, 见 README
OUT = ROOT / "assets/gen"; OUT.mkdir(parents=True, exist_ok=True)
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
SC = 0.6; PAD = 40; SPREAD = 32.0
# 图库逐字手工标注的笔画路点(裁片百分比): 有路点落在上面的连通块一定是本字笔画
MARKS = {}
_cur = None
for _l in (LIB/"strokes.txt").read_text().splitlines():
    if not _l.strip() or _l.startswith("#"): continue
    if not _l[0].isspace(): _cur = _l.split()[0]; MARKS[_cur] = []
    elif _cur: MARKS[_cur] += [tuple(map(float, t.split(","))) for t in _l.split()[1:] if "," in t]
RESTORED = []
def load_raw(stem):
    d = np.array(Image.open(LIB/"t01/density"/(stem+".png")).convert("L"), np.float32)/255
    a = np.array(Image.open(LIB/"t09/arrival"/(stem+".png")), np.float32)
    a = a/65535.0
    if a.shape != d.shape: a = np.array(Image.fromarray(a).resize((d.shape[1], d.shape[0]), Image.NEAREST))
    return d, a

# ---- 图库订正: 「回」字外框的横折钩(扫描上与首个「山」裁片重叠)原被归给「山」, 对照原图版 p51 订回「回」 ----
def _frame_of_hui():
    d1, _ = load_raw("01_山")
    lab, n = ndi.label(d1 > 0.35, structure=np.ones((3,3)))
    W = d1.shape[1]; comp = np.zeros(d1.shape, bool)
    for k,(sy,sx) in enumerate(ndi.find_objects(lab)):
        c = lab[sy,sx] == k+1
        cx = sx.start + np.nonzero(c)[1].mean()
        if cx < 0.30*W and c.sum() > 400: comp[sy,sx] |= c
    return ndi.binary_dilation(comp, iterations=3)
FIX = {}
def read_index():
    idx = json.load(open(LIB/"t09/index.json"))
    G = {g["stem"]: g for g in idx["glyphs"]}
    y, h = G["01_山"], G["10_回"]
    comp = _frame_of_hui(); yy, xx = np.nonzero(comp & (load_raw("01_山")[0] > 0.35))
    ox, oy = y["cropBox"][:2]; hx, hy, hw, hh = h["cropBox"]
    x0 = min(hx, ox + int(xx.min())//4 - 3); y0 = min(hy, oy + int(yy.min())//4 - 3)
    x1 = max(hx+hw, ox + int(xx.max())//4 + 5); y1 = max(hy+hh, oy + int(yy.max())//4 + 5)
    FIX.update(comp=comp, yOrig=list(y["cropBox"]), hOrig=list(h["cropBox"]), hNew=[x0,y0,x1-x0,y1-y0])
    bx, by, bw, bh = h["bbox"]
    ux0 = min(bx, ox + int(xx.min())//4); uy0 = min(by, oy + int(yy.min())//4)
    ux1 = max(bx+bw, ox + int(xx.max())//4 + 1); uy1 = max(by+bh, oy + int(yy.max())//4 + 1)
    h["cropBox"] = FIX["hNew"]; h["bbox"] = [ux0, uy0, ux1-ux0, uy1-uy0]
    d1 = load_raw("01_山")[0]; d1 = np.where(comp, 0, d1)
    lab, n = ndi.label(d1 > 0.35, structure=np.ones((3,3))); keep = np.zeros(d1.shape, bool)
    areas = ndi.sum(d1 > 0.35, lab, range(1, n+1))
    for k in range(n):
        if areas[k] > 0.03*areas.sum(): keep |= lab == k+1
    yy, xx = np.nonzero(keep)
    y["bbox"] = [ox + int(xx.min())//4, oy + int(yy.min())//4, int(xx.max()-xx.min())//4 + 1, int(yy.max()-yy.min())//4 + 1]
    return idx

def _geodesic(comp):
    """沿笔画从最左端起的测地距离, 归一到 0..1"""
    ys, xs = np.nonzero(comp); k = np.argmin(xs)
    front = np.zeros(comp.shape, bool); front[ys[k], xs[k]] = True
    dist = np.full(comp.shape, -1.0, np.float32); dist[front] = 0; i = 0; seen = front.copy()
    while True:
        i += 1; nxt = ndi.binary_dilation(front, structure=np.ones((3,3))) & comp & ~seen
        if not nxt.any(): break
        dist[nxt] = i; seen |= nxt; front = nxt
    dist[comp & (dist < 0)] = i
    return dist / max(1, i)

def _build_hui(d0, a0):
    x0,y0,w,h = FIX["hNew"]; hx,hy = FIX["hOrig"][:2]; ox,oy = FIX["yOrig"][:2]
    D = np.zeros((h*4, w*4), np.float32); A = np.zeros_like(D)
    py, px = (hy-y0)*4, (hx-x0)*4
    D[py:py+d0.shape[0], px:px+d0.shape[1]] = d0; A[py:py+d0.shape[0], px:px+d0.shape[1]] = a0
    d1 = np.where(FIX["comp"], load_raw("01_山")[0], 0)
    qy, qx = (oy-y0)*4, (ox-x0)*4
    ys, xs = np.nonzero(d1 > 0.02)
    D[ys+qy, xs+qx] = np.maximum(D[ys+qy, xs+qx], d1[ys, xs])
    seven = np.zeros(D.shape, bool); seven[ys+qy, xs+qx] = True
    m = D > 0.35
    lab, n = ndi.label(m, structure=np.ones((3,3)))
    frame_ids = set(np.unique(lab[seven & m])) - {0}
    frame = np.isin(lab, list(frame_ids))
    areas = ndi.sum(m, lab, range(1, n+1))
    left = min((k+1 for k in range(n) if areas[k] > 0.05*m.sum() and k+1 not in frame_ids), key=lambda k: np.nonzero(lab == k)[1].mean())
    lm = lab == left; rest = m & ~frame & ~lm
    out = np.zeros_like(D)
    yl = np.nonzero(lm)[0]; out[lm] = 0.01 + 0.14*(np.nonzero(lm)[0] - yl.min())/max(1, yl.max()-yl.min())
    out[frame] = 0.17 + 0.38*_geodesic(frame)[frame]
    if rest.any():
        r = A[rest]; out[rest] = 0.56 + 0.44*(r - r.min())/max(1e-6, r.max()-r.min())
    return D, out

def load(g):
    if not FIX: read_index()
    d, a = load_raw(g["stem"])
    if g["stem"] == "01_山":
        d = np.where(FIX["comp"], 0, d)
    # 去掉邻字残片和印刷碎屑: 贴裁切边的小连通块 / 极小块
    m = d > 0.35
    lab, n = ndi.label(m, structure=np.ones((3,3)))
    if n > 1 and g["kind"] == "glyph":
        areas = ndi.sum(m, lab, range(1, n+1)); tot = areas.sum()
        objs = ndi.find_objects(lab)
        kill = np.zeros(n+1, bool)
        H, W = m.shape
        main = np.isin(lab, [k+1 for k in range(n) if areas[k] >= 0.045*tot])
        dist = ndi.distance_transform_edt(~main) if main.any() else np.zeros(m.shape)
        pts = [(px/100*W, py/100*H) for px,py in MARKS.get(g["stem"], []) if not (g["stem"] == "01_山" and px < 35 and py < 66)]
        for k,(sy,sx) in enumerate(objs):
            ar = areas[k]
            edge = sy.start < 56 or sx.start < 56 or sy.stop > H-56 or sx.stop > W-56
            gap = dist[sy, sx][lab[sy, sx] == k+1].min()
            if ar < 0.045*tot and (edge or gap > 70) or ar < 0.0016*tot:
                yy, xx = np.nonzero(lab[sy, sx] == k+1); yy = yy + sy.start; xx = xx + sx.start
                hit = pts and ar >= 0.006*tot and any(np.min((xx-px)**2 + (yy-py)**2) < (0.035*max(W,H))**2 for px,py in pts)
                if hit: RESTORED.append((g["stem"], round(float(ar/tot),4)))
                else: kill[k+1] = True
        kd = ndi.binary_dilation(kill[lab], iterations=5) & ~ndi.binary_dilation(m & ~kill[lab], iterations=3)
        d = np.where(kill[lab] | kd, 0, d)
    if g["n"] in (28, 34, 41):   # 目检: 顶部是邻字/标点残点
        m2 = d > 0.35; lab2, n2 = ndi.label(m2, structure=np.ones((3,3))); H = d.shape[0]
        ar2 = ndi.sum(m2, lab2, range(1, n2+1))
        for k,(sy,sx) in enumerate(ndi.find_objects(lab2)):
            if ar2[k] < 0.06*ar2.sum() and sy.stop < 0.24*H:
                d = np.where(ndi.binary_dilation(lab2 == k+1, iterations=4), 0, d)
    if g["stem"] == "01_山":                      # 去掉归错的一笔后, 书写进度重新归一
        r = a[d > 0.35]; a = np.clip((a - r.min())/max(1e-6, r.max()-r.min()), 0, 1)
    if g["stem"] == "10_回":
        d, a = _build_hui(d, a)
    d = ndi.gaussian_filter(d, 3.6)           # 4x 尺度下抹掉 1bit 扫描阶梯
    d = np.clip((d - 0.47)*2.6 + 0.5, 0, 1)
    return d, a
glyphs = []; cells = []
idx = read_index()
for g in idx["glyphs"]:
    d, a = load(g)
    h, w = d.shape
    nw, nh = int(round(w*SC)), int(round(h*SC))
    d = np.array(Image.fromarray((d*255).astype(np.uint8)).resize((nw,nh), Image.LANCZOS), np.float32)/255
    a = np.array(Image.fromarray(a.astype(np.float32)).resize((nw,nh), Image.NEAREST))
    d = np.pad(d, PAD); a = np.pad(a, PAD)
    d = ndi.gaussian_filter(d, 0.8)
    m = d > 0.5
    din = ndi.distance_transform_edt(m); dout, ind = ndi.distance_transform_edt(~m, return_indices=True)
    sdf = np.clip(0.5 + (din - dout)/(2*SPREAD), 0, 1)
    arr = a[ind[0], ind[1]]
    arr = np.where(m, a, arr)
    # 个别无 arrival 的墨点(a=0 且离起点远)用最近的非零值补
    z = (arr <= 0)
    if z.any() and (~z).any():
        _, i2 = ndi.distance_transform_edt(z, return_indices=True); filled = arr[i2[0], i2[1]]
        arr = np.where(z & (dout > 0), filled, arr)
    a16 = (np.clip(arr,0,1)*65535).astype(np.uint16)
    rgba = np.stack([(d*255).astype(np.uint8), (sdf*255).astype(np.uint8), (a16>>8).astype(np.uint8), (a16&255).astype(np.uint8)], -1)
    cells.append(rgba)
    cx, cy, cw, ch = g["cropBox"]
    pad_scan = PAD/SC/4
    glyphs.append(dict(id=g["id"], char=g["char"], kind=g["kind"], col=g["col"],
        page=[cx-pad_scan, cy-pad_scan, cw+2*pad_scan, ch+2*pad_scan], ink=g["bbox"]))
# shelf pack
AW = 4096; x=y=rowh=0; pos=[]
for c in cells:
    h,w = c.shape[:2]
    if x+w > AW: x=0; y+=rowh+4; rowh=0
    pos.append((x,y)); x += w+4; rowh=max(rowh,h)
AH = y+rowh+4
atlas = np.zeros((AH,AW,4), np.uint8); atlas[...,1] = 0
for (px,py),c,g in zip(pos,cells,glyphs):
    h,w = c.shape[:2]; atlas[py:py+h, px:px+w] = c; g["rect"]=[px,py,w,h]
atlas.tofile(OUT/"glyphs.rgba")
json.dump(dict(w=AW,h=AH,glyphs=glyphs), open(OUT/"glyphs.json","w"), ensure_ascii=False)
Image.fromarray(atlas[...,0]).resize((AW//4, AH//4)).save(ROOT/"out/glyph_atlas.png")
print("atlas", AW, AH, len(glyphs)); print("restored", RESTORED)
