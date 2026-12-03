# The hair's relief for the brush deposit (packages/engine/assets/brush/relief.bin; films/busuanzi-yongmei/docs/brush/DESIGN.md §5.2): Y01's
# measured relief (16-bit PNG, rows u along the hair × cols v across one brush width), 2× box-downsampled, as
# normal scores; plus a finer layer of hair lines the photographs (0.13 mm/px) could not resolve; equalized, so
# a byte is the share of the map below it and a threshold 1 − f leaves f of the hair touching. The fine layer
# is sized for the deposit's mapping: one brush width (2 × radius) across, `along` widths along.
#   python3 -I tools/brush/relief_bin.py films/busuanzi-yongmei/assets/refs/measure/Y01/relief/relief_painting_s0.png packages/engine/assets/brush/relief
#     [--width-mm 8] [--along 16] [--fine-across 0.07] [--fine-along 2.5] [--fine 0.45] [--seed 7]
import sys, json, argparse
import numpy as np
from PIL import Image
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('dst')
ap.add_argument('--width-mm', type=float, default=8.0)
ap.add_argument('--along', type=float, default=16.0)
ap.add_argument('--fine-across', type=float, default=0.07)
ap.add_argument('--fine-along', type=float, default=2.5)
ap.add_argument('--fine', type=float, default=0.45)
ap.add_argument('--seed', type=int, default=7)
o = ap.parse_args()
a = np.asarray(Image.open(o.src)).astype(np.float64) / 65535
h, w = a.shape
b = a.reshape(h // 2, 2, w // 2, 2).mean(axis=(1, 3))
R, C = b.shape

def ranks(x):
    flat = x.ravel()
    order = np.argsort(flat, kind='stable')
    r = np.empty(flat.size)
    r[order] = np.arange(flat.size)
    _, inv, counts = np.unique(flat, return_inverse=True, return_counts=True)
    avg = np.bincount(inv, weights=r) / counts      # ties (the saturated plateaus) share their mean rank
    return ((avg[inv] + 0.5) / flat.size).reshape(x.shape), counts.max() / flat.size

def normal_score(u):
    # inverse normal CDF (Acklam's rational approximation), enough for a rank transform
    p = np.clip(u, 1e-9, 1 - 1e-9)
    aa = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    bb = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
    cc = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    dd = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    q = np.where(p < 0.5, p, 1 - p)
    t = np.sqrt(-2 * np.log(q))
    x = (((((cc[0] * t + cc[1]) * t + cc[2]) * t + cc[3]) * t + cc[4]) * t + cc[5]) / ((((dd[0] * t + dd[1]) * t + dd[2]) * t + dd[3]) * t + 1)
    return np.where(p < 0.5, x, -x)

coarse_u, plateau = ranks(b)
coarse = normal_score(coarse_u)
# hair lines: white noise filtered by an anisotropic Gaussian (periodic along u through the FFT; across the
# map's width it is only ever mirrored, so its own wrap does not matter)
rng = np.random.default_rng(o.seed)
noise = rng.standard_normal((R, C))
mm_row = o.along * o.width_mm / R          # mm per row along
mm_col = o.width_mm / C                     # mm per column across
fu = np.fft.fftfreq(R, d=mm_row)[:, None]
fv = np.fft.fftfreq(C, d=mm_col)[None, :]
G = np.exp(-2 * np.pi ** 2 * ((fu * o.fine_along) ** 2 + (fv * o.fine_across) ** 2))
fine = np.real(np.fft.ifft2(np.fft.fft2(noise) * G))
fine /= fine.std()
u, _ = ranks(coarse + o.fine * fine)
q = np.clip(np.round(u * 255), 0, 255).astype(np.uint8)
q.tofile(o.dst + '.bin')
meta = {
    'source': 'Y01 relief_painting_s0 (Zou Fulei, Breath of Spring, 1360: dry-brush streaks measured, then synthesized), '
              f'with hair lines below its resolution (Gaussian noise, {o.fine_across} mm across × {o.fine_along} mm along, '
              f'{o.fine} of its normal score; seed {o.seed})',
    'rows': int(q.shape[0]), 'cols': int(q.shape[1]),
    'axes': 'row-major; rows = u along the hair (periodic), cols = v across one brush width',
    'value': 'h = byte / 255, equalized: the share of the map lower than it (1 reaches down first); h > 1 - f covers f of it',
    'sizedFor': {'widthMm': o.width_mm, 'alongWidths': o.along},
    'coverage50': float((q / 255 > 0.5).mean()),
    'plateau': float(plateau),
}
json.dump(meta, open(o.dst + '.json', 'w'), ensure_ascii=False, indent=1)
print(meta)
