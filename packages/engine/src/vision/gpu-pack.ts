// Constants of the colour pipeline packed for the GPU (films/busuanzi-yongmei/docs/vision/DESIGN.md §5.3): one uniform block (vec4s)
// holding the palette's K and S, the sheet, the D65 sensor weights, the unmixing parameters and the 墨 line, and
// the offsets of each block as WGSL `const`s (shaderModule defines). The WGSL side is shaders/vision/unmix.wgsl.

import { BACKING, D65, N_BANDS, PAPER_KS, PAPER_MASS, PAPER_S } from '../pigments/data';
import { PALETTE } from '../pigments/palette';
import { LUT_GRID } from '../unmix/lut-grid';
import { INK_LINE, NP, UNMIX, paperXyz, type UnmixParams } from '../unmix/solve';
import { D65_WHITE, EYE, LMAX, MMAX, SMAX } from './eye';

export interface Packed {
  data: Float32Array;
  defines: Record<string, number>;
}

export function packUnmix(p: UnmixParams = UNMIX): Packed {
  const out: number[] = [];
  const defines: Record<string, number> = {};
  const block = (name: string, v: ArrayLike<number>) => {
    defines[name] = out.length;
    for (let i = 0; i < v.length; i++) out.push(v[i]);
  };
  // K, S: pigment-major (j * 16 + band)
  block('O_K', PALETTE.flatMap((pg) => Array.from(pg.K)));
  block('O_S', PALETTE.flatMap((pg) => Array.from(pg.S)));
  block('O_LAYER', PALETTE.map((pg) => (pg.layer === 'surface' ? 1 : 0)));
  block('O_PKS', PAPER_KS);
  block('O_WX', D65.X);
  block('O_WY', D65.Y);
  block('O_WZ', D65.Z);
  block('O_SHEET', [PAPER_S, PAPER_MASS, BACKING, p.paperWhite]);
  block('O_WHITE', paperXyz());
  block('O_COST', p.cost);
  block('O_FIXED', p.fixed);
  block('O_CMAX', p.cmax);
  block('O_CMIN', p.cmin);
  block('O_PRM', [...p.weights, p.chromaTolerance, p.inkNeutral ? 1 : 0]);
  block('O_INKL', INK_LINE.L);
  block('O_INKA', INK_LINE.a);
  block('O_INKB', INK_LINE.b);
  const G = LUT_GRID;
  block('O_GRID', [G.L0, G.L1, G.nL, G.a0, G.a1, G.na, G.b0, G.b1, G.nb]);
  defines.N_INK = INK_LINE.L.length;
  defines.NB = N_BANDS;
  defines.NP = NP;
  while (out.length % 4) out.push(0);
  defines.CST_N4 = out.length / 4;
  return { data: Float32Array.from(out), defines };
}

/** constants of the eye (shaders/vision/eye.wgsl) */
export const EYE_DEFINES: Record<string, number> = {
  LMAX, MMAX, SMAX,
  D65W_X: D65_WHITE[0], D65W_Y: D65_WHITE[1], D65W_Z: D65_WHITE[2],
  CHROMA_FLOOR: EYE.chromaFloor,
};

/** the LUT bytes as u32 words (little-endian, zero-padded) */
export function lutWords(bytes: Uint8Array): Uint32Array {
  const w = new Uint32Array(Math.ceil(bytes.length / 4));
  for (let i = 0; i < bytes.length; i++) w[i >> 2] |= bytes[i] << ((i & 3) * 8);
  return w;
}
