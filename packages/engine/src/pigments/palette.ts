// The painter's palette (films/busuanzi-yongmei/docs/DESIGN.md §2.3; films/busuanzi-yongmei/docs/vision/DESIGN.md §2.2–2.3): nine traditional
// Chinese pigments, their Kubelka–Munk constants per coat (遍, one full-strength application on xuan) and
// where they sit in the sheet. The order is fixed: GPU buffers and recipes index pigments by it.

import { PIGMENT_BANDS } from './data';

export type PigmentKind = 'ink' | 'dye' | 'earth' | 'mineral' | 'white';

export interface Pigment {
  id: string;
  zh: string;
  /** what it is, physically, and what stands in for it */
  material: string;
  kind: PigmentKind;
  /** 'paper': fine or dissolved, soaks into the fibre mat; 'surface': coarse, caught on top */
  layer: 'paper' | 'surface';
  /** K and S per coat, per band (optical thickness) */
  K: Float64Array;
  S: Float64Array;
  /** CHSOS masstone R∞ (band means) the K/S came from; null where it is assumed (蛤粉) */
  Rinf: Float64Array | null;
  /** display colour for labels and debug bars (sRGB hex of one coat on xuan under D65) */
  swatch: string;
}

const P = (id: string, zh: string, material: string, kind: PigmentKind, layer: Pigment['layer'], swatch: string): Pigment => {
  const b = PIGMENT_BANDS[id];
  return { id, zh, material, kind, layer, swatch, K: Float64Array.from(b.K), S: Float64Array.from(b.S), Rinf: b.Rinf ? Float64Array.from(b.Rinf) : null };
};

export const PALETTE: readonly Pigment[] = [
  P('mo', '墨', 'carbon black (soot in glue); CHSOS lamp black', 'ink', 'paper', '#514c49'),
  P('huaqing', '花青', 'indigo; K/S shape from Reichert 2025 indigo in gum on paper (CHSOS indigo kept as alternative)', 'dye', 'paper', '#6c6e74'),
  P('zheshi', '赭石', 'red ochre (hematite); CHSOS red ochre', 'earth', 'paper', '#9a4d3f'),
  P('tenghuang', '藤黄', 'gamboge gum-resin; CHSOS gamboge', 'dye', 'paper', '#f9da62'),
  P('yanzhi', '胭脂', 'carmine lake standing in for safflower carthamin; CHSOS carmine lake', 'dye', 'paper', '#d4687b'),
  P('zhusha', '朱砂', 'vermilion (HgS); CHSOS vermilion', 'mineral', 'surface', '#b54e4a'),
  P('shiqing', '石青', 'azurite, coarse; CHSOS azurite', 'mineral', 'surface', '#334e70'),
  P('shilv', '石绿', 'malachite, coarse; CHSOS malachite', 'mineral', 'surface', '#42806e'),
  P('gefen', '蛤粉', 'shell white (CaCO3) in glue; assumed, weak and translucent', 'white', 'surface', '#eeecea'),
];

export const PIGMENT_INDEX: Record<string, number> = Object.fromEntries(PALETTE.map((p, i) => [p.id, i]));
export const pigment = (id: string) => PALETTE[PIGMENT_INDEX[id]];

/** alternatives kept for comparison (not in the unmixing palette) */
export const ALTERNATIVES: Record<string, Pick<Pigment, 'K' | 'S'>> = {
  yanzhi_lac: { K: Float64Array.from(PIGMENT_BANDS.yanzhi_lac.K), S: Float64Array.from(PIGMENT_BANDS.yanzhi_lac.S) },
  mo_vine: { K: Float64Array.from(PIGMENT_BANDS.mo_vine.K), S: Float64Array.from(PIGMENT_BANDS.mo_vine.S) },
  huaqing_chsos: { K: Float64Array.from(PIGMENT_BANDS.huaqing_chsos.K), S: Float64Array.from(PIGMENT_BANDS.huaqing_chsos.S) },
};
