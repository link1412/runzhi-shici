// V3 check (films/busuanzi-yongmei/docs/vision/DESIGN.md §4): the still life's percepts through the night, unmixed into pigments.
//
//   node --import ./tools/brush/register.mjs tools/vision/check-unmix.ts

import { adaptedTo, eyeFrame, perceive, stimulusOf } from '../../packages/engine/src/vision/eye.ts';
import { illuminationAt, skyAt, D65_DAYLIGHT } from '../../packages/engine/src/vision/light.ts';
import { MATERIALS } from '../../packages/engine/src/vision/materials.ts';
import { spectrum, type SensorWeights } from '../../packages/engine/src/pigments/spectral.ts';
import { recipeText, targetOf, unmix } from '../../packages/engine/src/unmix/solve.ts';
import { UnmixLut } from '../../packages/engine/src/unmix/lut.ts';
import { readFileSync } from 'node:fs';

const lut = new UnmixLut(new Uint8Array(readFileSync(new URL('../../films/busuanzi-yongmei/assets/vision/unmix_lut.bin', import.meta.url))));

const f = (v: number[]) => v.map((x) => x.toFixed(1).padStart(6)).join('');
const cases: [string, SensorWeights][] = [];
for (const clock of [24, 30.0, 30.3, 30.5, 30.7, 31.0]) {
  const s = skyAt(clock);
  cases.push([`clock ${clock.toFixed(1)}h sun ${s.sunElev.toFixed(1)}° moon ${s.moonAlt.toFixed(1)}°`, illuminationAt(s).global]);
}
cases.push(['D65 10 klx', D65_DAYLIGHT]);
const t0 = performance.now();
let n = 0;
for (const [name, W] of cases) {
  const ws = stimulusOf(spectrum(1), W);
  const La = ws.Y * 0.5, Las = ws.V * 0.5;
  const fr = eyeFrame(adaptedTo(La, Las), La, Las, ws);
  console.log(`\n${name}`);
  for (const m of MATERIALS) {
    const p = perceive(stimulusOf(m.R, W), fr);
    const t = targetOf(p.lab);
    const s = unmix(t);
    n++;
    const r = lut.solve(t);
    console.log(`  ${m.zh.padEnd(4, '　')} percept${f(p.lab)}  target${f(t)}  →  ${recipeText(s.c).padEnd(30)} ΔE ${s.dE.toFixed(2).padStart(5)}  | LUT ${recipeText(r.c).padEnd(30)} ΔE ${r.dE.toFixed(2).padStart(5)}`);
  }
}
console.log(`\n${n} solves, ${((performance.now() - t0) / n).toFixed(1)} ms each`);
