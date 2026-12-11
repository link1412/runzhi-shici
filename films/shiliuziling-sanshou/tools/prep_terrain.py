"""地形: 高度场(侵蚀) + 阴影/AO + 顺坡刻线场(Jobard-Lefer 均匀流线 -> 归一化距离场)。"""
import json, os, sys, time
from pathlib import Path
import numpy as np
import numba as nb
from numba import njit, prange
from PIL import Image
from scipy import ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/"assets/gen"; OUT.mkdir(parents=True, exist_ok=True)
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
LIB = Path(os.environ.get("MAO_POETRY_LIBRARY", ROOT.parents[2] / "mao-poetry-delivery/library")) / "poems/shiliuziling"   # 手迹图库不在仓库里, 见 README

# ---------------- noise ----------------
@njit(fastmath=True)
def _h(i, j, s):
    n = (i*374761393 + j*668265263 + s*2147483647) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return (n ^ (n >> 16)) & 0xffffffff
@njit(fastmath=True)
def perlin(x, y, s):
    i = int(np.floor(x)); j = int(np.floor(y)); fx = x-i; fy = y-j
    def g(ix, iy, dx, dy):
        a = _h(ix, iy, s) * (6.283185307/4294967296.0)
        return np.cos(a)*dx + np.sin(a)*dy
    u = fx*fx*fx*(fx*(fx*6-15)+10); v = fy*fy*fy*(fy*(fy*6-15)+10)
    a = g(i,j,fx,fy); b = g(i+1,j,fx-1,fy); c = g(i,j+1,fx,fy-1); d = g(i+1,j+1,fx-1,fy-1)
    return 1.41*(a + u*(b-a) + v*(c-a) + u*v*(a-b-c+d))
@njit(parallel=True, fastmath=True)
def fbm(X, Z, freq, octs, gain, seed):
    out = np.zeros(X.shape, np.float32)
    for r in prange(X.shape[0]):
        for c in range(X.shape[1]):
            a = 0.5; f = freq; s = 0.0
            for o in range(octs):
                s += a*perlin(X[r,c]*f + o*17.3, Z[r,c]*f - o*9.1, seed+o); a *= gain; f *= 2.03
            out[r,c] = s
    return out
@njit(parallel=True, fastmath=True)
def ridged(X, Z, freq, octs, seed):
    out = np.zeros(X.shape, np.float32)
    for r in prange(X.shape[0]):
        for c in range(X.shape[1]):
            f = freq; s = 0.0; a = 0.55; w = 1.0
            wx = X[r,c] + 0.35/freq*perlin(X[r,c]*freq*0.7, Z[r,c]*freq*0.7, seed+31)
            wz = Z[r,c] + 0.35/freq*perlin(X[r,c]*freq*0.7+5.2, Z[r,c]*freq*0.7+1.3, seed+57)
            for o in range(octs):
                n = 1.0 - abs(perlin(wx*f, wz*f, seed+o)); n = n*n*w; s += n*a
                w = min(1.0, max(0.0, n*1.8)); f *= 2.07; a *= 0.5
            out[r,c] = s
    return out

# ---------------- hydraulic erosion (droplets) ----------------
@njit(fastmath=True)
def erode(h, drops, seed, radius):
    N = h.shape[0]; np.random.seed(seed)
    offs = []; ws = []
    for dy in range(-radius, radius+1):
        for dx in range(-radius, radius+1):
            d = np.sqrt(dx*dx+dy*dy)
            if d <= radius: offs.append((dx,dy)); ws.append(radius - d + 0.05)
    tot = sum(ws); K = len(ws)
    ox = np.array([o[0] for o in offs]); oy = np.array([o[1] for o in offs]); ww = np.array(ws)/tot
    for it in range(drops):
        px = np.random.random()*(N-2); py = np.random.random()*(N-2)
        dx = 0.0; dy = 0.0; vel = 1.0; water = 1.0; sed = 0.0
        for life in range(48):
            ix = int(px); iy = int(py); fx = px-ix; fy = py-iy
            a = h[iy,ix]; b = h[iy,ix+1]; c = h[iy+1,ix]; d = h[iy+1,ix+1]
            gx = (b-a)*(1-fy) + (d-c)*fy; gy = (c-a)*(1-fx) + (d-b)*fx
            old = a*(1-fx)*(1-fy) + b*fx*(1-fy) + c*(1-fx)*fy + d*fx*fy
            dx = dx*0.08 - gx*0.92; dy = dy*0.08 - gy*0.92
            L = np.sqrt(dx*dx+dy*dy)
            if L < 1e-9: break
            dx /= L; dy /= L; px += dx; py += dy
            if px < 0 or px >= N-2 or py < 0 or py >= N-2: break
            jx = int(px); jy = int(py); gx2 = px-jx; gy2 = py-jy
            new = h[jy,jx]*(1-gx2)*(1-gy2) + h[jy,jx+1]*gx2*(1-gy2) + h[jy+1,jx]*(1-gx2)*gy2 + h[jy+1,jx+1]*gx2*gy2
            dh = new - old
            cap = max(-dh*vel*water*6.0, 0.01)
            if sed > cap or dh > 0:
                amt = min(dh, sed) if dh > 0 else (sed-cap)*0.3
                sed -= amt
                h[iy,ix] += amt*(1-fx)*(1-fy); h[iy,ix+1] += amt*fx*(1-fy); h[iy+1,ix] += amt*(1-fx)*fy; h[iy+1,ix+1] += amt*fx*fy
            else:
                amt = min((cap-sed)*0.35, -dh)
                for k in range(K):
                    x = ix+ox[k]; y = iy+oy[k]
                    if x >= 0 and x < N and y >= 0 and y < N:
                        h[y,x] -= amt*ww[k]
                sed += amt
            vel = np.sqrt(max(0.0, vel*vel - dh*4.0)); water *= 0.985
    return h

def erode_world(h, W, drops=500000, seed=1, strength=1.0):
    N = h.shape[0]; n = min(N, 1024)
    low = ndi.zoom(h, n/N, order=1).astype(np.float64)
    cell = W/n
    g = low/cell
    g = erode(g.copy(), drops, seed, 3)*cell
    g = ndi.gaussian_filter(g, 0.6)
    delta = (g - low)*strength
    return (h + ndi.zoom(delta, N/n, order=3)).astype(np.float32)

# ---------------- shadows & AO ----------------
@njit(parallel=True, fastmath=True)
def shadow(h, cell, lx, ly, lz):
    N = h.shape[0]; out = np.ones((N,N), np.float32)
    hl = np.sqrt(lx*lx+lz*lz); sx = lx/hl; sz = lz/hl; tan = ly/hl; hmax = h.max()
    for r in prange(N):
        for c in range(N):
            vis = 1.0; t = 1.5; y0 = h[r,c] + cell*0.6
            while True:
                x = c + sx*t; z = r + sz*t
                if x < 0 or x >= N-1 or z < 0 or z >= N-1: break
                ry = y0 + t*cell*tan
                if ry > hmax: break
                ix = int(x); iz = int(z); fx = x-ix; fz = z-iz
                hh = (h[iz,ix]*(1-fx)+h[iz,ix+1]*fx)*(1-fz) + (h[iz+1,ix]*(1-fx)+h[iz+1,ix+1]*fx)*fz
                v = (ry-hh)/(t*cell*0.06+1e-4)
                if v < vis: vis = v
                if vis <= 0: vis = 0.0; break
                t += max(1.0, t*0.04)
            out[r,c] = min(1.0, max(0.0, vis))
    return out
@njit(parallel=True, fastmath=True)
def ao(h, cell):
    N = h.shape[0]; out = np.zeros((N,N), np.float32)
    for r in prange(N):
        for c in range(N):
            s = 0.0
            for k in range(8):
                a = k*0.785398 + 0.39; dx = np.cos(a); dz = np.sin(a); mx = 0.0; t = 2.0
                while t < 120:
                    x = int(c+dx*t); z = int(r+dz*t)
                    if x < 0 or x >= N or z < 0 or z >= N: break
                    q = (h[z,x]-h[r,c])/(t*cell)
                    if q > mx: mx = q
                    t *= 1.35
                s += mx/np.sqrt(1+mx*mx)
            out[r,c] = 1.0 - s/8.0
    return out

# ---------------- engraving streamlines ----------------
@njit(fastmath=True)
def streamlines(U, V, M, sep, seed, minlen, maxlen):
    np.random.seed(seed)
    cs = sep; G = int(M/cs)+2
    head = -np.ones((G,G), np.int64)
    cap = int(M*M/(sep*0.55))*2 + 1000
    PX = np.zeros(cap, np.float32); PY = np.zeros(cap, np.float32); PT = np.zeros(cap, np.float32); PL = np.zeros(cap, np.int64)
    nxt = -np.ones(cap, np.int64); n = 0; line = 0
    scale = U.shape[0]/M
    step = max(1.0, sep*0.22)
    ns = int(M/(sep*0.9))
    order = np.random.permutation(ns*ns)
    bx = np.zeros(4000, np.float32); by = np.zeros(4000, np.float32)
    def near(x, y, d):
        gx = int(x/cs); gy = int(y/cs); d2 = d*d
        for j in range(max(0,gy-1), min(G,gy+2)):
            for i in range(max(0,gx-1), min(G,gx+2)):
                p = head[j,i]
                while p >= 0:
                    if (PX[p]-x)**2 + (PY[p]-y)**2 < d2: return True
                    p = nxt[p]
        return False
    for oi in range(order.shape[0]):
        k = order[oi]
        sx = (k % ns + np.random.random())*M/ns; sy = (k//ns + np.random.random())*M/ns
        if sx >= M-1 or sy >= M-1 or near(sx, sy, sep*0.95): continue
        ml = minlen + np.random.random()*(maxlen-minlen)
        cnt = 0
        fw = np.zeros(2000, np.float32); fh = np.zeros(2000, np.float32); nf = 0
        bw = np.zeros(2000, np.float32); bh = np.zeros(2000, np.float32); nbk = 0
        for sgn in (1.0, -1.0):
            x = sx; y = sy; length = 0.0; pdx = 0.0; pdy = 0.0
            while length < ml*0.5:
                ix = min(U.shape[0]-1, int(x*scale)); iy = min(U.shape[0]-1, int(y*scale))
                dx = U[iy,ix]*sgn; dy = V[iy,ix]*sgn
                mx = x + dx*step*0.5; my = y + dy*step*0.5
                if mx < 0 or mx >= M-1 or my < 0 or my >= M-1: break
                ix = min(U.shape[0]-1, int(mx*scale)); iy = min(U.shape[0]-1, int(my*scale))
                dx = U[iy,ix]*sgn; dy = V[iy,ix]*sgn
                if length > 0 and dx*pdx + dy*pdy < 0.6: break
                x += dx*step; y += dy*step; pdx = dx; pdy = dy; length += step
                if x < 0 or x >= M-1 or y < 0 or y >= M-1: break
                if near(x, y, sep*0.55): break
                if sgn > 0:
                    if nf >= 1999: break
                    fw[nf] = x; fh[nf] = y; nf += 1
                else:
                    if nbk >= 1999: break
                    bw[nbk] = x; bh[nbk] = y; nbk += 1
        total = nf + nbk + 1
        if total*step < sep*2.2: continue
        taper = sep*2.6
        for q in range(total):
            if q < nbk: x = bw[nbk-1-q]; y = bh[nbk-1-q]
            elif q == nbk: x = sx; y = sy
            else: x = fw[q-nbk-1]; y = fh[q-nbk-1]
            if n >= cap: break
            e = min(q, total-1-q)*step
            PX[n] = x; PY[n] = y; PT[n] = 0.25 + 0.75*min(1.0, e/taper); PL[n] = line
            gx = int(x/cs); gy = int(y/cs); nxt[n] = head[gy,gx]; head[gy,gx] = n; n += 1
        line += 1
    return PX[:n], PY[:n], PT[:n], PL[:n]

@njit(fastmath=True)
def stamp(PX, PY, PT, PL, M, sep):
    D = np.full((M,M), 1.0, np.float32); half = sep*0.5
    for p in range(PX.shape[0]):
        x0 = PX[p]; y0 = PY[p]; t0 = PT[p]
        if p+1 < PX.shape[0] and PL[p+1] == PL[p]: x1 = PX[p+1]; y1 = PY[p+1]; t1 = PT[p+1]
        else: x1 = x0; y1 = y0; t1 = t0
        vx = x1-x0; vy = y1-y0; L2 = vx*vx+vy*vy + 1e-6
        R = half*1.05
        for j in range(max(0, int(min(y0,y1)-R)), min(M, int(max(y0,y1)+R)+2)):
            for i in range(max(0, int(min(x0,x1)-R)), min(M, int(max(x0,x1)+R)+2)):
                u = ((i-x0)*vx + (j-y0)*vy)/L2; u = min(1.0, max(0.0, u))
                dx = i-x0-u*vx; dy = j-y0-u*vy; t = t0 + (t1-t0)*u
                d = np.sqrt(dx*dx+dy*dy)/(half*t)
                if d < D[j,i]: D[j,i] = d
    return D

def stroke_field(h, W, name, seed, M=4096, seps=(5,10,20,40), flat_dir=(1.0,0.05), noise_amp=0.28):
    N = h.shape[0]
    hs = ndi.gaussian_filter(h, 2.2*N/2048)
    gz, gx = np.gradient(hs, W/N)
    mag = np.sqrt(gx*gx+gz*gz)
    ux = -gx/(mag+1e-6); uz = -gz/(mag+1e-6)
    ys, xs = np.mgrid[0:N,0:N].astype(np.float32)*(W/N)
    nz = fbm(xs, ys, 0.35, 3, 0.55, seed+5)
    fx = flat_dir[0]; fz = flat_dir[1] + nz*0.9
    w = np.clip((mag-0.05)/0.3, 0, 1)
    # 方向场平均需保持符号一致: 平地用水平向
    sgn = np.where(ux*fx + uz*fz < 0, -1.0, 1.0)
    vx = w*ux + (1-w)*fx*sgn; vz = w*uz + (1-w)*fz*sgn
    ang = nz*noise_amp
    vx, vz = vx*np.cos(ang) - vz*np.sin(ang), vx*np.sin(ang) + vz*np.cos(ang)
    L = np.sqrt(vx*vx+vz*vz)+1e-6; vx = (vx/L).astype(np.float32); vz = (vz/L).astype(np.float32)
    chans = []
    for li, sep in enumerate(seps):
        t = time.time()
        PX, PY, PT, PL = streamlines(vx, vz, M, float(sep), seed+li*11, sep*7.0, sep*34.0)
        D = stamp(PX, PY, PT, PL, M, float(sep))
        chans.append((np.clip(D,0,1)*255+0.5).astype(np.uint8))
        print(f"  strokes {name} sep {sep}: {PL.max()+1} lines {time.time()-t:.1f}s", flush=True)
    return np.stack(chans, -1)

def grid(N, W):
    z, x = np.mgrid[0:N,0:N].astype(np.float32)
    return x/(N-1)*W - W/2, z/(N-1)*W - W/2
def smooth(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def softmax(a, b, k):
    m = np.maximum(a, b); return m + k*np.log(np.exp((a-m)/k) + np.exp((b-m)/k))
def polyline_dist(X, Z, pts, vals):
    best = np.full(X.shape, 1e9, np.float32); val = np.zeros(X.shape, np.float32)
    for (a, b, va, vb) in zip(pts[:-1], pts[1:], vals[:-1], vals[1:]):
        vx, vz = b[0]-a[0], b[1]-a[1]; L2 = vx*vx+vz*vz
        u = np.clip(((X-a[0])*vx + (Z-a[1])*vz)/L2, 0, 1)
        d = np.sqrt((X-a[0]-u*vx)**2 + (Z-a[1]-u*vz)**2)
        m = d < best; best = np.where(m, d, best); val = np.where(m, va+(vb-va)*u, val)
    return best, val
def sample(h, W, x, z):
    N = h.shape[0]
    c = (np.asarray(x)/W+0.5)*(N-1); r = (np.asarray(z)/W+0.5)*(N-1)
    return ndi.map_coordinates(h, [r, c], order=1, mode="nearest")
def resample_path(pts, n):
    pts = np.array(pts, np.float64); d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    s = np.linspace(0, d[-1], n); return np.stack([np.interp(s, d, pts[:,i]) for i in range(pts.shape[1])], 1)

META = {}
def finish(name, h, W, sun, seed, ink=None, extra=None, M=4096, flat=(1.0,0.05), seps=(5,10,20,40)):
    h = h.astype(np.float32); N = h.shape[0]; cell = W/N
    s = np.array(sun, np.float64); s /= np.linalg.norm(s)
    t = time.time()
    sh = shadow(h, cell, s[0], s[1], s[2]); sh = ndi.gaussian_filter(sh, 0.8)
    a = ao(h, cell)
    curv = ndi.gaussian_filter(h, 3) - ndi.gaussian_filter(h, 12)
    curv = np.clip(0.5 + curv/(np.percentile(np.abs(curv), 98.5)*2+1e-6), 0, 1)
    X, Z = grid(N, W)
    nz = fbm(X, Z, 0.22, 5, 0.55, seed+99)
    aux = np.stack([sh, a, curv, np.clip(0.5+nz, 0, 1)], -1)
    (aux*255+0.5).astype(np.uint8).tofile(OUT/f"{name}.aux")
    h.tofile(OUT/f"{name}.h")
    stroke_field(h, W, name, seed, M=M, flat_dir=flat, seps=seps).tofile(OUT/f"{name}.strk")
    if ink is not None: ink.tofile(OUT/f"{name}.ink")
    META[name] = dict(N=N, M=M, W=W, hmin=float(h.min()), hmax=float(h.max()), sun=list(s), ink=ink is not None, **(extra or {}))
    prev = (sh*a*255).astype(np.uint8); Image.fromarray(prev).resize((512,512)).save(ROOT/f"out/terrain_{name}.png")
    print(f"{name} done {time.time()-t:.1f}s h=[{h.min():.2f},{h.max():.2f}]", flush=True)

def night():
    N, W = 2048, 64.0; X, Z = grid(N, W)
    h = 1.6*fbm(X, Z, 0.09, 6, 0.5, 3) + 0.6
    far = ridged(X, Z*1.35, 0.075, 7, 11)
    h = np.maximum(h, far*13.0*smooth(-12, -23, Z) - 1.0)
    def massif(cx, cz, rx, rz, H, seed, p=1.35):
        r = np.sqrt(((X-cx)/rx)**2 + ((Z-cz)/rz)**2)
        det = ridged(X, Z, 0.16, 8, seed)
        return H*np.exp(-(r**p)*1.25)*(0.62 + 0.62*det)
    h = softmax(h, massif(7, -9, 12, 9, 17.5, 21), 0.35)
    h = softmax(h, massif(-20, -11, 8, 7, 9.5, 23), 0.3)
    h = softmax(h, massif(25, -3, 7, 8, 8.0, 27), 0.3)
    pts = [(-30,14),(-18,10.5),(-9,8.2),(-2,6.0),(2.5,2.0),(4.5,-3.0),(6.5,-7.5)]
    d, cv = polyline_dist(X + 0.5*fbm(X,Z,0.5,3,0.5,8), Z + 0.5*fbm(X,Z,0.5,3,0.5,9), pts, [1.8,3.0,4.4,6.2,8.6,12.0,15.0])
    ridge = cv - 1.55*np.power(d, 0.92) + 0.35*(ridged(X, Z, 0.55, 5, 41)-0.5)*smooth(0.15, 1.2, d)
    h = softmax(h, ridge, 0.18)
    h = erode_world(h, W, 650000, 2, 0.85)
    # 山顶留一小块立马的石台
    m7 = np.sqrt((X-7.0)**2 + (Z+9.0)**2) < 2.2
    k = np.argmax(np.where(m7, h, -1e9)); sx, sz, sy = X.flat[k], Z.flat[k], h.flat[k]
    rr = np.sqrt(((X-sx)/1.15)**2 + ((Z-sz)/0.75)**2)
    w = smooth(1.15, 0.55, rr); plate = sy - 0.62 + 0.10*fbm(X, Z, 2.2, 3, 0.5, 88)
    h = h*(1-w) + plate*w
    rp = resample_path(pts, 400); ry = sample(h, W, rp[:,0], rp[:,1])
    ry = ndi.gaussian_filter1d(ry, 3)
    # 火把之字路: 从右下山谷爬上主峰
    K = 11; zz = []
    start = np.array([15.0, 17.0]); top = np.array([7.4, -8.4])
    for k in range(K+1):
        u = k/K; c = start + (top-start)*u**0.92
        side = (-1)**k * (5.2*(1-u)**0.8 + 0.5) if 0 < k < K else 0.0
        perp = np.array([-(top-start)[1], (top-start)[0]]); perp /= np.linalg.norm(perp)
        zz.append(c + perp*side)
    tp = resample_path(zz, 900); tp += 0.12*np.stack([fbm(tp[:,:1].astype(np.float32),tp[:,1:].astype(np.float32),1.3,3,0.5,4)[:,0]]*2,1)
    ty = sample(h, W, tp[:,0], tp[:,1])
    finish("night", h, W, (-0.62, 0.5, 0.38), 5, M=8192, extra=dict(summit=[float(sx), float(sy-0.62), float(sz)],
        rider=np.stack([rp[:,0], ry, rp[:,1]],1).round(4).tolist(),
        torch=np.stack([tp[:,0], ty, tp[:,1]],1).round(4).tolist()))

def sea():
    N, W = 2048, 120.0; X, Z = grid(N, W)
    h = 0.9*fbm(X, Z, 0.07, 6, 0.5, 13)
    wx = X + 2.2*fbm(X, Z, 0.06, 3, 0.5, 71)
    det = ridged(X, Z, 0.17, 8, 77)
    Zs = []
    z0s = np.linspace(-52, 34, 9); Hs = [11.5,10,8.2,7.4,6.2,5.6,4.8,4.0,3.2]
    for k,(z0,H) in enumerate(zip(z0s, Hs)):
        zk = lambda x, k=k, z0=z0: z0 + 3.4*np.sin(0.075*x+1.7*k) + 1.7*np.sin(0.19*x+2.3*k)
        c = H*(0.78 + 0.5*fbm(wx*1.0, np.full_like(X, k*7.7), 0.1, 4, 0.55, 90+k))
        d = np.abs(Z - zk(wx))
        prof = c*np.exp(-np.power(d/3.4, 1.12))*(0.7+0.5*det)
        h = softmax(h, prof, 0.22)
        Zs.append(zk)
    h = erode_world(h, W, 600000, 5, 0.75)
    paths = []
    for k in range(1, 9):
        for off in (0.0, 1.6):
            x = np.linspace(-58, 58, 360)
            z = Zs[k](x + 2.2*sample(fbm(X, Z, 0.06, 3, 0.5, 71), W, x, Zs[k](x))) + off + 0.3*np.sin(x*0.4+k)
            y = ndi.gaussian_filter1d(sample(h, W, x, z), 2)
            paths.append(np.stack([x,y,z],1).round(3).tolist())
    finish("sea", h, W, (0.86, 0.40, 0.30), 15, M=8192, extra=dict(paths=paths))

def pillar():
    N, W = 2048, 100.0; X, Z = grid(N, W)
    r = np.sqrt(X*X + Z*Z)
    h = 0.8*fbm(X, Z, 0.08, 6, 0.5, 33) + 8.5*ridged(X, Z, 0.07, 8, 35)*smooth(5, 22, r) - 1.5
    h = h*(0.55 + 0.45*smooth(8, 30, r))
    h = softmax(h, 4.6*np.exp(-(r/7.5)**1.6)*(0.7+0.6*ridged(X,Z,0.3,7,39)), 0.3)
    h = erode_world(h, W, 550000, 7, 0.85)
    ang = np.arctan2(Z, X)                      # 朝机位(+z, 偏左)的一面让开
    front = smooth(0.35, 0.80, np.cos(ang - 1.85))*smooth(7.0, 13.0, r)
    low = 0.45*fbm(X, Z, 0.16, 5, 0.5, 37) + 0.9*ridged(X, Z, 0.16, 6, 38) - 0.9
    h = h*(1-front) + np.minimum(h, low)*front
    finish("pillar", h, W, (-0.7, 0.42, 0.35), 25)

_GNS = {}
def glyph_ns():
    if not _GNS:
        src = (ROOT/"tools/prep_glyphs.py").read_text()
        _GNS.update(__name__="prep_glyphs_lib"); exec(src.split("glyphs = []; cells = []")[0].replace("__file__", repr(str(ROOT/"tools/prep_glyphs.py"))), _GNS)
    return _GNS
def clean_glyph(g):
    return glyph_ns()["load"](g)

def compose(N, W, items, units_per_scanpx, center):
    """items: (glyph, order) ; 返回 density, arrival(全局 0..1)"""
    D = np.zeros((N,N), np.float32); A = np.ones((N,N), np.float32)
    ppu = (N-1)/W
    for g, o0, o1 in items:
        d, a = clean_glyph(g)
        cx, cy, cw, ch = g["cropBox"]
        sc = units_per_scanpx*ppu/4.0
        nw, nh = max(1,int(round(d.shape[1]*sc))), max(1,int(round(d.shape[0]*sc)))
        d2 = np.array(Image.fromarray((d*255).astype(np.uint8)).resize((nw,nh), Image.LANCZOS), np.float32)/255
        m = d > 0.35
        _, ind = ndi.distance_transform_edt(~m, return_indices=True); a = a[ind[0], ind[1]]
        a2 = np.array(Image.fromarray(a.astype(np.float32)).resize((nw,nh), Image.NEAREST))
        ox = int(round(((cx-center[0])*units_per_scanpx + W/2)*ppu)); oy = int(round(((cy-center[1])*units_per_scanpx + W/2)*ppu))
        x0, y0 = max(0,ox), max(0,oy); x1, y1 = min(N, ox+nw), min(N, oy+nh)
        sub = d2[y0-oy:y1-oy, x0-ox:x1-ox]; sa = a2[y0-oy:y1-oy, x0-ox:x1-ox]
        ga = o0 + (o1-o0)*sa
        take = (sub > 0.08) & (sub >= D[y0:y1, x0:x1])
        A[y0:y1, x0:x1] = np.where(take, ga, A[y0:y1, x0:x1])
        D[y0:y1, x0:x1] = np.maximum(D[y0:y1, x0:x1], sub)
    return np.clip(D,0,1), A

def inkpack(D, A, W):
    m = D > 0.5; N = D.shape[0]; ppu = (N-1)/W
    din = ndi.distance_transform_edt(m); dout, ind = ndi.distance_transform_edt(~m, return_indices=True)
    A = np.where(D > 0.08, A, A[ind[0], ind[1]])
    sdf = np.clip(0.5 + (din-dout)/ppu/1.6, 0, 1)
    a16 = (np.clip(A,0,1)*65535).astype(np.uint16)
    return np.stack([(D*255).astype(np.uint8), (a16>>8).astype(np.uint8), (a16&255).astype(np.uint8), (sdf*255).astype(np.uint8)], -1), din/ppu, dout/ppu

def smooth_outline(D, sig):
    """把墨迹轮廓线沿弧长做高斯平滑后重新栅格化(超采样), 抹掉 1bit 扫描放大后的阶梯。sig: 像素"""
    from skimage import measure
    from PIL import ImageDraw
    N = D.shape[0]; SS = 3
    acc = np.zeros((N*SS, N*SS), bool)
    for c in measure.find_contours(np.pad(ndi.gaussian_filter(D, 0.8), 2), 0.5):
        c = c - 2
        L = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
        n = int(L[-1])
        if n < 8: continue
        u = np.linspace(0, L[-1], n, endpoint=False)
        p = np.stack([np.interp(u, L, c[:,0]), np.interp(u, L, c[:,1])], 1)
        p = ndi.gaussian_filter1d(p, min(sig*n/L[-1], n/14), axis=0, mode="wrap")
        im = Image.new("L", (N*SS, N*SS), 0)
        ImageDraw.Draw(im).polygon([((x+0.5)*SS, (y+0.5)*SS) for y,x in p], fill=255)
        acc ^= np.array(im) > 127                       # 奇偶规则: 保留字里的空白
    return np.array(Image.fromarray(acc.astype(np.uint8)*255).resize((N,N), Image.BOX), np.float32)/255

def glyph_ink(gid, N=1536, W=44.0):
    """大字卡用的墨迹贴图(轮廓平滑); 返回 ink 以及未平滑的 density(供地形用)"""
    idx = glyph_ns()["read_index"](); g = [q for q in idx["glyphs"] if q["id"] == gid][0]
    bx, by, bw, bh = g["bbox"]
    upx = 15.0/max(bw, bh*1.15)
    D, A = compose(N, W, [(g, 0.0, 1.0)], upx, (bx+bw/2, by+bh/2))
    ink = inkpack(smooth_outline(D, 1.6*upx*(N-1)/W), A, W)[0]
    return ink, D, A

def glyph_terrain(gid, name, seed):
    N, W = 1536, 44.0; X, Z = grid(N, W)
    ink, D, A = glyph_ink(gid, N, W)
    _, din, dout = inkpack(D, A, W)
    m = (D > 0.5).astype(np.float32); ppu = N/W
    det = ridged(X, Z, 0.55, 8, seed)
    body = ndi.gaussian_filter(m, 0.14*ppu)
    skirt = ndi.gaussian_filter(m, 0.55*ppu)
    wide = ndi.gaussian_filter(m, 1.3*ppu)
    h = 0.22*fbm(X, Z, 0.2, 6, 0.5, seed+1) + 0.5*body + 1.55*(1-np.exp(-din/0.42))*(0.5+0.9*det) + skirt*(0.5+1.7*det) + wide*1.5*det + 0.45*ridged(X,Z,0.2,7,seed+2)*(1-body)
    h = ndi.gaussian_filter(h, 0.8)
    h = erode_world(h, W, 450000, seed, 0.9)
    finish(name, h, W, (-0.75, 0.50, 0.30), seed, ink=ink, M=4096, seps=(5,10,20,40))

def page():
    idx = glyph_ns()["read_index"](); gl = sorted(idx["glyphs"], key=lambda q: (q["col"], q["cropBox"][1]))
    N, W = 2048, 104.0; X, Z = grid(N, W)
    x0 = min(g["bbox"][0] for g in gl); x1 = max(g["bbox"][0]+g["bbox"][2] for g in gl)
    y0 = min(g["bbox"][1] for g in gl); y1 = max(g["bbox"][1]+g["bbox"][3] for g in gl)
    upx = 66.0/(y1-y0); cx, cy = (x0+x1)/2, (y0+y1)/2
    items = [(g, i/len(gl), (i+1)/len(gl)) for i,g in enumerate(gl)]
    D, A = compose(N, W, items, upx, (cx, cy))
    ink, din, dout = inkpack(D, A, W)
    m = (D > 0.5).astype(np.float32); ppu = N/W
    det = ridged(X, Z, 0.5, 8, 61)
    body = ndi.gaussian_filter(m, 0.16*ppu); skirt = ndi.gaussian_filter(m, 0.34*ppu)
    hw, hh = (x1-x0)*upx/2, (y1-y0)*upx/2
    outside = np.sqrt(np.maximum(np.abs(X)-hw-3.5, 0)**2 + np.maximum(np.abs(Z)-hh-2.5, 0)**2)
    ranges = ridged(X, Z*1.25, 0.085, 8, 63)*8.0*smooth(0, 12, outside)
    peak = 0.45 + 1.1*ridged(X, Z, 0.55, 5, 65)                      # 沿笔画起伏的峰
    h = 0.22*fbm(X, Z, 0.15, 6, 0.5, 62) + 1.55*body*peak + 1.55*skirt*peak + 1.1*(1-np.exp(-din/0.2))*(0.4+0.9*det) + ranges
    h = ndi.gaussian_filter(h, 0.7)
    h = erode_world(h, W, 300000, 9, 0.5)
    finish("page", h, W, (-0.72, 0.34, -0.45), 61, ink=ink, extra=dict(half=[float(hw), float(hh)]))

if __name__ == "__main__":
    which = sys.argv[1:] or ["night","sea","pillar","g1","g17","g33","page"]
    mp = OUT/"terrain.json"
    if mp.exists(): META.update(json.load(open(mp)))
    if which[0] == "ink":                               # 只重做三张大字卡的墨迹贴图, 地形不动
        for gid in (1, 17, 33): glyph_ink(gid)[0].tofile(OUT/f"g{gid}.ink"); print("ink g%d" % gid)
        sys.exit(0)
    for w in which:
        if w.startswith("g") and w[1:].isdigit(): glyph_terrain(int(w[1:]), w, 40+int(w[1:]))
        else: globals()[w]()
        json.dump(META, open(mp,"w"))
