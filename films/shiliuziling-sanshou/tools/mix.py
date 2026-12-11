"""声音: 朗诵人声(tools/voice.py 提取) + 全部自制合成音效, 不含原曲。
时间一律用录音时间 ta(秒); 成片时间 = ta + 4.0。事件时刻与 src/scenes.swift 的画面事件一一对应。"""
import subprocess, sys
from pathlib import Path
import numpy as np
from scipy import signal, ndimage as ndi
from numba import njit
ROOT = Path(__file__).resolve().parents[1]
SR = 48000; LEAD = 4.0; TOTAL = 40.8; N = int(TOTAL*SR)
rng = np.random.default_rng(1935)
def n_(s): return int(round(s*SR))
def tt(dur): return np.arange(n_(dur))/SR
def noise(dur): return rng.standard_normal(n_(dur))
def filt(x, kind, f, order=2):
    if kind == "bp": sos = signal.butter(order, [f[0]/(SR/2), f[1]/(SR/2)], "bandpass", output="sos")
    else: sos = signal.butter(order, f/(SR/2), {"lp":"lowpass","hp":"highpass"}[kind], output="sos")
    return signal.sosfilt(sos, x, axis=0)
def lp(x,f,o=2): return filt(x,"lp",f,o)
def hp(x,f,o=2): return filt(x,"hp",f,o)
def bp(x,a,b,o=2): return filt(x,"bp",(a,b),o)
@njit
def svf(x, fc, q):
    y = np.empty_like(x); lo = 0.0; bd = 0.0
    for i in range(x.size):
        f = 2.0*np.sin(np.pi*min(fc[i], 9000.0)/48000.0)
        lo += f*bd; hi = x[i] - lo - bd/q; bd += f*hi; y[i] = bd
    return y
def env_pts(dur, pts):
    t = tt(dur); p = np.array(pts, float); return np.interp(t, p[:,0], p[:,1])
def ad(dur, a, d):
    t = tt(dur); return np.minimum(1.0, t/max(a,1e-4))*np.exp(-np.maximum(t-a,0)/d)
def rand_lfo(dur, rate, seed):
    r = np.random.default_rng(seed); k = int(dur*rate)+4
    v = r.uniform(0,1,k); return np.interp(tt(dur)*rate, np.arange(k), ndi.gaussian_filter1d(v, 0.6))
def norm(x): return x/(np.abs(x).max()+1e-12)
class Bus:
    def __init__(s): s.x = np.zeros((N,2))
    def add(s, mono, ta, db=0.0, pan=0.0):
        i = n_(ta+LEAD)
        m = mono if mono.ndim == 2 else np.stack([mono*np.cos((pan+1)*np.pi/4), mono*np.sin((pan+1)*np.pi/4)], 1)*np.sqrt(2)
        a = max(0,-i); b = min(len(m), N-i)
        if b > a: s.x[i+a:i+b] += m[a:b]*10**(db/20)
dry = Bus(); wet = Bus(); far = Bus()       # 干声 / 大厅 / 群山回声
def put(m, ta, db, pan=0.0, rv=None, mt=None):
    dry.add(m, ta, db, pan)
    if rv is not None: wet.add(m, ta, db+rv, pan)
    if mt is not None: far.add(m, ta, db+mt, -pan*0.6)
def stereo_noise(dur, lo, hi, corr=0.35):
    c = noise(dur); a = noise(dur); b = noise(dur)
    x = np.stack([c*corr + a*(1-corr), c*corr + b*(1-corr)], 1)
    return bp(x, lo, hi)

# ---------------- 音色 ----------------
def wind(dur, bright=1.0, seed=1):
    out = np.zeros((n_(dur),2))
    for ch in range(2):
        base = noise(dur)
        for k,(f,g,q,rate) in enumerate(((190,1.0,1.1,0.45),(430,0.6,2.4,0.7),(900,0.28,3.5,1.1),(2100,0.07,1.5,1.7))):
            m = rand_lfo(dur, rate, seed*31+ch*7+k)
            fc = f*bright*(0.75 + 0.7*m)
            y = svf(base if k % 2 == 0 else noise(dur), fc, q)
            out[:,ch] += g*y*(0.25 + 1.1*m**2)
    return out/(np.std(out)+1e-9)*0.16
def boom(f0=44.0, dur=3.2, drop=70.0, grit=0.6):
    t = tt(dur); ph = 2*np.pi*(f0*t + drop*(1-np.exp(-t*16))/16)
    s = np.sin(ph)*ad(dur, 0.004, 0.75) + 0.45*np.sin(ph*1.52+1)*ad(dur,0.004,0.35)
    s += lp(noise(dur), 210)*ad(dur,0.002,0.22)*grit*2.6
    s += bp(noise(dur), 300, 1400)*ad(dur,0.001,0.05)*grit*0.7
    return norm(np.tanh(s*1.6))
def taiko(f0=72.0, dur=1.6, hard=1.0):
    t = tt(dur); s = 0
    for r,g,d in ((1.0,1.0,0.34),(1.59,0.55,0.2),(2.14,0.35,0.13),(2.65,0.2,0.09),(3.16,0.12,0.07)):
        s = s + g*np.sin(2*np.pi*f0*r*(t + 0.012*(1-np.exp(-t*30))/30*14) + r)*ad(dur,0.002,d)
    s += bp(noise(dur), 900, 4500)*ad(dur,0.0006,0.012)*0.8*hard
    s += lp(noise(dur), 500)*ad(dur,0.001,0.06)*0.9
    return norm(np.tanh(s*1.4))
def rock(dur, rate=70.0, lo=110, hi=1100):
    x = np.zeros(n_(dur)); k = int(rate*dur)
    for _ in range(k):
        i = rng.integers(0, max(1, n_(dur)-2400)); L = rng.integers(300, 2400)
        g = noise(L/SR)*np.exp(-np.arange(L)/(L*0.22))*rng.uniform(0.15,1.0)**2
        fa = rng.uniform(lo, hi*0.6); x[i:i+len(g)] += bp(g, fa, fa*rng.uniform(1.5,2.6))[:len(g)]
    x += lp(noise(dur), 120)*1.6
    return norm(x)
def brush(dur, strokes=((0.0,0.38),(0.42,0.72),(0.78,1.0))):
    x = bp(noise(dur), 900, 6500, 2)*0.6 + bp(noise(dur), 250, 900)*0.5
    e = np.zeros(n_(dur)); t = tt(dur)/dur
    for a,b in strokes:
        u = np.clip((t-a)/(b-a),0,1); e += np.sin(np.pi*u)**0.7*((t>=a)&(t<b))
    e *= 0.6 + 0.6*rand_lfo(dur, 38, 11)
    return norm(x*e)
def hoof(pitch=1.0, bright=1.0):
    dur = 0.28; t = tt(dur)
    s = np.sin(2*np.pi*(62*pitch*t + 60*pitch*(1-np.exp(-t*55))/55))*ad(dur,0.0015,0.045)
    s += bp(noise(dur), 700*pitch, 3600*pitch)*ad(dur,0.0005,0.009)*0.75*bright
    s += np.sin(2*np.pi*rng.uniform(520,880)*pitch*t)*ad(dur,0.0008,0.016)*0.35*bright
    s += lp(noise(dur), 800)*ad(dur,0.002,0.05)*0.35
    return norm(s)
HOOFS = [hoof(rng.uniform(0.82,1.22), rng.uniform(0.6,1.2)) for _ in range(48)]
def gallop(a, b, period, db, pan=(0.0,0.0), beats=(0.0,0.085,0.19,0.275), fade=0.08, rv=-14, mt=None, jit=0.008):
    t = a
    while t < b:
        for j,o in enumerate(beats):
            at = t + o + rng.normal(0,jit)
            if a <= at < b:
                g = min(1.0, (at-a)/fade+0.2)*min(1.0, (b-at)/fade+0.2); p = np.interp(at, [a,b], pan)
                put(HOOFS[rng.integers(48)], at, db + 20*np.log10(g) + (0,-2,-1,1.5)[j] + rng.normal(0,1.0), p, rv, mt)
        t += period
def herd(a, b, ramp, db):
    L = n_(b-a+0.5); out = np.zeros((L,2)); dens = np.interp(np.arange(L)/SR, [p[0]-a for p in ramp], [p[1] for p in ramp])
    cum = np.cumsum(dens)/SR; times = np.searchsorted(cum, np.arange(0.5, cum[-1], 1.0))
    for i in times:
        i = int(i + rng.integers(-600,600)); h = HOOFS[rng.integers(48)]; g = rng.uniform(0.05,1.0)**2; p = rng.uniform(-1,1)
        if i < 0 or i+len(h) >= L: continue
        out[i:i+len(h),0] += h*g*np.cos((p+1)*np.pi/4); out[i:i+len(h),1] += h*g*np.sin((p+1)*np.pi/4)
    d = dens/dens.max()
    rum = stereo_noise((b-a+0.5), 28, 150, 0.3)[:L]; rum *= (d*(0.7+0.6*rand_lfo(b-a+0.5, 7, 3)[:L]))[:,None]
    out = norm(out) + norm(rum)*0.62
    fo = n_(0.35); out[-fo:] *= np.linspace(1,0,fo)[:,None]
    put(out, a, db, 0, rv=-12)
def whoosh(dur, f0, f1, q=2.0, peak=0.65, sharp=2.0):
    t = tt(dur)/dur; fc = f0*(f1/f0)**t
    e = np.where(t < peak, (t/peak)**sharp, np.clip((1-t)/(1-peak),0,1)**1.6)
    return norm(svf(noise(dur), fc, q)*e)
def torches(dur, rate, seed=5):
    r = np.random.default_rng(seed); L = n_(dur); out = np.zeros((L,2))
    for _ in range(int(rate*dur)):
        i = r.integers(0, L-2000); d = r.uniform(0.001,0.007); m = n_(d*5)
        c = r.standard_normal(m)*np.exp(-np.arange(m)/(SR*d)); fa = r.uniform(900,4200)
        c = bp(c, fa, fa*1.8)*r.uniform(0.05,1.0)**2.5; p = r.uniform(-0.9,0.9)
        out[i:i+m,0] += c*(1-p)/2; out[i:i+m,1] += c*(1+p)/2
    hiss = stereo_noise(dur, 250, 1800, 0.2); hiss *= (0.5+rand_lfo(dur,9,seed+1))[:,None]
    return norm(out) + norm(hiss)*0.12
def bell(f, dur, partials, decay, beat=0.7):
    t = tt(dur); s = np.zeros((len(t),2))
    for k,(r,g,d) in enumerate(partials):
        for ch in range(2):
            fr = f*r + (ch-0.5)*beat*(1+0.3*k)
            s[:,ch] += g*(np.sin(2*np.pi*fr*t + k) + 0.55*np.sin(2*np.pi*(fr+beat*(0.6+0.2*k))*t + 2*k))*np.exp(-t/(decay*d))
    s *= np.minimum(1, t/0.004)[:,None]
    return norm(s)
TEMPLE = ((0.5,0.55,1.4),(1.0,1.0,1.0),(1.19,0.7,0.75),(1.5,0.32,0.6),(2.0,0.52,0.5),(2.51,0.22,0.36),(2.66,0.2,0.33),(3.01,0.15,0.26),(4.17,0.08,0.18),(5.43,0.04,0.12))
SWORD = ((1.0,0.7,1.0),(1.507,1.0,0.85),(2.331,0.8,0.7),(3.047,0.6,0.55),(4.213,0.45,0.42),(5.39,0.28,0.3),(6.82,0.16,0.22))
STAR = ((1.0,1.0,1.0),(2.756,0.45,0.5),(5.404,0.18,0.25),(8.93,0.06,0.15))
def shimmer(dur, rate, env, freqs, seed=9):
    r = np.random.default_rng(seed); L = n_(dur); out = np.zeros((L,2))
    for _ in range(int(rate*dur)):
        i = r.integers(0, L-100); m = min(n_(r.uniform(0.25,0.9)), L-i); t = np.arange(m)/SR
        f = r.choice(freqs)*r.uniform(0.997,1.003); g = np.sin(np.pi*np.arange(m)/m)**2*np.sin(2*np.pi*f*t)*r.uniform(0.2,1.0)
        p = r.uniform(-1,1); out[i:i+m,0] += g*(1-p)/2; out[i:i+m,1] += g*(1+p)/2
    return norm(out*env_pts(dur, env)[:,None])
def horn(f, dur, att=0.28):
    t = tt(dur); s = np.zeros((len(t),2)); vib = 1 + 0.004*np.sin(2*np.pi*4.6*t)*np.clip((t-0.4)/0.5,0,1)
    bend = 1 - 0.035*np.exp(-t*11)
    for ch,det in enumerate((0.996,1.005)):
        ph = np.cumsum(2*np.pi*f*det*vib*bend)/SR
        for h in range(1,26):
            form = 0.35 + np.exp(-((f*h-520)/330.0)**2) + 0.7*np.exp(-((f*h-1150)/420.0)**2)
            on = np.clip((t - 0.004*h)/(att*(0.5+h/14)), 0, 1)
            s[:,ch] += np.sin(h*ph + h*h*0.3 + ch)*form/h**0.85*on
    s += stereo_noise(dur, 300, 2400)*0.06
    rel = np.clip((dur - t)/0.45, 0, 1)
    return norm(np.tanh(norm(s)*1.5)*rel[:,None])
def surf(dur, env_lo, env_hi, seed=2):
    lo = stereo_noise(dur, 45, 420, 0.25); mid = stereo_noise(dur, 400, 2000, 0.2); hi = stereo_noise(dur, 2500, 9000, 0.15)
    m = 0.6 + 0.8*rand_lfo(dur, 2.3, seed)
    eL = env_pts(dur, env_lo)[:,None]; eH = env_pts(dur, env_hi)[:,None]
    return norm((norm(lo)*1.0 + norm(mid)*0.55)*eL*m[:,None] + norm(hi)*0.55*eH*(0.5+0.9*rand_lfo(dur,11,seed+3))[:,None])
def crash(dur=3.0, f0=9000, f1=180, tau=0.55):
    t = tt(dur); fc = f1 + (f0-f1)*np.exp(-t/tau)
    s = np.stack([svf(noise(dur), fc, 0.8), svf(noise(dur), fc*1.13, 0.8)], 1)
    return norm(s*ad(dur,0.004,dur*0.28)[:,None])
def flag_flaps(dur, rate=7.5, seed=4):
    r = np.random.default_rng(seed); L = n_(dur); out = np.zeros((L,2)); t = 0.0
    while t < dur-0.2:
        m = n_(r.uniform(0.05,0.13)); i = n_(t); g = noise(m/SR)*np.sin(np.pi*np.arange(m)/m)**3
        fa = r.uniform(140,420); c = bp(g, fa, fa*r.uniform(3,6))*r.uniform(0.4,1.0); p = r.uniform(-0.8,0.8)
        out[i:i+m,0] += c*(1-p)/2; out[i:i+m,1] += c*(1+p)/2; t += r.uniform(0.6,1.5)/rate
    return norm(out)
def ice_click(f=None):
    f = f or rng.uniform(1400,6500); dur = 0.22; t = tt(dur)
    s = np.sin(2*np.pi*f*t)*ad(dur,0.0003,rng.uniform(0.008,0.04)) + 0.6*np.sin(2*np.pi*f*rng.uniform(1.31,1.83)*t)*ad(dur,0.0003,0.015)
    s += hp(noise(dur), 2500)*ad(dur,0.0002,0.004)*1.4
    return norm(s)
def sky_crack(at, db, big=1.0):
    s = hp(noise(0.5), 350)*ad(0.5,0.0004,0.035) + bp(noise(0.5), 90, 700)*ad(0.5,0.001,0.12)*1.2
    put(norm(s), at, db, rng.uniform(-0.5,0.5), rv=-8, mt=-10)
    for _ in range(int(14*big)):
        put(ice_click(), at + rng.exponential(0.09), db - rng.uniform(5,16), rng.uniform(-1,1), rv=-9)

# ================= 编排 =================
# 序: 山风, 远鼓, 刻字
w = wind(5.4, 0.9, 1); w *= env_pts(5.4, [(0,0),(1.6,0.8),(3.4,1.0),(4.0,0.8),(4.4,0.25),(5.4,0)])[:,None]
put(w, -4.0, -15, rv=-18)
for at,g in ((-3.75,-17),(-1.95,-15),(-0.85,-12)): put(taiko(50, 2.6, 0.35), at, g, 0, rv=-2, mt=-6)
for k,(a,b) in enumerate(((-3.75,-3.05),(-3.12,-2.45),(-2.52,-1.85),(-1.95,-1.42),(-1.48,-1.16),(-1.18,-0.86))):
    put(brush(b-a, ((0,0.18),(0.2,0.4),(0.42,0.6),(0.62,0.8),(0.82,1.0))), a, -34, 0.35-0.14*k, rv=-10)
sw = crash(1.5, 5200, 300, 0.4)[::-1]; put(sw, 0.11-1.5, -19, rv=-8)
put(norm(lp(noise(1.2),90))*env_pts(1.2,[(0,0),(1.1,1),(1.2,0)]), -1.1, -17)
# 三次「山」: 运笔 -> 山起
for k,(w0,w1,h) in enumerate(((0.07,0.52,0.57),(9.17,9.62,9.69),(18.99,19.52,19.59))):
    put(brush(w1-w0), w0, -22, -0.1, rv=-12)
    put(boom((46,40,50)[k], 3.4, 78, 0.8), h, (-6.5,-5.5,-6.0)[k], 0, rv=-9, mt=-9)
    put(taiko((66,58,74)[k], 2.0), h, -9, -0.15, rv=-4, mt=-5)
    r = rock(0.85, 150); r *= env_pts(0.85,[(0,0),(0.05,1),(0.35,0.7),(0.85,0)])[:len(r)]; put(r, h-0.02, -13, 0.1, rv=-10)
    put(whoosh(0.55, 180, 2400, 1.3, 0.8), (w1-0.42,w1-0.42,w1-0.42)[k]+0.0, -20, 0.2, rv=-10)
put(bell(233.0, 3.0, SWORD, 0.9, 1.1), 19.59, -24, 0.2, rv=-6)
# 一: 快马
w = wind(3.2, 1.5, 3); w *= env_pts(3.2,[(0,0),(0.2,1),(2.5,0.9),(2.9,0.5),(3.2,0)])[:,None]; put(w, 1.05, -19)
put(whoosh(0.6, 250, 1800, 1.2, 0.7), 0.75, -17, rv=-10)
gallop(1.16, 3.93, 16/29, -13.5, (-0.45, 0.35), mt=-17)
put(boom(52, 1.6, 40, 0.5), 3.43, -14, 0.15, rv=-12); put(HOOFS[3], 3.43, -8, 0.2, rv=-8, mt=-8)
# 惊回首: 甩镜, 勒马, 喷鼻
put(whoosh(0.55, 220, 4200, 1.4, 0.45), 3.82, -9.5, -0.5, rv=-12); put(boom(58, 1.5, 30, 0.35), 3.95, -15, 0, rv=-10)
for at,g,p in ((4.10,-15,0.1),(4.24,-18,0.2),(4.47,-21,0.15),(5.0,-26,0.1)): put(HOOFS[rng.integers(48)], at, g, p, rv=-8, mt=-8)
for at,d in ((4.55,0.34),(4.97,0.22)):
    s = bp(noise(d), 260, 1900)*env_pts(d,[(0,0),(0.03,1),(d*0.5,0.45),(d,0)])*(0.65+0.35*np.sin(2*np.pi*27*tt(d))); put(norm(s), at, -24, 0.18, rv=-12)
# 离天三尺三: 夜, 火把长龙, 星
w = wind(5.4, 0.8, 5); w *= env_pts(5.4,[(0,0),(0.6,0.8),(2.4,1.0),(4.0,0.85),(5.4,0)])[:,None]; put(w, 3.9, -15, rv=-15)
tq = torches(5.5, 34, 5); tq *= env_pts(5.5,[(0,0),(0.5,0.6),(1.6,1.0),(3.0,0.7),(5.5,0)])[:,None]; put(tq, 3.95, -14.5, rv=-16)
for i,at in enumerate(np.arange(4.4, 7.4, 0.47)):                    # 队伍脚步
    s = lp(noise(0.2), 320)*ad(0.2,0.012,0.05); put(norm(s), at+rng.normal(0,0.015), -25 - i*0.6, rng.uniform(-0.4,0.4), rv=-10)
put(bell(740.0, 2.6, STAR, 0.8, 0.9), 6.07, -22, -0.35, rv=-4)
put(bell(1108.7, 4.2, STAR, 1.5, 1.2), 7.03, -13.5, 0.15, rv=-3, mt=-8)
put(bell(554.4, 4.0, STAR, 1.3, 0.8), 7.04, -19, -0.2, rv=-3)
put(boom(36, 2.8, 20, 0.15), 7.03, -15, 0, rv=-8)
put(shimmer(3.2, 46, [(0,0),(0.3,0.6),(1.7,1.0),(2.4,0.5),(3.2,0)], [1108.7,1318.5,1661.2,1975.5,2217.5,2637.0,3322.4]), 6.2, -23, rv=-4)
put(crash(1.2, 4200, 400, 0.35)[::-1], 9.15-1.18, -20, rv=-10)
# 二: 倒海翻江 -> 巨澜
put(boom(34, 3.0, 55, 0.7), 10.29, -8, -0.3, rv=-8, mt=-10); put(taiko(54, 2.0), 10.30, -11, 0.2, rv=-5)
s = surf(4.4, [(0,0.25),(0.25,0.8),(0.8,0.45),(1.6,0.6),(2.05,0.95),(2.5,0.7),(3.1,1.0),(3.5,0.8),(3.65,0.2),(4.4,0)], [(0,0),(1.0,0.2),(2.0,0.55),(2.6,0.5),(3.3,1.0),(3.7,0.4),(4.4,0)])
put(s, 10.15, -9.5, rv=-14)
put(rock(3.3, 40, 60, 500)*env_pts(3.3,[(0,0.8),(1.0,0.5),(2.2,1.0),(3.3,0.2)]), 10.3, -17, rv=-12)
for at,g,p in ((11.42,-17,0.5),(11.82,-14,-0.5),(12.32,-11,0.4)): put(whoosh(0.95, 120, 1500, 1.0, 0.75), at, g, p, rv=-10)
put(boom(31, 3.6, 40, 0.9), 12.3, -7, 0, rv=-7, mt=-9)
put(crash(2.4, 9500, 220, 0.5), 12.95, -12, -0.2, rv=-10)
put(crash(2.8, 11000, 200, 0.55), 13.43, -7.5, 0.1, rv=-9, mt=-12); put(boom(38, 2.6, 65, 1.0), 13.45, -8, 0, rv=-10)
# 奔腾急: 贴身奔马
put(whoosh(0.4, 300, 3800, 1.3, 0.8), 13.55, -11, 0.5)
for k,(off,db_,p) in enumerate(((0.0,-11,0.0),(0.21,-15,-0.6),(0.37,-16,0.6),(0.11,-18,0.25))):
    gallop(13.8+off*0.3, 15.02, (0.46,0.49,0.52,0.43)[k], db_, (p,p-0.3), fade=0.05)
put(flag_flaps(1.4, 9), 13.75, -17, rv=-14)
for at in (13.8, 14.38): put(taiko(62, 1.4), at, -9, 0, rv=-6, mt=-10)
# 万马战犹酣: 蹄海, 战鼓, 号角
herd(14.7, 19.0, [(14.7,5),(15.02,60),(16.0,330),(16.46,560),(17.6,600),(18.4,480),(18.9,220),(19.2,20)], -9.0)
drums = [(15.02,-5,56),(15.55,-13,84),(15.81,-14,84),(16.07,-9,70),(16.46,-5,52),(16.72,-14,86),(16.98,-10,70),(17.24,-13,84),(17.37,-13,84),(17.50,-8,64),(17.76,-13,84),(17.89,-12,84),(18.02,-8,60),(18.15,-12,86),(18.28,-11,86),(18.41,-9,70),(18.54,-9,70),(18.66,-8,64),(18.78,-7,60)]
for at,g,f in drums: put(taiko(f, 1.8 if g > -7 else 0.8), at, g-1.0, (f-70)/50, rv=-8, mt=-14 if g > -9 else None)
for at,f,d,g,p in ((15.02,98.0,1.55,-17,-0.4),(16.46,146.8,1.75,-16,0.4),(16.62,98.0,1.55,-19,-0.2)): put(horn(f, d), at, g, p, rv=-5, mt=-10)
put(boom(35, 3.0, 50, 0.7), 15.02, -9, 0, rv=-10); put(boom(33, 3.0, 50, 0.7), 16.46, -9, 0, rv=-10)
fl = flag_flaps(2.2, 8.5, 12); fl *= env_pts(2.2,[(0,0),(0.4,0.7),(1.5,1.0),(2.2,0.6)])[:,None]; put(fl, 16.8, -13, rv=-14)
put(whoosh(0.62, 130, 2600, 0.9, 0.82), 18.52, -7, -0.5, rv=-14)
# 三: 刺破青天
r = rock(0.36, 200, 80, 900); put(r*env_pts(0.36,[(0,0.1),(0.34,1),(0.36,0.6)])[:len(r)], 20.1, -9)
put(whoosh(0.36, 90, 6000, 2.2, 0.97, 2.2), 20.10, -8, 0, rv=-14)
put(boom(30, 4.2, 100, 1.0), 20.44, -3.5, 0, rv=-7, mt=-8); put(taiko(48, 2.4), 20.44, -7, 0.1, rv=-4, mt=-6)
put(bell(311.0, 5.0, SWORD, 1.8, 1.6), 20.445, -13, -0.1, rv=-5, mt=-10)
sky_crack(20.46, -9, 1.8); sky_crack(20.66, -15, 0.8)
put(crash(2.6, 8000, 300, 0.7), 20.45, -17, rv=-8)
sh = whoosh(1.0, 1400, 8200, 7.0, 0.75, 1.4); put(sh, 21.36, -17, 0.15, rv=-6)
put(bell(1244.5, 2.4, SWORD, 0.7, 2.0), 22.05, -22, 0.35, rv=-4)
put(taiko(60, 1.6), 21.41, -15, 0, rv=-6)
w = wind(4.2, 1.2, 8); w *= env_pts(4.2,[(0,0),(0.8,0.8),(2.6,0.6),(4.2,0)])[:,None]; put(w, 20.6, -22, rv=-14)
# 天欲堕: 裂纹蔓延, 天塌
for i,at in enumerate((23.64,23.86,24.05,24.2,24.33,24.43,24.52)): sky_crack(at, -13 + i*0.9, 0.8+i*0.25)
for _ in range(190):
    at = 23.62 + 1.9*rng.beta(2.2,1.8); put(ice_click(), at, rng.uniform(-30,-17), rng.uniform(-1,1), rv=-9)
r = rock(2.3, 85, 50, 600); put(r*env_pts(2.3,[(0,0.1),(0.9,0.8),(1.25,1.0),(1.8,0.45),(2.3,0)])[:len(r)], 23.6, -8, rv=-12)
for at,p in ((23.95,-0.7),(24.2,0.6),(24.45,-0.2),(24.65,0.8),(24.85,-0.6)): put(whoosh(0.7, 2600, 160, 1.4, 0.55, 1.4), at, -14, p, rv=-10)
put(boom(29, 3.0, 80, 1.0), 24.8, -5.5, 0, rv=-9, mt=-12); put(crash(1.1, 9000, 500, 0.4), 24.8, -14, rv=-8)
# 赖以拄其间: 柱定, 裂天补合
rev = crash(1.15, 7000, 250, 0.4)[::-1]; put(rev, 26.39-1.14, -13, rv=-12)
put(boom(33, 4.4, 60, 0.6), 26.39, -4.5, 0, rv=-5, mt=-7); put(taiko(46, 2.6), 26.39, -7.5, 0, rv=-3, mt=-6)
put(bell(77.8, 6.0, TEMPLE, 2.4), 26.39, -14, 0, rv=-8)
tq = torches(3.4, 40, 15); tq *= env_pts(3.4,[(0,0),(0.4,0.8),(2.4,0.7),(3.4,0)])[:,None]; put(tq, 25.5, -21, rv=-14)
put(shimmer(2.4, 70, [(0,0),(0.55,0.35),(1.2,1.0),(1.45,0.85),(2.4,0)], [622.3,932.3,1244.5,1396.9,1864.7,2489.0,2793.8,3729.3], 21), 26.55, -15.5, rv=-3)
for _ in range(110):
    at = 26.9 + 0.88*rng.beta(2.4,1.5); put(ice_click(rng.choice([1864.7,2489.0,2793.8,3729.3,4186.0])), at, rng.uniform(-33,-22), rng.uniform(-1,1), rv=-4)
put(boom(41, 3.4, 45, 0.5), 27.75, -7, 0, rv=-7, mt=-9); put(bell(622.3, 4.5, STAR, 1.7, 1.0), 27.75, -13, 0.1, rv=-3)
put(bell(155.6, 5.0, TEMPLE, 2.0), 27.75, -15, -0.1, rv=-6)
put(crash(1.0, 6500, 500, 0.3)[::-1], 28.42-0.98, -14, rv=-8)
# 尾: 凌空见字 -> 压平成版画
put(boom(36, 3.6, 40, 0.35), 28.96, -9, 0, rv=-7, mt=-10); put(taiko(52, 2.4, 0.5), 28.96, -11, 0, rv=-3, mt=-6)
w = wind(5.6, 1.1, 13); w *= env_pts(5.6,[(0,0),(0.5,1.0),(1.6,0.8),(2.8,0.45),(3.6,0.15),(5.6,0)])[:,None]; put(w, 28.3, -16, rv=-14)
put(whoosh(1.7, 3200, 130, 0.9, 0.4, 1.2), 30.0, -17, 0, rv=-12)
put(taiko(58, 1.4, 0.4), 31.70, -12, 0, rv=-9); s = bp(noise(0.5), 500, 5000)*ad(0.5,0.02,0.09); put(norm(s), 31.71, -23, rv=-10)
for k,(a,b) in enumerate(((31.38,32.5),(32.22,32.78),(32.44,33.3))):
    put(brush(b-a, ((0,0.14),(0.17,0.31),(0.34,0.48),(0.51,0.65),(0.68,0.82),(0.85,1.0))), a, -32, -0.35-0.1*k, rv=-12)
put(taiko(96, 0.9, 1.4), 32.88, -9, -0.45, rv=-10); s = bp(noise(0.3), 800, 6000)*ad(0.3,0.001,0.025); put(norm(s), 32.88, -17, -0.45, rv=-12)
put(bell(65.4, 8.0, TEMPLE, 3.2, 0.55), 33.05, -8.5, 0, rv=-7, mt=-14)
w = wind(4.2, 0.7, 17); w *= env_pts(4.2,[(0,0),(1.2,0.7),(2.6,0.5),(4.2,0)])[:,None]; put(w, 32.6, -25, rv=-12)

# ================= 混音 =================
def ir(dur, t60, lo, hi, seed, early=()):
    r = np.random.default_rng(seed); t = tt(dur)
    h = r.standard_normal((len(t),2))*np.exp(-6.9*t/t60)[:,None]
    h = bp(h, lo, hi); h[:n_(0.025)] = 0; fi = n_(0.03); h[n_(0.025):n_(0.025)+fi] *= np.linspace(0,1,fi)[:,None]
    h /= np.sqrt((h**2).sum(0))
    for d,g,p in early:
        k = n_(d); blob = lp(r.standard_normal(n_(0.03)), 2400)*np.hanning(n_(0.03)); blob /= np.sqrt((blob**2).sum())
        h[k:k+len(blob),0] += blob*g*(1-p); h[k:k+len(blob),1] += blob*g*(1+p)
    return h
def conv(x, h): return np.stack([signal.fftconvolve(x[:,c], h[:,c])[:N] for c in range(2)], 1)
HALL = ir(4.0, 2.8, 110, 6800, 3)
MOUNT = ir(3.2, 1.6, 150, 2600, 8, ((0.31,0.75,-0.7),(0.52,0.55,0.65),(0.83,0.4,-0.35),(1.24,0.26,0.4),(1.8,0.14,0.0)))
sfx = dry.x + conv(wet.x, HALL)*0.85 + conv(far.x, MOUNT)*0.8
# 人声
raw = subprocess.run(["ffmpeg","-v","error","-i",str(ROOT/"assets/audio/voice.wav"),"-f","f32le","-ac","1","-ar",str(SR),"-"], capture_output=True, check=True).stdout
v = np.frombuffer(raw, np.float32).astype(np.float64)
v = v + 0.22*bp(v, 2200, 6500, 1)                       # 提一点字头
env = np.sqrt(ndi.uniform_filter1d(v**2, n_(0.12))+1e-12)
g = np.clip((0.2/np.maximum(env, 0.05))**0.35, 0.7, 1.55); v = v*ndi.uniform_filter1d(g, n_(0.08))   # 轻压缩
act = np.abs(v) > 0.02; v *= 10**(-15.0/20)/np.sqrt((v[act]**2).mean())
voc = Bus(); voc.add(np.stack([v,v],1), 0.0)
send = Bus(); send.add(np.stack([v,v],1), 0.0)
echo = Bus()
for a,b in ((0.05,0.68),(9.14,9.82),(18.93,19.50)):       # 三声「山」在群山间回应
    seg = v[n_(a):n_(b)].copy(); f_ = n_(0.05); seg[:f_] *= np.linspace(0,1,f_); seg[-f_:] *= np.linspace(1,0,f_)
    for d,db_,p,cut in ((0.40,-13,-0.75,2600),(0.78,-19,0.7,1700),(1.22,-26,-0.3,1100)):
        echo.add(lp(seg, cut), a+d, db_, p)
tail = Bus()                                              # 句尾多给混响, 掩住剔唱腔的收口
for a,b in ((6.6,7.42),(13.0,13.55),(17.2,17.75),(21.9,22.5),(24.4,25.05),(27.6,28.3)):
    seg = v[n_(a):n_(b)].copy(); f_ = n_(0.2); seg[:f_] *= np.linspace(0,1,f_); tail.add(np.stack([seg,seg],1), a)
VR = ir(3.4, 2.3, 180, 5600, 12, ((0.07,0.3,-0.5),(0.115,0.24,0.5)))
voice = voc.x + conv(send.x, VR)*10**(-15/20) + conv(tail.x, VR)*10**(-10/20) + echo.x + conv(echo.x, VR)*0.3
# 人声说话时音效让路
ve = np.sqrt(ndi.uniform_filter1d((voc.x[:,0])**2, n_(0.09))+1e-12)
duck = np.clip((20*np.log10(ve)+38)/20, 0, 1)
duck = np.maximum(duck, np.roll(duck, -n_(0.06)))
a_, r_ = np.exp(-1/n_(0.04)), np.exp(-1/n_(0.28))
@njit
def follow(x, a, r):
    y = np.empty_like(x); s = 0.0
    for i in range(x.size):
        c = a if x[i] > s else r; s = c*s + (1-c)*x[i]; y[i] = s
    return y
duck = follow(duck, a_, r_)
# 让路主要让中频, 低频的轰鸣保留一些
low = lp(sfx, 180, 2); high = sfx - low
mid = bp(high, 300, 4200, 2); rest = high - mid
sfx_d = low*(10**(-5.0*duck/20))[:,None] + rest*(10**(-7.0*duck/20))[:,None] + mid*(10**(-12.0*duck/20))[:,None]
sfx_d = hp(sfx_d, 24)
mix = voice + sfx_d*10**(-2.0/20); sfx_d *= 10**(-2.0/20); mix = voice + sfx_d
t_all = np.arange(N)/SR - LEAD
mix *= np.clip((t_all + 4.0)/0.5, 0, 1)[:,None]
mix *= np.clip((36.8 - t_all)/2.2, 0, 1)[:,None]**1.4
def limit(x, ceil):
    pk = np.abs(x).max(1); g = np.minimum(1.0, ceil/np.maximum(pk, 1e-9))
    w = n_(0.005); g = ndi.minimum_filter1d(g, 2*w+1); g = ndi.uniform_filter1d(g, w)
    g = -follow(-g, np.exp(-1/n_(0.001)), np.exp(-1/n_(0.12)))
    g = np.minimum(g, np.minimum(1.0, ceil/np.maximum(pk,1e-9)))
    return x*g[:,None]
def lufs(x):
    p = subprocess.run(["ffmpeg","-hide_banner","-nostats","-f","f32le","-ac","2","-ar",str(SR),"-i","-","-af","ebur128=peak=true","-f","null","-"], input=x.astype(np.float32).tobytes(), capture_output=True)
    s = p.stderr.decode().split("Summary:")[-1]
    I = float(s.split("I:")[1].split("LUFS")[0]); TP = float(s.split("Peak:")[1].split("dBFS")[0]); return I, TP
target = -14.0; gain = 1.0
for it in range(4):
    y = limit(mix*gain, 10**(-1.6/20)); I, TP = lufs(y); gain *= 10**((target-I)/20)
    if abs(I-target) < 0.25: break
out = ROOT/"out/mix.wav"; out.parent.mkdir(exist_ok=True)
def save(path, x): subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ac","2","-ar",str(SR),"-i","-","-c:a","pcm_s24le",str(path)], input=x.astype(np.float32).tobytes(), check=True)
save(out, y); save(ROOT/"out/mix_sfx_only.wav", limit(sfx_d*gain, 10**(-1.6/20))); 
print(f"I={I} LUFS  TP={TP} dBTP  gain={20*np.log10(gain):.1f} dB")
def db(a): return 20*np.log10(np.sqrt((a**2).mean())+1e-12)
print("人声/音效 (dB), 按句:")
for a,b,nm in ((0.09,0.58,"山"),(1.2,3.45,"快马"),(5.0,7.3,"离天"),(10.3,13.46,"倒海"),(15.05,17.68,"万马"),(20.07,22.45,"刺破"),(23.6,24.97,"天欲堕"),(25.53,28.22,"赖以")):
    i,j = n_(a+LEAD), n_(b+LEAD); print(f"  {nm}: {db(voice[i:j])-db(sfx_d[i:j]):5.1f} / 语音频段 {db(bp(voice[i:j],300,4000,4))-db(bp(sfx_d[i:j],300,4000,4)):5.1f};", end="")
print()
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
fig, ax = plt.subplots(3,1, figsize=(22,10))
for a_x, sig, nm in ((ax[0], y, "mix"), (ax[1], sfx_d*gain, "sfx")):
    f_,t_,Z = signal.stft(sig.mean(1), SR, nperseg=2048, noverlap=1024); a_x.pcolormesh(t_-LEAD, f_, 20*np.log10(np.abs(Z)+1e-6), vmin=-100, vmax=-20, shading="auto"); a_x.set_yscale("symlog", linthresh=500); a_x.set_ylim(20,16000); a_x.set_title(nm)
for sig,lab in ((voice*gain,"voice"),(sfx_d*gain,"sfx"),(y,"mix")):
    e = 10*np.log10(ndi.uniform_filter1d((sig**2).mean(1), n_(0.1))+1e-9); ax[2].plot(np.arange(0,N,480)/SR-LEAD, e[::480], label=lab, lw=0.8)
ax[2].legend(); ax[2].set_ylim(-60,0)
for a_x in ax: a_x.set_xlim(-4, 36.8); a_x.set_xticks(range(-4,37))
plt.tight_layout(); plt.savefig(ROOT/"out/mix.png", dpi=75)
