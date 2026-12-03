// The still life's materials as spectral reflectances (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.1): real things in the world,
// not the painting. Pigment-coloured objects are layers of the palette over a substrate (stackReflectance), so a
// petal is 胭脂 glazed over 蛤粉 over the petal's own pale tissue; snow and ice are physical.

import { stackReflectance } from '../pigments/km';
import { pigment } from '../pigments/palette';
import { BAND_CENTERS, N_BANDS, spectrum, type Spectrum } from '../pigments/spectral';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const flat = (v: number) => spectrum(v);

/** pure ice absorption coefficient (m⁻¹), rounded from Warren & Brandt 2008 (visible), log-interpolated */
const ICE_ABS: [number, number][] = [[400, 0.0048], [450, 0.0045], [500, 0.012], [550, 0.06], [600, 0.13], [650, 0.32], [700, 0.62]];
const iceAbs = (nm: number) => {
  let i = 0;
  while (i < ICE_ABS.length - 2 && ICE_ABS[i + 1][0] < nm) i++;
  const [x0, y0] = ICE_ABS[i], [x1, y1] = ICE_ABS[i + 1];
  const t = Math.min(1, Math.max(0, (nm - x0) / (x1 - x0)));
  return Math.exp(lerp(Math.log(y0), Math.log(y1), t));
};

export interface Material {
  id: string;
  zh: string;
  R: Spectrum;
  note: string;
}

const P = (id: string) => pigment(id);

function make(): Material[] {
  // fresh snow: 0.97 at 400 nm falling to 0.92 at 700 (Wiscombe & Warren 1980, ~0.2 mm grains)
  const snow = spectrum(Array.from(BAND_CENTERS, (nm) => lerp(0.97, 0.92, (nm - 400) / 300)));
  // bubbly lake ice: 6 % surface + a 2 m round trip through ice scattered back at 0.55
  const ice = spectrum(Array.from(BAND_CENTERS, (nm) => 0.06 + 0.55 * Math.exp(-4 * iceAbs(nm))));
  const tissue = flat(0.55); // a plum petal's pale tissue, before pigment
  const petal = stackReflectance([[{ pig: P('yanzhi'), amount: 0.45 }], [{ pig: P('gefen'), amount: 1.2 }]], tissue);
  const bark = stackReflectance([[{ pig: P('mo'), amount: 0.2 }, { pig: P('zheshi'), amount: 0.8 }]], flat(0.15));
  const rockBlue = stackReflectance([[{ pig: P('shiqing'), amount: 2.0 }]], flat(0.15));
  const rockGreen = stackReflectance([[{ pig: P('shilv'), amount: 2.0 }]], flat(0.15));
  const flower = stackReflectance([[{ pig: P('tenghuang'), amount: 0.4 }], [{ pig: P('gefen'), amount: 1.2 }]], flat(0.5));
  return [
    { id: 'snow', zh: '雪', R: snow, note: 'fresh snow, Wiscombe & Warren 1980 (visible ~0.92–0.97)' },
    { id: 'ice', zh: '冰', R: ice, note: 'bubbly ice: 2 m round trip, Warren & Brandt 2008 absorption' },
    { id: 'petal', zh: '红梅', R: petal, note: '胭脂 0.45 coats over 蛤粉 1.2 over 0.55 tissue' },
    { id: 'bark', zh: '枝干', R: bark, note: '墨 0.2 + 赭石 0.8 over 0.15' },
    { id: 'rockBlue', zh: '石青', R: rockBlue, note: '石青 2 coats over 0.15' },
    { id: 'rockGreen', zh: '石绿', R: rockGreen, note: '石绿 2 coats over 0.15' },
    { id: 'flower', zh: '腊梅', R: flower, note: '藤黄 0.4 over 蛤粉 1.2 over 0.5' },
  ];
}

export const MATERIALS: readonly Material[] = make();
export const material = (id: string) => MATERIALS.find((m) => m.id === id)!;
export const greyOf = (v: number) => flat(v);
export { N_BANDS };
