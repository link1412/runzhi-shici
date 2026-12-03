"""Raw spectral data for the colour pipeline (yongmei/vision), resampled to a 1 nm grid, 380–780 nm.

Everything is read from films/busuanzi-yongmei/assets/refs/ (gitignored; see films/busuanzi-yongmei/docs/vision/DESIGN.md §数据 for sources and
licences). Run scripts with `python3 -I`, passing the refs directory; nothing here executes downloaded code.

  cmf      CIE 1931 2° x̄ ȳ z̄                     CVRL ciexyz31_1.csv
  vprime   CIE 1951 scotopic V′(λ)                 CVRL scvle_1.csv
  d65      CIE D65 relative SPD (5 nm, linearly interpolated)   colour-science dataset (CIE 15 table)
  etr      extraterrestrial solar irradiance, W m⁻² nm⁻¹        ASTM G173-03 (SMARTS 2.9.2), via pvlib
  direct   direct normal irradiance at air mass 1.5 (same file)
  chsos    CHSOS / Cosentino 2014 FORS, gum arabic, reflection probe, reflectance (fraction)
  chsos_powder, chsos_sphere   the same pigments as dry powder / in gum (sphere), shape only

spitschan(refs) reads the Spitschan et al. 2016 (CC BY 4.0) rural downwelling irradiance spectra separately.
"""
import csv
import os
import numpy as np

WL = np.arange(380, 781, 1.0)


def _bin_mean(x, y, grid):
    """mean of samples y(x) within ±0.5 nm of each grid wavelength (falls back to interpolation)"""
    idx = np.searchsorted(x, grid - 0.5)
    idx2 = np.searchsorted(x, grid + 0.5)
    out = np.empty(len(grid))
    for i, (a, b) in enumerate(zip(idx, idx2)):
        out[i] = np.nanmean(y[a:b]) if b > a else np.interp(grid[i], x, y)
    return out


def _csv_cols(path):
    rows = list(csv.reader(open(path, encoding='utf-8', errors='replace')))
    hdr = [h.strip() for h in rows[0]]
    data = []
    for r in rows[1:]:
        try:
            data.append([float(v) if v.strip() else np.nan for v in r])
        except ValueError:
            continue
    return hdr, np.array(data)


def load(refs):
    d = {'wl': WL}
    c = np.loadtxt(os.path.join(refs, 'cie', 'ciexyz31_1.csv'), delimiter=',')
    d['cmf'] = np.stack([np.interp(WL, c[:, 0], c[:, k], left=0, right=0) for k in (1, 2, 3)], 1)
    v = np.loadtxt(os.path.join(refs, 'cie', 'scvle_1.csv'), delimiter=',')
    d['vprime'] = np.interp(WL, v[:, 0], v[:, 1], left=0, right=0)
    # D65 from the CIE 15 table as stored in colour-science's dataset module (parsed as text)
    txt = open(os.path.join(refs, 'colour_sci', 'illuminants_sds.py.txt')).read()
    blk = txt[txt.index('"D65": {'):]
    blk = blk[:blk.index('}')]
    pairs = [l.strip().rstrip(',').split(':') for l in blk.splitlines()[1:] if ':' in l]
    dw = np.array([[float(a), float(b)] for a, b in pairs])
    d['d65'] = np.interp(WL, dw[:, 0], dw[:, 1])
    g = np.loadtxt(os.path.join(refs, 'solar', 'ASTMG173.csv'), delimiter=',', skiprows=2)
    d['etr'] = _bin_mean(g[:, 0], g[:, 1], WL)
    d['direct15'] = _bin_mean(g[:, 0], g[:, 3], WL)
    for key, fn in (('chsos', 'chsos_fors_gumarabic_probe.csv'), ('chsos_powder', 'chsos_fors_powder.csv'),
                    ('chsos_sphere', 'chsos_fors_gumarabic_sphere.csv')):
        hdr, a = _csv_cols(os.path.join(refs, 'spectra', fn))
        x = a[:, 0]
        o = np.argsort(x)
        d[key] = {h: _bin_mean(x[o], a[o, j], WL) / 100.0 for j, h in enumerate(hdr) if j > 0 and h}
    return d


def granada(refs, substrate='Paper'):
    """Reichert et al. 2025 (CC BY 4.0) VNIR mock-ups on paper (or parchment): {name: (wl[121], mean R, std R)}.
    Each ROI is 20 × 20 px of a BIL float32 cube, 400–1000 nm at 5 nm; halogen at 45°, specular avoided."""
    base = os.path.join(refs, 'granada2025', 'SUPPLEMENTARY INFORMATION', 'HSI_Cubes', 'bil')
    out = {}
    for fn in sorted(os.listdir(base)):
        if not fn.endswith('.bil') or '-HSI_VNIR-' not in fn or not fn[:-4].endswith(substrate):
            continue
        hdr = open(os.path.join(base, fn + '.hdr')).read()
        get = lambda k: int(hdr.split(k + ' = ')[1].split('\n')[0])
        lines, samples, bands = get('lines'), get('samples'), get('bands')
        wl = np.array([float(v) for v in hdr.split('wavelength = {')[1].split('}')[0].split(',')])
        cube = np.fromfile(os.path.join(base, fn), dtype='<f4').reshape(lines, bands, samples)
        px = cube.transpose(0, 2, 1).reshape(-1, bands)
        name = fn.split('-HSI_VNIR-')[1][:-4]
        out[name] = (wl, px.mean(0), px.std(0))
    return out


def spitschan(refs):
    """Spitschan, Aguirre, Brainard & Sweeney 2016, Sci. Rep. 6:26756 (CC BY 4.0), Supplementary Tables S1–S2:
    downwelling spectral irradiance (W m⁻² nm⁻¹, cosine-weighted, horizontal) at Cherry Springs State Park, PA
    (rural dark-sky site, 710 m), June–July 2014, one spectrum a minute. Returns the 1 nm grid 380–780 and
    {E[n, 401], sun[n], moon[n], frac[n], stamp[n]} (solar / lunar elevation in degrees as published)."""
    base = os.path.join(refs, 'spitschan2016')
    wl = np.loadtxt(os.path.join(base, 'srep26756-s1.csv'))
    rows = list(csv.reader(open(os.path.join(base, 'srep26756-s2.csv'))))
    n = len(rows[1])
    stamp = rows[0][:n]
    num = lambda r: np.array([float(v) if v not in ('', 'NaN') else np.nan for v in r[:n]])
    meta = np.stack([num(r) for r in rows[1:5]])
    data = np.stack([num(r) for r in rows[5:5 + len(wl)]])
    j = (wl >= 380) & (wl <= 780)
    E = np.stack([np.interp(WL, wl[j], data[j, k]) for k in range(n)])
    return {'E': E, 'sun': meta[1], 'moon': meta[2], 'frac': meta[3], 'stamp': np.array(stamp)}
