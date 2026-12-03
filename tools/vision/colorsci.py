"""Small colour-science helpers (numpy): CIELAB, CIEDE2000, Kubelka–Munk slabs. Same formulas as src/pigments."""
import numpy as np


def lab(XYZ, W):
    f = lambda t: np.where(t > (6 / 29) ** 3, np.cbrt(np.maximum(t, 0)), t / (3 * (6 / 29) ** 2) + 4 / 29)
    x, y, z = (f(XYZ[..., i] / W[i]) for i in range(3))
    return np.stack([116 * y - 16, 500 * (x - y), 200 * (y - z)], -1)


def de2000(L1, L2):
    L1_, a1, b1 = L1[..., 0], L1[..., 1], L1[..., 2]
    L2_, a2, b2 = L2[..., 0], L2[..., 1], L2[..., 2]
    Cb = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    G = 0.5 * (1 - np.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1p = np.degrees(np.arctan2(b1, a1p)) % 360
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360
    dLp, dCp = L2_ - L1_, C2p - C1p
    dh = h2p - h1p
    dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh))
    dh = np.where(C1p * C2p == 0, 0, dh)
    dHp = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lbp, Cbp = (L1_ + L2_) / 2, (C1p + C2p) / 2
    hs = h1p + h2p
    hbp = np.where(np.abs(h1p - h2p) > 180, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2), hs / 2)
    hbp = np.where(C1p * C2p == 0, hs, hbp)
    T = (1 - 0.17 * np.cos(np.radians(hbp - 30)) + 0.24 * np.cos(np.radians(2 * hbp))
         + 0.32 * np.cos(np.radians(3 * hbp + 6)) - 0.20 * np.cos(np.radians(4 * hbp - 63)))
    dth = 30 * np.exp(-(((hbp - 275) / 25) ** 2))
    RC = 2 * np.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
    SL = 1 + 0.015 * (Lbp - 50) ** 2 / np.sqrt(20 + (Lbp - 50) ** 2)
    SC, SH = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    RT = -np.sin(np.radians(2 * dth)) * RC
    return np.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH))


def km_slab(K, S):
    """Kubelka–Munk slab of optical thicknesses K·X, S·X (per wavelength): reflectance and transmittance over black."""
    S = np.maximum(S, 1e-6)
    a = 1 + K / S
    b = np.sqrt(np.maximum(a * a - 1, 1e-12))
    y = np.minimum(b * S, 60)
    sh, ch = np.sinh(y), np.cosh(y)
    den = a * sh + b * ch
    return sh / den, b / den


def over(R1, T1, Rg):
    """layer (R1, T1) over a substrate of reflectance Rg (Kubelka 1954, symmetric layer)"""
    return R1 + T1 * T1 * Rg / (1 - R1 * Rg)
