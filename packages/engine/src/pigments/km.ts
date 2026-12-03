// Kubelka–Munk optics of pigment layers on xuan paper (films/busuanzi-yongmei/docs/vision/DESIGN.md §2.4).
//
// Two-flux KM per band. A slab is given by its optical thicknesses K·X and S·X (we never need X apart);
// slabs stack with Kubelka's 1954 formula for a layer over a substrate. The painting is
//
//   [surface layer: minerals + 蛤粉]  over  [paper mat: fibres + soaked dyes, 墨, 赭石]  over  [backing]
//
// so ink and dyes behave as in paper_lab (absorbers spread through the sheet's thickness, diluted by its
// scattering) and the coarse minerals sit on top where the fibres filter them out (先染后罩).

import { BACKING, PAPER_KS, PAPER_MASS, PAPER_S } from './data';
import { PALETTE, type Pigment } from './palette';
import { N_BANDS, spectrum, type Spectrum } from './spectral';

/** reflectance and transmittance (over black) of a slab with optical thicknesses KX, SX */
export function kmSlab(KX: number, SX: number): [number, number] {
  const S = Math.max(SX, 1e-6);
  const a = 1 + KX / S;
  const b = Math.sqrt(Math.max(a * a - 1, 1e-12));
  const y = Math.min(b * S, 60);
  const e = Math.exp(y), ei = 1 / e;
  const sh = 0.5 * (e - ei), ch = 0.5 * (e + ei);
  const den = a * sh + b * ch;
  return [sh / den, b / den];
}

/** a layer (R1, T1) over a substrate of reflectance Rg */
export const over = (R1: number, T1: number, Rg: number) => R1 + (T1 * T1 * Rg) / (1 - R1 * Rg);

/** reflectance of an optically thick layer with this K/S */
export const rInf = (ks: number) => 1 + ks - Math.sqrt(ks * ks + 2 * ks);

/** amounts per pigment in palette order (coats), see palette.ts */
export type Recipe = Float64Array;
export const recipe = (v: Partial<Record<string, number>> = {}): Recipe => {
  const r = new Float64Array(PALETTE.length);
  PALETTE.forEach((p, i) => (r[i] = v[p.id] ?? 0));
  return r;
};

export interface Sheet {
  /** fibre layers of paper (5 for 单宣; per pixel from the paper texture) */
  mass: number;
  /** what is behind the sheet: the mount / felt */
  backing: number;
}
export const SHEET: Sheet = { mass: PAPER_MASS, backing: BACKING };

/** The painting's reflectance for a recipe on xuan: the forward model the unmixing inverts. */
export function paintingReflectance(c: ArrayLike<number>, sheet: Sheet = SHEET, out: Spectrum = spectrum()): Spectrum {
  for (let i = 0; i < N_BANDS; i++) {
    let Kp = PAPER_KS[i] * PAPER_S * sheet.mass, Sp = PAPER_S * sheet.mass, Ks = 0, Ss = 0;
    for (let j = 0; j < PALETTE.length; j++) {
      const a = c[j];
      if (!(a > 0)) continue;
      const p = PALETTE[j];
      if (p.layer === 'paper') {
        Kp += a * p.K[i];
        Sp += a * p.S[i];
      } else {
        Ks += a * p.K[i];
        Ss += a * p.S[i];
      }
    }
    const [Rp, Tp] = kmSlab(Kp, Sp);
    const Rpaper = over(Rp, Tp, sheet.backing);
    if (Ks + Ss > 0) {
      const [Rs, Ts] = kmSlab(Ks, Ss);
      out[i] = over(Rs, Ts, Rpaper);
    } else out[i] = Rpaper;
  }
  return out;
}

/** Reflectance of any stack of layers (top first) over a substrate: for objects in the world (a petal is
 *  胭脂 glazed over 蛤粉 over the petal's own tissue) rather than the painting. */
export function stackReflectance(layers: { pig: Pigment; amount: number }[][], substrate: ArrayLike<number>, out: Spectrum = spectrum()): Spectrum {
  for (let i = 0; i < N_BANDS; i++) {
    let R = substrate[i];
    for (let l = layers.length - 1; l >= 0; l--) {
      let K = 0, S = 0;
      for (const { pig, amount } of layers[l]) {
        K += amount * pig.K[i];
        S += amount * pig.S[i];
      }
      const [Rl, Tl] = kmSlab(K, S);
      R = over(Rl, Tl, R);
    }
    out[i] = R;
  }
  return out;
}
