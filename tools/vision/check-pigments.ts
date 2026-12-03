// V1 check of the TypeScript port (films/busuanzi-yongmei/docs/vision/DESIGN.md §2.6): the band model in src/pigments against the
// measured masstones (MASSTONE_LAB_D65, 1 nm) and the painting model's tints on xuan.
//
//   node --import ./tools/brush/register.mjs tools/vision/check-pigments.ts

import { MASSTONE_LAB_D65, PIGMENT_BANDS } from '../../packages/engine/src/pigments/data.ts';
import { paintingReflectance, recipe, rInf } from '../../packages/engine/src/pigments/km.ts';
import { PALETTE } from '../../packages/engine/src/pigments/palette.ts';
import { D65_WEIGHTS, deltaE2000, linearToHex, whiteOf, xyzOf, xyzToLab, xyzToLinearSrgb, type V3 } from '../../packages/engine/src/pigments/spectral.ts';

const W = D65_WEIGHTS, white = whiteOf(W);
const lab = (R: ArrayLike<number>) => xyzToLab(xyzOf(R, W), white);
const f = (v: V3) => v.map((x) => x.toFixed(1).padStart(6)).join('');

console.log('masstone: R∞ of the band K/S (S × 1/sAfter) vs measured 1 nm (D65)');
for (const [id, ref] of Object.entries(MASSTONE_LAB_D65)) {
  const b = PIGMENT_BANDS[id];
  const R = b.K.map((k, i) => rInf(k / (b.S[i] / b.sAfter)));
  const L = lab(R);
  console.log(`  ${id.padEnd(11)} measured${f(ref)}   model${f(L)}   ΔE00 ${deltaE2000(ref, L).toFixed(2)}`);
}
console.log('\non xuan (CIELAB D65), coats 0.1 / 0.3 / 1 / 3, and the 1-coat swatch');
const paper = lab(paintingReflectance(recipe()));
console.log(`  生宣 ${f(paper)}`);
for (const p of PALETTE) {
  const cells = [0.1, 0.3, 1, 3].map((c) => lab(paintingReflectance(recipe({ [p.id]: c }))));
  const one = xyzOf(paintingReflectance(recipe({ [p.id]: 1 })), W).map((v) => v / white[1]) as V3;
  console.log(`  ${p.zh} ${cells.map(f).join('  |')}   ${linearToHex(xyzToLinearSrgb(one))}`);
}
