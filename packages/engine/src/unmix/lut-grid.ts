// The unmixing lookup table's grid (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.3) and a hash of everything the table depends on,
// so the runtime can tell when tools/vision/build-unmix-lut.ts must be run again.

import { PAPER_KS, PAPER_MASS, PAPER_S, BACKING } from '../pigments/data';
import { PALETTE } from '../pigments/palette';
import { UNMIX, UNMIX_SOLVER } from './solve';

/** target CIELAB (against the paper): L* 8…104, a* −40…72, b* −48…84, every 4 units */
export const LUT_GRID = { L0: 8, L1: 104, nL: 25, a0: -40, a1: 72, na: 29, b0: -48, b1: 84, nb: 34 };

/** FNV-1a over the palette constants, the sheet, the unmixing parameters and the solver's version */
export function lutParamHash(): string {
  const src = JSON.stringify({
    pig: PALETTE.map((p) => [p.id, p.layer, Array.from(p.K, (v) => +v.toPrecision(6)), Array.from(p.S, (v) => +v.toPrecision(6))]),
    paper: [Array.from(PAPER_KS, (v) => +v.toPrecision(6)), PAPER_S, PAPER_MASS, BACKING],
    unmix: UNMIX,
    solver: UNMIX_SOLVER,
    grid: LUT_GRID,
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
