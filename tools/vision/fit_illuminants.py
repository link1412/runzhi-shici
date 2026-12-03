"""V2 — the light of the night for 卜算子·咏梅 (films/busuanzi-yongmei/docs/vision/DESIGN.md §3.1).

Builds the illuminants from real spectra and writes their band weights:

  packages/engine/src/vision/light-data.ts           generated tables (do not edit)
  films/busuanzi-yongmei/docs/vision/img/v2_light.png    validation plot
  stdout                             tables for DESIGN.md

  python3 -I tools/vision/fit_illuminants.py films/busuanzi-yongmei/assets/refs

Lights (all horizontal irradiance in W m⁻² nm⁻¹ unless said otherwise):
- twilight / dawn sky: Spitschan et al. 2016 rural spectra, median per 1° of solar elevation from −18° to +12°.
  The published dawn and dusk sequences disagree by a constant elevation shift (dusk reads brighter, dawn darker
  at the same computed elevation: 1.6 log units at −6°). One shift ±δ (fitted, δ ≈ 1.7°, i.e. a ~10 min clock
  offset) makes them agree to 0.1 log over −11…+2°; it is applied before binning. The result matches the classic
  tables (Brown 1952 / USNO: ~3 lx at −6°, ~0.008 lx at −12°, ~700 lx at 0°) within a factor 1.7.
- night sky without the moon: the same data, sun < −18°, moon below the horizon (airglow + starlight).
- moon: ETR (ASTM G173) × lunar albedo ∝ λ^1.1 (Moon B−V 0.92 vs Sun 0.65 → Δ(B−V) 0.27 between 440 and 550 nm),
  scaled to Krisciunas & Schaefer 1991's illuminance at the top of the atmosphere for phase angle α, then the
  atmosphere: the direct beam by Beer–Lambert with τ(λ) = −ln(direct/ETR)/1.5 from G173 (its AM1.5 rural
  atmosphere) and Kasten–Young air mass, plus a diffuse sky (half the Rayleigh-scattered and 3/4 of the
  aerosol-scattered beam). Checked against the measured full moon of 12 Jul 2014 in the same data set.
- sun beam: ETR through the same G173 atmosphere, normal incidence, the disk cut by the horizon after refraction.
  The measured global above the horizon is well below a clear sky's (hazy, partly cloudy July evenings), so it is
  taken as the sky light and the clear beam is added to it (the film's dawn is clear).
- D65: CIE, scaled to 10 000 lx.

Weights per band: 683 ∑ E x̄ Δλ, 683 ∑ E ȳ Δλ, 683 ∑ E z̄ Δλ and 1700 ∑ E V′ Δλ (1 nm sums inside each band), so
that the XYZ of a reflectance R is in lux-equivalent units and luminance = R-weighted sum / π (cd m⁻²).
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import specdata  # noqa: E402
from fit_pigments import N, EDGES, band_sum, band_mean, ts_array  # noqa: E402

KM, KS = 683.0, 1700.0
ELEV = np.arange(-18, 13, 1)          # table of solar elevations (degrees)
MOON_ALT = np.array([5, 10, 15, 20, 30, 45, 60, 80, 90])
MOON_P = 1.1                          # lunar albedo ∝ λ^p
MOON_PHASE = 5.0                      # phase angle α (degrees) of the film's full moon (assumed; 1961-12-22)


def kasten_young(h):
    """relative optical air mass at apparent elevation h (degrees), Kasten & Young 1989"""
    h = np.maximum(h, 0.0)
    return 1.0 / (np.sin(np.radians(h)) + 0.50572 * (h + 6.07995) ** -1.6364)


def rayleigh_tau(wl):
    um = wl / 1000
    return 0.008569 * um ** -4 * (1 + 0.0113 * um ** -2 + 0.00013 * um ** -4)


def refraction(h):
    """Bennett 1982: apparent minus true elevation (degrees)"""
    return 1 / 60 / np.tan(np.radians(h + 7.31 / (h + 4.4)))


def ks_moon_lux(alpha):
    """Krisciunas & Schaefer 1991 eqs. 8–9: lunar illuminance outside the atmosphere (lux), phase angle α°"""
    m = -12.73 + 0.026 * abs(alpha) + 4e-9 * alpha ** 4
    return 10 ** (-0.4 * (m + 16.57)) * 10.764  # foot-candles → lux


def main():
    refs = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'yongmei', 'refs')
    d = specdata.load(refs)
    wl, cmf, vp = d['wl'], d['cmf'], d['vprime']
    lux = lambda E: KM * (E @ cmf[:, 1])
    slux = lambda E: KS * (E @ vp)
    weights = lambda E: np.stack([KM * band_sum(E * cmf[:, c], wl) for c in range(3)] + [KS * band_sum(E * vp, wl)])
    xy = lambda E: (E @ cmf)[:2] / (E @ cmf).sum()

    # ---------------------------------------------------------------- atmosphere (G173 AM1.5)
    etr = d['etr']
    tau = -np.log(np.maximum(d['direct15'], 1e-9) / etr) / 1.5
    tau_r = rayleigh_tau(wl)
    tau_a = np.maximum(tau - tau_r, 0)  # aerosol + ozone + gases (all lumped as extinction)

    def transmit(src, h, haze=1.0):
        """beam (normal) and diffuse horizontal for a source of TOA irradiance src at apparent elevation h°;
        haze scales the non-Rayleigh extinction of the G173 atmosphere"""
        m = kasten_young(h)
        ta = tau_a * haze
        beam = src * np.exp(-m * (tau_r + ta))
        sh = np.sin(np.radians(max(h, 0.0)))
        dif = src * sh * np.exp(-m * ta) * 0.5 * (1 - np.exp(-m * tau_r)) \
            + src * sh * np.exp(-m * tau_r) * 0.75 * 0.9 * (1 - np.exp(-m * ta))
        return beam, dif

    # ---------------------------------------------------------------- Spitschan rural
    sp = specdata.spitschan(refs)
    E, sun, moon, frac, stamp = sp['E'], sp['sun'], sp['moon'], sp['frac'], sp['stamp']
    L = np.array([lux(e) for e in E])
    hours = np.array([int(s.split(' ')[1][:2]) for s in stamp])
    morning = hours < 12
    moonless = (moon < -2) | (frac < 0.3)
    ok = L > 0

    grid = np.arange(-11, 2.01, 0.5)

    def curve(m, e):
        return np.array([np.median(np.log10(L[m & (np.abs(e - g) < 0.5)])) if np.any(m & (np.abs(e - g) < 0.5))
                         else np.nan for g in grid])

    best = (np.inf, 0)
    for dl in np.arange(-3, 3.001, 0.05):
        a = curve(moonless & ok & morning, sun - dl)
        p = curve(moonless & ok & ~morning, sun + dl)
        err = np.sqrt(np.nanmean((a - p) ** 2))
        if err < best[0]:
            best = (err, dl)
    a0 = curve(moonless & ok & morning, sun)
    p0 = curve(moonless & ok & ~morning, sun)
    delta = best[1]
    ec = np.where(morning, sun - delta, sun + delta)  # corrected elevation
    print(f'## dawn/dusk alignment\n\nshift δ = {delta:.2f}°: rms log10 lux difference {np.sqrt(np.nanmean((a0 - p0) ** 2)):.2f} → {best[0]:.2f} over −11…+2°\n')

    # the moonless night sky
    night = (sun < -18) & (moon < -5) & ok
    night_E = np.median(E[night], axis=0)
    print(f'night sky (sun < −18°, moon down): n = {night.sum()}, {lux(night_E):.2g} lx, scotopic {slux(night_E):.2g} lx\n')

    # twilight / dawn table
    sky = []
    print('| sun ° | n | lux | scot. lux | S/P | x | y |\n|---|---|---|---|---|---|---|')
    for e in ELEV:
        m = ok & (np.abs(ec - e) < 0.5) & (moonless | (e >= 0))
        if m.sum() < 3:
            m = ok & (np.abs(ec - e) < 1.0) & (moonless | (e >= 0))
        shape = np.median(E[m] / L[m, None], axis=0)
        Ee = shape * np.median(L[m])
        Ee = np.maximum(Ee, 0)
        sky.append(Ee)
        c = xy(Ee)
        print(f'| {e} | {m.sum()} | {lux(Ee):.3g} | {slux(Ee):.3g} | {slux(Ee) / lux(Ee):.2f} | {c[0]:.3f} | {c[1]:.3f} |')
    sky = np.array(sky)

    # The measured global above the horizon is far below a clear sky's (July haze and cloud: 0.4–0.6 × the G173
    # beam·sin h + diffuse at 3…12°), so it is mostly sky light. We take it as the diffuse sky and add a clear-air
    # sun beam (G173), the disk cut by the horizon after refraction: the film's dawn is clear.
    beams = []
    print('\n| sun ° | beam lux (normal) | measured global lux | clear model global lux | beam x | beam y |\n|---|---|---|---|---|---|')
    for e, G in zip(ELEV, sky):
        ha = e + refraction(e)
        vis = np.clip((ha + 0.267) / 0.533, 0, 1)  # fraction of the disk above the horizon (semi-diameter 0.267°)
        b, dif = transmit(etr, max(ha, 0.0))
        b = b * vis
        beams.append(b)
        if e >= -1:
            c = xy(b) if lux(b) > 0 else (np.nan, np.nan)
            clear = lux(b) * np.sin(np.radians(max(ha, 0.0))) + lux(dif)
            print(f'| {e} | {lux(b):.4g} | {lux(G):.4g} | {clear:.4g} | {c[0]:.3f} | {c[1]:.3f} |')
    beams = np.array(beams)
    skies = sky

    # ---------------------------------------------------------------- moon
    toa_shape = etr * (wl / 550) ** MOON_P
    toa_shape = toa_shape / lux(toa_shape)

    def moon_light(alt, alpha=MOON_PHASE):
        src = toa_shape * ks_moon_lux(alpha)
        ha = alt + refraction(alt)
        b, dif = transmit(src, ha)
        return b, dif, b * np.sin(np.radians(ha)) + dif

    # check against the measured full moon (12 Jul 2014, 0.99 illuminated; full at 11:25 UT, measured ~1 day
    # later → α ≈ 13°), minus the moonless night
    fm = (sun < -18) & (moon > 15) & (frac > 0.9) & ok
    meas = np.median(E[fm] - night_E[None, :], axis=0)
    alt_m = np.median(moon[fm])
    mod = moon_light(alt_m, 13.0)[2]
    print(f'\n## moon check\n\nmeasured full moon: n = {fm.sum()}, altitude {alt_m:.1f}°, {lux(meas):.3g} lx (model at α = 13°: {lux(mod):.3g} lx)')
    mb, modb = band_mean(meas, wl), band_mean(mod, wl)
    r = (mb / mb[7]) / (modb / modb[7])
    print('measured/model shape per band (normalised at 540 nm):', ' '.join(f'{v:.2f}' for v in r))
    print(f'xy measured {xy(meas)[0]:.4f} {xy(meas)[1]:.4f}  model {xy(mod)[0]:.4f} {xy(mod)[1]:.4f}; '
          f'S/P measured {slux(meas) / lux(meas):.2f} model {slux(mod) / lux(mod):.2f}')
    moon_rows = []
    print('\n| moon alt ° | global lux | beam lux (normal) | diffuse lux | S/P | x | y |\n|---|---|---|---|---|---|---|')
    for alt in MOON_ALT:
        b, dif, g = moon_light(alt)
        moon_rows.append((b, dif))
        c = xy(g)
        print(f'| {alt} | {lux(g):.3g} | {lux(b):.3g} | {lux(dif):.3g} | {slux(g) / lux(g):.2f} | {c[0]:.4f} | {c[1]:.4f} |')
    print(f'\nKS91 top of atmosphere, α = {MOON_PHASE}°: {ks_moon_lux(MOON_PHASE):.3f} lx')

    d65 = d['d65'] / lux(d['d65']) * 1e4

    # ---------------------------------------------------------------- plot
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    plt.rcParams['font.family'] = ['Songti SC', 'sans-serif']
    fig, ax = plt.subplots(1, 3, figsize=(16, 4.8))
    for e0, cl in ((-14, '#223'), (-10, '#335'), (-6, '#55a'), (-3, '#a6a'), (0, '#d84'), (6, '#da4'), (12, '#888')):
        i = list(ELEV).index(e0)
        ax[0].plot(wl, sky[i] / lux(sky[i]) * 1e6, color=cl, label=f'太阳 {e0}°')
    ax[0].plot(wl, night_E / lux(night_E) * 1e6, 'k:', label='无月夜空')
    g80 = moon_light(80)[2]
    ax[0].plot(wl, g80 / lux(g80) * 1e6, color='#c90', ls='--', label='满月 80°')
    ax[0].plot(wl, d65 / 1e4 * 1e6, color='#999', ls='-.', label='D65')
    ax[0].set(xlim=(380, 780), ylim=(0, 45), xlabel='波长 nm', ylabel='每千勒克斯的光谱辐照度 (mW m⁻² nm⁻¹ / klx)',
              title='光谱形状（按照度归一）')
    ax[0].legend(fontsize=8)
    for i, (m, nm, cl) in enumerate(((moonless & ok & morning, '黎明（原始）', '#9ad'), (moonless & ok & ~morning, '黄昏（原始）', '#da9'))):
        ax[1].plot(sun[m], L[m], '.', ms=1.5, color=cl, label=nm)
    ax[1].plot(ELEV, [lux(s) for s in sky], 'k-', lw=2, label=f'校正 ±{delta:.1f}° 后中值')
    ref = {-18: 6.4e-4, -12: 8.0e-3, -6: 3.4, 0: 7.3e2}
    ax[1].plot(list(ref), list(ref.values()), 'rs', label='Brown 1952 / USNO 参考')
    ax[1].axhline(lux(g80) + lux(night_E), color='#c90', ls='--', lw=1, label='满月 80° + 夜空')
    ax[1].set(yscale='log', xlim=(-20, 13), ylim=(1e-4, 1e5), xlabel='太阳高度 °', ylabel='水平照度 lx', title='照度随太阳高度')
    ax[1].legend(fontsize=8)
    ax[2].plot(wl, meas / lux(meas) * 1e6, color='#555', lw=1, label=f'实测满月 {alt_m:.0f}°（2014-07-12）')
    ax[2].plot(wl, mod / lux(mod) * 1e6, color='#c90', lw=2, label='模型（同高度）')
    ax[2].set(xlim=(380, 780), ylim=(0, 30), xlabel='波长 nm', ylabel='mW m⁻² nm⁻¹ / klx', title='月光：模型与实测')
    ax[2].legend(fontsize=8)
    fig.tight_layout()
    img = os.path.join(ROOT, 'yongmei', 'vision', 'img', 'v2_light.png')
    fig.savefig(img, dpi=110)
    print('\nwrote', img)

    # ---------------------------------------------------------------- TS
    out = []
    w = out.append
    w('// Generated by tools/vision/fit_illuminants.py from Spitschan et al. 2016, ASTM G173 and CIE tables — do not edit.')
    w('// Sources, licences and every assumption: yongmei/vision/DESIGN.md §3.1.')
    w('//')
    w('// Each light is its band sensor weights: 683 ∑ E x̄ Δλ, 683 ∑ E ȳ Δλ, 683 ∑ E z̄ Δλ, 1700 ∑ E V′ Δλ per band (1 nm sums),')
    w('// E in W m⁻² nm⁻¹: a white (R = 1) has XYZ in lux and V in scotopic lux; luminance = that / π (cd m⁻²).')
    w('')
    w('export interface BandLight { X: number[]; Y: number[]; Z: number[]; V: number[] }')
    w('')

    def light(Ex):
        Wt = weights(Ex)
        return '{ ' + ', '.join(f'{k}: {ts_array(Wt[i], 5)}' for i, k in enumerate('XYZV')) + ' }'

    w(f'/** solar elevations (°) of the twilight tables; dawn/dusk aligned by ±{delta:.2f}° */')
    w(f'export const SUN_ELEV = {ts_array(ELEV)};')
    w('/** sky light without the moon: measured global horizontal irradiance (Spitschan 2016 rural, median per 1°) */')
    w('export const SKY: BandLight[] = [')
    for s in sky:
        w('  ' + light(s) + ',')
    w('];')
    w('/** the sun\'s beam at normal incidence (ETR through the G173 atmosphere, Kasten–Young air mass) */')
    w('export const SUN_BEAM: BandLight[] = [')
    for b in beams:
        w('  ' + light(b) + ',')
    w('];')
    w('')
    w(f'/** moon altitudes (°) of the moon tables; full moon at phase angle {MOON_PHASE}° (KS91: {ks_moon_lux(MOON_PHASE):.3f} lx outside the air) */')
    w(f'export const MOON_ALT = {ts_array(MOON_ALT)};')
    w('/** the moon\'s beam at normal incidence */')
    w('export const MOON_BEAM: BandLight[] = [')
    for b, _ in moon_rows:
        w('  ' + light(b) + ',')
    w('];')
    w('/** moonlit sky, horizontal */')
    w('export const MOON_DIFFUSE: BandLight[] = [')
    for _, dif in moon_rows:
        w('  ' + light(dif) + ',')
    w('];')
    w('')
    w(f'/** night sky with sun < −18° and no moon (airglow, starlight; {lux(night_E):.2g} lx) */')
    w(f'export const NIGHT_SKY: BandLight = {light(night_E)};')
    w('/** CIE D65 at 10 000 lx */')
    w(f'export const D65_10K: BandLight = {light(d65)};')
    path = os.path.join(ROOT, 'src', 'vision', 'light-data.ts')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w').write('\n'.join(out) + '\n')
    print('wrote', path)


if __name__ == '__main__':
    main()
