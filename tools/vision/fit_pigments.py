"""V1 — pigment optics for 卜算子·咏梅 (films/busuanzi-yongmei/docs/vision/DESIGN.md §2).

Fits a two-constant Kubelka–Munk model (K(λ), S(λ) per unit amount) for the nine pigments of the painter's
palette, reduces everything to 16 box bands over 400–700 nm, validates against the measured 1 nm spectra with
CIEDE2000 under D65 and moonlight, and writes:

  packages/engine/src/pigments/data.ts               the band tables the engine uses (generated; do not edit)
  films/busuanzi-yongmei/docs/vision/img/v1_*.png        validation plots
  stdout                             markdown tables (pasted into films/busuanzi-yongmei/docs/vision/DESIGN.md)

  python3 -I tools/vision/fit_pigments.py films/busuanzi-yongmei/assets/refs

Amounts are in "coats" (遍): 1 = one full-strength application on xuan. Every assumption is listed in ASSUME
and in DESIGN.md §2.3.
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import specdata  # noqa: E402
from colorsci import lab, de2000, km_slab, over  # noqa: E402

N = 16
EDGES = np.linspace(400.0, 700.0, N + 1)

# --------------------------------------------------------------------------------------------- the palette
# id, 中文, CHSOS column (gum arabic, reflection probe; None = assumed R∞), layer, S0 (S per coat at 550 nm),
# β (S ∝ λ^−β), kmax (dyes: K per coat at the absorption maximum, sets S0), s_after (S scaled after K is fixed)
P = lambda pid, zh, col, layer, S0=None, beta=1.0, kmax=None, s_after=1.0, note='', granada=None: dict(
    id=pid, zh=zh, col=col, layer=layer, S0=S0, beta=beta, kmax=kmax, s_after=s_after, note=note, granada=granada)
PALETTE = [
    P('mo', '墨', 'lampblack', 'paper', S0=1.0, beta=1.0, s_after=0.1,
      note='carbon black (soot in glue): K ∝ λ^−1 from the masstone with S ∝ λ^−1; K per coat at 550 nm 7.4 (paper_lab '
           'inkK 7.2); then S × 0.1: soot in a fibre mat barely scatters, the masstone\'s 6 % floor is the gum film'),
    P('huaqing', '花青', 'indigo', 'paper', kmax=3.0, granada='Indigo-GA-Paper',
      note='indigo; a dye, soaks into the fibres. K/S shape from Reichert 2025\'s indigo in gum arabic on paper (a layer '
           'inverted over their gum-on-paper sample, S = 0.05 (λ/550)^−1), not the CHSOS masstone, whose early red '
           'rise (from 620 nm) makes thin washes violet'),
    P('zheshi', '赭石', 'redochre', 'paper', S0=1.0, beta=1.5,
      note='red ochre (hematite, 1–10 µm, levigated); used as a wash, so it goes into the mat'),
    P('tenghuang', '藤黄', 'gamboge', 'paper', kmax=3.0, note='gamboge gum-resin; a transparent yellow'),
    P('yanzhi', '胭脂', 'carminelake', 'paper', kmax=3.0,
      note='carmine lake (cochineal) standing in for safflower carthamin (no open spectrum); lac dye kept as alternative'),
    P('zhusha', '朱砂', 'vermilion', 'surface', S0=4.0, beta=0.5, note='vermilion / cinnabar HgS, < 20 µm, n ≈ 2.9: hides'),
    P('shiqing', '石青', 'azurite', 'surface', S0=2.5, beta=0.0,
      note='azurite, coarse (二青–三青, 40–100 µm): geometric-optics scattering, flat in λ'),
    P('shilv', '石绿', 'malachite', 'surface', S0=2.5, beta=0.0, note='malachite, coarse (< 120 µm)'),
    P('gefen', '蛤粉', None, 'surface', S0=0.8, beta=1.0,
      note='shell white (CaCO3) in glue: weak, translucent; R∞ assumed 0.93 → 0.96, faintly warm'),
]
ALTS = [P('yanzhi_lac', '胭脂(紫铆)', 'lacdye', 'paper', kmax=3.0, note='lac dye, the other historical 胭脂'),
        P('huaqing_chsos', '花青(CHSOS 靛蓝)', 'indigo', 'paper', kmax=3.0, note='the CHSOS indigo masstone (V1 花青)'),
        P('mo_vine', '墨(炭黑)', 'vineblack', 'paper', S0=1.0, s_after=0.1, note='vine black, alternative 墨')]

PAPER_KS550, PAPER_KS_SLOPE, PAPER_S, PAPER_MASS, BACKING = 0.018, 0.00718, 0.23, 5.0, 0.82
MASSTONE = 20.0  # coats: thick enough to hide the paper

ASSUME = """
- Masstones (CHSOS probe, gum arabic) are read as R∞ of the pigment as it sits matte on xuan: no Saunderson
  correction (the probe excludes the specular: carmine reads 1.0 % and gamboge 1.6 %, below any 4 % surface term).
- S per coat: S(λ) = S0 (λ/550)^−β. Minerals: S0 from hiding (朱砂 4, 石青/石绿 2.5, 赭石 1), β from grain size.
  Dyes: S0 chosen so that K per coat at the absorption maximum is 3 (a strong glaze); S stays ≪ K.
  墨: S0 = 1, which makes K per coat at 550 nm ≈ 7.4 (paper_lab inkK 7.2) and K ∝ λ^−1 (soot's Ångström exponent).
- 蛤粉: no usable spectrum (CHSOS chalk-in-gum reads 23–51 %: a translucent swatch on a dark ground or lost to
  the probe's lateral diffusion; Granada calcite on paper barely differs from the bare gum on paper).
  R∞ assumed 0.93 at 400 nm rising linearly to 0.96 at 700 nm, S0 = 0.8 per coat: one coat over black reads ≈ 0.44.
- Paper (生宣): paper_lab's RGB K/S (0.012, 0.018, 0.034) as a smooth exponential, K/S = 0.018 e^(−0.00718 (λ−550)),
  S = 0.23 per fibre layer, 5 layers, over a 0.82 backing.
- Layers: dyes, 墨 and 赭石 are fine/dissolved and soak into the fibre mat (added to the paper's K, S);
  minerals and 蛤粉 are caught by the surface fibres and form a layer on top (先染后罩).
"""


def bands_of(wl):
    return np.clip(np.searchsorted(EDGES, wl, side='right') - 1, 0, N - 1)


def band_mean(x, wl):
    """box mean over each band (the tails 380–400 and 700–780 are not averaged in: they take the end bands' value)"""
    return np.stack([x[..., (wl >= EDGES[b]) & (wl < EDGES[b + 1])].mean(-1) for b in range(N)], -1)


def band_sum(x, wl):
    """∑ x Δλ over each band, tails folded into the end bands (for sensor × illuminant weights)"""
    return np.bincount(bands_of(wl), weights=x, minlength=N)


def moon_v1(d):
    """provisional moonlight for V1 checks: ETR × lunar albedo ∝ λ^1.1 × Rayleigh at air mass 1.015 (V2 refines)"""
    um = d['wl'] / 1000
    tau = 0.008569 * um ** -4 * (1 + 0.0113 * um ** -2 + 0.00013 * um ** -4)
    return d['etr'] * (d['wl'] / 550) ** 1.1 * np.exp(-1.015 * tau)


def granada_layer_ks(d, name, substrate='Gum arabic-Paper', s=0.05, beta=1.0):
    """K/S of a thin dye layer measured on paper (Reichert 2025): invert KM for K over the bare substrate at an
    assumed small S; 1 nm, flat below 400 nm"""
    g = d['granada']
    wl = d['wl']
    get = lambda n: np.clip(np.interp(wl, g[n][0], g[n][1]), 0.003, 0.995)
    Rm, Rg = get(name), get(substrate)
    S = s * (wl / 550) ** -beta
    lo, hi = np.full_like(wl, -12.0), np.full_like(wl, 6.0)
    for _ in range(50):
        mid = 0.5 * (lo + hi)
        R1, T1 = km_slab(np.exp(mid), S)
        r = over(R1, T1, Rg)
        hi = np.where(r < Rm, mid, hi)
        lo = np.where(r < Rm, lo, mid)
    return np.exp(0.5 * (lo + hi)) / S


def pigment_ks(d, p):
    wl = d['wl']
    if p['col'] is None:  # 蛤粉
        Rinf = 0.93 + 0.03 * np.clip((wl - 400) / 300, 0, 1)
    elif p.get('granada'):
        ks = granada_layer_ks(d, p['granada'])
        Rinf = 1 + ks - np.sqrt(ks * ks + 2 * ks)
    else:
        Rinf = d['chsos'][p['col']]
    Rinf = np.clip(Rinf, 0.005, 0.995)
    ks = (1 - Rinf) ** 2 / (2 * Rinf)
    shape = (wl / 550) ** -p['beta']
    S0 = p['S0']
    if S0 is None:
        inb = (wl >= 400) & (wl <= 700)
        S0 = p['kmax'] / (ks * shape)[inb].max()
    S = S0 * shape
    return dict(p, S0=S0, Rinf=Rinf, KS=ks, K=ks * S, S=S * p['s_after'])


def paper_ks(wl):
    return PAPER_KS550 * np.exp(-PAPER_KS_SLOPE * (wl - 550))


def painting(K_paper_add, S_paper_add, K_surf, S_surf, wl_or_bands_ks, mass=PAPER_MASS):
    """the painting model: [surface layer] over [paper mat + soaked pigments] over the backing"""
    kp = wl_or_bands_ks
    Rp, Tp = km_slab(kp * PAPER_S * mass + K_paper_add, PAPER_S * mass + S_paper_add)
    Rpaper = over(Rp, Tp, BACKING)
    Rs, Ts = km_slab(K_surf, S_surf)
    return over(Rs, Ts, Rpaper)


def stack_R(pigs, amounts, kp, key=lambda p, k: p[k]):
    """reflectance of a recipe {pid: coats}; pigs indexed by id; kp the paper K/S on the same grid"""
    Kp = Sp = Ks = Ss = 0
    for pid, c in amounts.items():
        p = pigs[pid]
        if p['layer'] == 'paper':
            Kp = Kp + c * key(p, 'K'); Sp = Sp + c * key(p, 'S')
        else:
            Ks = Ks + c * key(p, 'K'); Ss = Ss + c * key(p, 'S')
    z = np.zeros_like(kp)
    return painting(Kp + z, Sp + z, Ks + z, Ss + z, kp)


def srgb(XYZ_rel):
    M = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]])
    c = np.clip(XYZ_rel @ M.T, 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)


def granada_test(refs, d, labb_fn=None):
    """Two-constant KM against measured mixtures and superpositions (Reichert et al. 2025, gum arabic on paper).

    Each single paint is a layer over the bare paper (the egg-glair sample: a colourless binder). Its scattering is
    S(λ) = s (λ/550)^−β; given S, K(λ) is solved so the layer reproduces the single exactly. A mixture is one layer
    with K = a K₁ + b K₂, S = a S₁ + b S₂ (a, b: the amount of each paint in it); a superposition is two layers.
    Equal volumes of two paints were mixed (1:1 v/v), so both enter at the same fraction a of their single (one
    free number per mixture). The (s, β) of lead white and five pigments are fitted jointly on their five mixtures
    with lead white; gamboge's on its mixture with carmine. Gamboge + azurite and gamboge + malachite are then
    *predicted* with only a free, and the four superpositions with the two layer amounts free. Baselines: single-constant KM (R∞ of a mixed K/S) and linear mixing
    of reflectance, one free fraction each."""
    try:
        from scipy.optimize import least_squares
    except ImportError:
        print('(scipy missing: no mixture test)')
        return []
    try:
        g = specdata.granada(refs)
    except FileNotFoundError:
        print('(Granada data missing: no mixture test)')
        return []
    wl5 = np.arange(400, 701, 5.0)
    get = lambda name: np.clip(np.interp(wl5, g[name][0], g[name][1]), 0.003, 0.995)
    Rg = get('Egg glair-Paper')
    cmf5 = np.stack([np.interp(wl5, d['wl'], d['cmf'][:, c]) for c in range(3)], 1)
    E5 = np.interp(wl5, d['wl'], d['d65'])
    white5 = (E5[:, None] * cmf5).sum(0)
    lab5 = lambda R: lab(R @ (E5[:, None] * cmf5), white5)
    shape = lambda beta: (wl5 / 550) ** -beta

    def layer_R(K, S, Rsub):
        R1, T1 = km_slab(K, S)
        return over(R1, T1, Rsub)

    def solve_K(Rm, S, Rsub):
        lo, hi = np.full_like(Rm, -12.0), np.full_like(Rm, 6.0)
        for _ in range(48):
            mid = 0.5 * (lo + hi)
            r = layer_R(np.exp(mid), S, Rsub)
            hi = np.where(r < Rm, mid, hi)
            lo = np.where(r < Rm, lo, mid)
        return np.exp(0.5 * (lo + hi))

    singles = {'AZ': 'Azurite (extra fine)-GA-Paper', 'MLC': 'Malachite-GA-Paper', 'CIN': 'Cinnabar-GA-Paper',
               'GB': 'Grape Seed Black-GA-Paper', 'CARM': 'Carmine-GA-Paper', 'LW': 'Lead white-GA-Paper',
               'GMB': 'Gamboge-GA-Paper'}
    meas = {k: get(v) for k, v in singles.items()}
    lw_mix = {'AZ': 'Mixture of azurite and lead white-GA-Paper', 'MLC': 'Mixture of malachite and lead white-GA-Paper',
              'CIN': 'Mixture of cinnabar and lead white-GA-Paper', 'GB': 'Mixture of grape seed black and lead white-GA-Paper',
              'CARM': 'Mixture of carmine and lead white-GA-Paper'}
    sup = {'AZ': 'Superposition of azurite and lead white-GA-Paper', 'MLC': 'Superposition of malachite and lead white-GA-Paper',
           'CIN': 'Superposition of cinnabar and lead white-GA-Paper', 'GB': 'Superposition of grape seed black and lead white-GA-Paper'}

    def ks_of(key, s, beta):
        S = s * shape(beta)
        return solve_K(meas[key], S, Rg), S

    def mix_R(k1, k2, a, b=None):
        # equal volumes of two paints: each at the same fraction of its single (a = b unless both are given)
        b = a if b is None else b
        return layer_R(a * k1[0] + b * k2[0], a * k1[1] + b * k2[1], Rg)

    keys = list(lw_mix)
    # params: LW (log s, β), per pigment (log s, β), per mixture (log a, log b)
    def unpack(x):
        P = {'LW': (np.exp(x[0]), x[1])}
        for i, k in enumerate(keys):
            P[k] = (np.exp(x[2 + 2 * i]), x[3 + 2 * i])
        ab = np.exp(x[2 + 2 * len(keys):])
        return P, np.stack([ab, ab], 1)

    def res(x):
        P, ab = unpack(x)
        lw = ks_of('LW', *P['LW'])
        out = []
        for i, k in enumerate(keys):
            Rm = mix_R(ks_of(k, *P[k]), lw, ab[i, 0])
            out.append((Rm - get(lw_mix[k])) / (get(lw_mix[k]) + 0.05))
        return np.concatenate(out)

    x0 = np.r_[np.log(3.0), 1.0, np.tile([np.log(1.0), 0.5], len(keys)), np.full(len(keys), np.log(0.5))]
    lb = np.r_[-6, -1, np.tile([-8, -1], len(keys)), np.full(len(keys), -8)]
    ub = np.r_[5, 4, np.tile([5, 4], len(keys)), np.full(len(keys), 4)]
    fit = least_squares(res, x0, bounds=(lb, ub))
    P, ab = unpack(fit.x)
    lw = ks_of('LW', *P['LW'])
    KS = {k: ks_of(k, *P[k]) for k in keys}

    def fit_free(fn, n=2):
        best = None
        for start in (-1.5, 0.0):
            r = least_squares(lambda x: fn(np.exp(x)), np.full(n, start), bounds=(-10, 4))
            best = r if best is None or r.cost < best.cost else best
        return np.exp(best.x)

    # gamboge is a dye (a gum-resin emulsion): S assumed small and flat-ish, not fitted (its only mixture partner
    # here is another dye, which cannot separate K from S)
    GMB_S = (0.05, 1.0)
    KS['GMB'] = ks_of('GMB', *GMB_S)

    cases = [(f'{k} + LW 混合(拟合)', lw_mix[k], KS[k], lw, 'mix', ab[i]) for i, k in enumerate(keys)]
    cases += [('CARM + GMB 混合(预测)', 'Mixture of carmine and gamboge-GA-Paper', KS['CARM'], KS['GMB'], 'mix2', None),
              ('GMB + AZ 混合(预测)', 'Mixture of gamboge and azurite-GA-Paper', KS['GMB'], KS['AZ'], 'mix2', None),
              ('GMB + MLC 混合(预测)', 'Mixture of gamboge and malachite-GA-Paper', KS['GMB'], KS['MLC'], 'mix2', None)]
    cases += [(f'{k} / LW 叠层(预测)', sup[k], KS[k], lw, 'sup', None) for k in sup]
    singles_R = {k: meas[k] for k in meas}
    names_of = {id(v): k for k, v in KS.items()}
    rows = []
    print('\n### 4. 双常数 KM 对实测混合与叠层(Reichert et al. 2025,阿拉伯胶,纸上)\n')
    print(f"铅白 s = {P['LW'][0]:.2f}, β = {P['LW'][1]:.2f}; " + ', '.join(f"{k} s = {P[k][0]:.2f}, β = {P[k][1]:.2f}" for k in keys)
          + f"; GMB s = {GMB_S[0]} (假设), β = {GMB_S[1]}\n")
    print('| 样本 | 双常数 KM ΔE00 | 单常数 KM ΔE00 | 反射率线性混合 ΔE00 | a, b |')
    print('|---|---|---|---|---|')
    for name, key, k1, k2, kind, fixed in cases:
        t = get(key)
        if kind == 'mix2':  # a dye's 'amount' is a concentration, not a volume: both amounts free
            fixed = fit_free(lambda v: (mix_R(k1, k2, v[0], v[1]) - t) / (t + 0.05))
            R2 = mix_R(k1, k2, *fixed)
        elif kind == 'mix':
            if fixed is None:
                fixed = fit_free(lambda v: (mix_R(k1, k2, v[0]) - t) / (t + 0.05), 1)[[0, 0]]
            R2 = mix_R(k1, k2, *fixed)
        else:
            best = None
            for order in (0, 1):
                def f(v, order=order):
                    up, lo_ = (k1, k2) if order == 0 else (k2, k1)
                    Rl = layer_R(v[1] * lo_[0], v[1] * lo_[1], Rg)
                    return (layer_R(v[0] * up[0], v[0] * up[1], Rl) - t) / (t + 0.05)
                v = fit_free(f)
                c = np.sum(f(v) ** 2)
                if best is None or c < best[0]:
                    best = (c, v, f, order)
            _, fixed, f, order = best
            R2 = f(fixed) * (t + 0.05) + t
            name = name + ('' if order == 0 else '(铅白在上)')
        # baselines: one free fraction
        r1 = singles_R[names_of[id(k1)]] if id(k1) in names_of else singles_R['LW']
        r2 = singles_R['LW'] if k2 is lw else singles_R[names_of[id(k2)]]
        ks1, ks2 = (1 - r1) ** 2 / (2 * r1), (1 - r2) ** 2 / (2 * r2)
        def one(fn):
            best = None
            for f0 in np.linspace(0.02, 0.98, 25):
                rr = fn(f0)
                e = float(np.mean(de2000(lab5(rr), lab5(t))))
                best = (e, rr) if best is None or e < best[0] else best
            return best[1]
        R1 = one(lambda f0: (lambda q: 1 + q - np.sqrt(q * q + 2 * q))(f0 * ks1 + (1 - f0) * ks2))
        Rl = one(lambda f0: f0 * r1 + (1 - f0) * r2)
        e2, e1, el = (float(de2000(lab5(R), lab5(t))) for R in (R2, R1, Rl))
        rows.append(dict(name=name, wl=wl5, meas=t, km2=R2, km1=R1, lin=Rl, e2=e2, e1=e1, el=el))
        print(f"| {name} | {e2:.2f} | {e1:.2f} | {el:.2f} | {fixed[0]:.2f}, {fixed[1]:.2f} |")
    pred = [r for r in rows if '预测' in r['name']]
    print(f"\n预测的 {len(pred)} 个样本:双常数 ΔE00 均 {np.mean([r['e2'] for r in pred]):.2f},"
          f"单常数 {np.mean([r['e1'] for r in pred]):.2f},线性 {np.mean([r['el'] for r in pred]):.2f}")
    return rows


def ts_array(a, digits=6):
    return '[' + ', '.join(f'{v:.{digits}g}' for v in a) + ']'


def main():
    refs = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'yongmei', 'refs')
    d = specdata.load(refs)
    d['granada'] = specdata.granada(refs)
    wl, cmf, vp = d['wl'], d['cmf'], d['vprime']
    ills = {'D65': d['d65'], 'moon': moon_v1(d)}
    centers = 0.5 * (EDGES[1:] + EDGES[:-1])

    pigs = {p['id']: pigment_ks(d, p) for p in PALETTE + ALTS}
    for p in pigs.values():
        p['Kb'], p['Sb'] = band_mean(p['K'], wl), band_mean(p['S'], wl)
    kp1, kpb = paper_ks(wl), band_mean(paper_ks(wl), wl)

    # sensor × illuminant weights (1 nm sums per band)
    W = {name: np.stack([band_sum(E * cmf[:, c], wl) for c in range(3)] + [band_sum(E * vp, wl)]) for name, E in ills.items()}
    whites = {name: (E[:, None] * cmf).sum(0) for name, E in ills.items()}

    def lab1(R, ill):  # 1 nm truth
        return lab(R @ (ills[ill][:, None] * cmf), whites[ill])

    def labb(Rb, ill):  # 16 bands
        return lab(Rb @ W[ill][:3].T, whites[ill])

    # ---------------------------------------------------------------- 1. masstones: the fit vs measured
    # R∞ of the band K/S (16 bands) against the measured 1 nm masstone: this is the whole representation error of
    # the single-constant data (the S assumption only splits K/S; for 墨 the S × 0.1 is undone here)
    print('\n### 1. 本色(masstone):16 波段 K/S 的 R∞ vs 实测(CHSOS,1 nm)\n')
    print('| 颜料 | 实测 L* a* b* (D65) | 拟合 L* a* b* (D65) | ΔE00 D65 | ΔE00 月光 |')
    print('|---|---|---|---|---|')
    mass_rows = []
    for pid, p in pigs.items():
        if p['col'] is None:
            continue
        ksb = p['Kb'] / (p['Sb'] / p['s_after'])
        Rfit = 1 + ksb - np.sqrt(ksb * ksb + 2 * ksb)
        p['Rfit'] = Rfit
        e = [float(de2000(lab1(p['Rinf'], i), labb(Rfit, i))) for i in ('D65', 'moon')]
        L0, L1 = lab1(p['Rinf'], 'D65'), labb(Rfit, 'D65')
        mass_rows.append((pid, e))
        print(f"| {p['zh']} `{pid}` | {L0[0]:.1f} {L0[1]:.1f} {L0[2]:.1f} | {L1[0]:.1f} {L1[1]:.1f} {L1[2]:.1f} | {e[0]:.2f} | {e[1]:.2f} |")
    pal_e = np.array([e for pid, e in mass_rows if not pid.endswith(('_lac', '_vine'))])
    print(f"\n调色盘 8 种(蛤粉无实测):ΔE00 D65 均 {pal_e[:, 0].mean():.2f} / 最大 {pal_e[:, 0].max():.2f};"
          f"月光 均 {pal_e[:, 1].mean():.2f} / 最大 {pal_e[:, 1].max():.2f}")

    # ---------------------------------------------------------------- 2. band reduction on recipes
    rng = np.random.default_rng(7)
    ids = [p['id'] for p in PALETTE]
    errs = {'D65': [], 'moon': []}
    worst = (0, None)
    for t in range(2000):
        k = rng.integers(1, 4)
        sel = rng.choice(ids, k, replace=False)
        rec = {s: float(rng.uniform(0.02, 2.5)) for s in sel}
        R1 = stack_R(pigs, rec, kp1)
        Rb = stack_R(pigs, rec, kpb, key=lambda q, kk: q[kk + 'b'])
        for i in ('D65', 'moon'):
            e = float(de2000(lab1(R1, i), labb(Rb, i)))
            errs[i].append(e)
            if e > worst[0]:
                worst = (e, rec, i)
    print('\n### 2. 16 波段 vs 1 nm(2000 个随机配方,1–3 种颜料,0.02–2.5 遍)\n')
    for i in ('D65', 'moon'):
        a = np.array(errs[i])
        print(f"- {i}: ΔE00 均 {a.mean():.3f},95% {np.percentile(a, 95):.3f},最大 {a.max():.3f}")
    print(f"- 最差:{worst[2]} {worst[0]:.2f},配方 {worst[1]}")

    # ---------------------------------------------------------------- 3. glazes on paper
    print('\n### 3. 纸上的浓淡(CIELAB,D65;0 遍 = 生宣)\n')
    print('| 颜料 | 0.1 遍 | 0.3 遍 | 1 遍 | 3 遍 |')
    print('|---|---|---|---|---|')
    paperR = stack_R(pigs, {}, kpb, key=lambda q, k: q[k + 'b'])
    Lp = labb(paperR, 'D65')
    print(f"生宣: L* {Lp[0]:.1f} a* {Lp[1]:.1f} b* {Lp[2]:.1f}(R(450) {paperR[2]:.3f},R(650) {paperR[13]:.3f})\n")
    swatch = []
    for pid in ids + ['yanzhi_lac', 'huaqing_chsos']:
        row = []
        cells = []
        for c in (0.1, 0.3, 1.0, 3.0):
            Rb = stack_R(pigs, {pid: c}, kpb, key=lambda q, k: q[k + 'b'])
            L = labb(Rb, 'D65')
            row.append(f"{L[0]:.0f} {L[1]:+.0f} {L[2]:+.0f}")
            cells.append(Rb)
        swatch.append((pigs[pid]['zh'], cells))
        print(f"| {pigs[pid]['zh']} | " + ' | '.join(row) + ' |')
    # 蛤粉 over 墨 / 胭脂 over 蛤粉 checks
    for name, rec in (('蛤粉 1 遍 盖 浓墨 1 遍', {'gefen': 1, 'mo': 1}), ('胭脂 1 遍 + 蛤粉 1 遍(撞粉)', {'yanzhi': 1, 'gefen': 1}),
                      ('花青 0.15 遍(淡)', {'huaqing': 0.15}), ('墨 0.05 遍(淡墨)', {'mo': 0.05})):
        L = labb(stack_R(pigs, rec, kpb, key=lambda q, k: q[k + 'b']), 'D65')
        print(f"- {name}: L* {L[0]:.1f} a* {L[1]:.1f} b* {L[2]:.1f}")

    # ---------------------------------------------------------------- 4. two-constant KM against measured mixtures
    granada_rows = granada_test(refs, d, labb_fn=None)

    # ---------------------------------------------------------------- plots
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        plt.rcParams['font.family'] = ['Songti SC', 'Arial Unicode MS', 'sans-serif']
        img = os.path.join(ROOT, 'yongmei', 'vision', 'img')
        os.makedirs(img, exist_ok=True)
        fig, axs = plt.subplots(3, 3, figsize=(10, 8), sharex=True)
        for ax, pid in zip(axs.flat, ids):
            q = pigs[pid]
            ax.plot(wl, q['Rinf'], color='0.6', lw=2.5, label='实测 R∞(CHSOS)' if q['col'] else '假设 R∞')
            if 'Rfit' in q:
                ax.step(EDGES, np.r_[q['Rfit'], q['Rfit'][-1]], where='post', color='k', lw=1, label='拟合 16 波段')
            for c, al in ((0.1, 0.35), (0.3, 0.6), (1.0, 0.9)):
                gb = stack_R(pigs, {pid: c}, kpb, key=lambda r, k: r[k + 'b'])
                ax.step(EDGES, np.r_[gb, gb[-1]], where='post', color='C3', alpha=al, lw=1, label=f'生宣上 {c} 遍')
            ax.step(EDGES, np.r_[paperR, paperR[-1]], where='post', color='C0', lw=0.8, ls=':', label='生宣')
            ax.set_title(f"{q['zh']} {pid}", fontsize=10)
            ax.set_xlim(400, 700); ax.set_ylim(0, 1)
            ax.grid(alpha=0.3)
        axs[0, 0].legend(fontsize=7)
        for ax in axs[-1]:
            ax.set_xlabel('nm')
        fig.tight_layout()
        fig.savefig(os.path.join(img, 'v1_masstones.png'), dpi=90)
        # swatch chart (sRGB, D65): rows pigments, columns coats
        Mxyz = W['D65'][:3].T
        fig, ax = plt.subplots(figsize=(6, 4.6))
        for r, (zh, cells) in enumerate(swatch):
            for c, Rb in enumerate([paperR] + cells):
                rgb = srgb((Rb @ Mxyz) / whites['D65'][1])
                ax.add_patch(plt.Rectangle((c, -r), 0.95, 0.9, color=rgb))
            ax.text(-0.1, -r + 0.45, zh, ha='right', va='center', fontsize=10)
        for c, t in enumerate(['生宣', '0.1', '0.3', '1', '3 遍']):
            ax.text(c + 0.47, 1.05, t, ha='center', fontsize=9)
        ax.set_xlim(-1.2, 5); ax.set_ylim(-len(swatch) + 0.8, 1.4); ax.axis('off')
        fig.savefig(os.path.join(img, 'v1_swatches.png'), dpi=110, bbox_inches='tight')
        if granada_rows:
            n = len(granada_rows)
            fig, axs = plt.subplots((n + 3) // 4, 4, figsize=(12, 2.6 * ((n + 3) // 4)), sharex=True)
            for ax, r in zip(axs.flat, granada_rows):
                ax.plot(r['wl'], r['meas'], color='0.6', lw=2.5, label='实测')
                ax.plot(r['wl'], r['km2'], color='k', lw=1, label='双常数 KM')
                ax.plot(r['wl'], r['km1'], color='C1', lw=1, ls='--', label='单常数 KM')
                ax.plot(r['wl'], r['lin'], color='C0', lw=1, ls=':', label='反射率线性混合')
                ax.set_title(f"{r['name']}  ΔE {r['e2']:.1f} / {r['e1']:.1f} / {r['el']:.1f}", fontsize=8)
                ax.set_ylim(0, 1); ax.grid(alpha=0.3)
            for ax in list(axs.flat)[n:]:
                ax.axis('off')
            axs.flat[0].legend(fontsize=7)
            fig.tight_layout()
            fig.savefig(os.path.join(img, 'v1_mixtures.png'), dpi=85)
    except ImportError:
        print('(matplotlib missing: no plots)')

    # ---------------------------------------------------------------- data.ts
    out = []
    w = out.append
    w('// Generated by tools/vision/fit_pigments.py from the CHSOS 2014 FORS spectra, Reichert et al. 2025 and CIE tables — do not edit.')
    w('// Sources, licences and every assumption: yongmei/vision/DESIGN.md §2.')
    w('')
    w(f'/** spectral bands: {N} boxes over 400–700 nm (the 380–400 and 700–780 nm tails fold into the end bands) */')
    w(f'export const N_BANDS = {N};')
    w(f'export const BAND_EDGES = {ts_array(EDGES)};')
    w(f'export const BAND_CENTERS = {ts_array(centers)};')
    w('')
    w('/** ∑ s(λ) Δλ over each band (1 nm sums) for x̄, ȳ, z̄ (CIE 1931 2°) and V′ (CIE 1951): an equal-energy light */')
    eeW = np.stack([band_sum(cmf[:, c], wl) for c in range(3)] + [band_sum(vp, wl)])
    w('export const SENSOR_EE = {')
    for k, row in zip('XYZV', eeW):
        w(f'  {k}: {ts_array(row)},')
    w('};')
    w('')
    w('/** D65 (relative, 100 at 560 nm): band means and the sensor weights ∑ E s Δλ (exact within each band) */')
    w('export const D65 = {')
    w(f"  E: {ts_array(band_mean(d['d65'], wl))},")
    for k, row in zip('XYZV', W['D65']):
        w(f'  {k}: {ts_array(row)},')
    w('};')
    w('')
    w('/** xuan paper (生宣): K/S per band and S per fibre layer (paper_lab: 0.012 / 0.018 / 0.034 RGB, S 0.23) */')
    w(f'export const PAPER_KS = {ts_array(kpb)};')
    w(f'export const PAPER_S = {PAPER_S};')
    w(f'export const PAPER_MASS = {PAPER_MASS};')
    w(f'export const BACKING = {BACKING};')
    w('')
    w('/** per pigment: K and S per coat (optical thickness) in each band; the measured R∞ band means (null: assumed) */')
    w('export const PIGMENT_BANDS: Record<string, { K: number[]; S: number[]; Rinf: number[] | null; S0: number; beta: number; sAfter: number }> = {')
    for pid, p in pigs.items():
        rinf = ts_array(band_mean(p['Rinf'], wl)) if p['col'] else 'null'
        w(f"  {pid}: {{ K: {ts_array(p['Kb'])}, S: {ts_array(p['Sb'])}, Rinf: {rinf}, S0: {p['S0']:.6g}, beta: {p['beta']}, sAfter: {p['s_after']} }},")
    w('};')
    w('')
    w('/** CIELAB (D65) of the measured masstones at 1 nm — the reference the band model is checked against */')
    w('export const MASSTONE_LAB_D65: Record<string, [number, number, number]> = {')
    for pid, p in pigs.items():
        if p['col']:
            L = lab1(p['Rinf'], 'D65')
            w(f'  {pid}: [{L[0]:.3f}, {L[1]:.3f}, {L[2]:.3f}],')
    w('};')
    path = os.path.join(ROOT, 'src', 'pigments', 'data.ts')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w').write('\n'.join(out) + '\n')
    print(f'\nwrote {os.path.relpath(path, ROOT)}')
    print('\n### 假设\n' + ASSUME)


if __name__ == '__main__':
    main()
