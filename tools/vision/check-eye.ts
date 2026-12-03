// V2 check of the eye model (films/busuanzi-yongmei/docs/vision/DESIGN.md §3): percepts of the still life's materials under the
// night's lights, fully adapted.
//
//   node --import ./tools/brush/register.mjs tools/vision/check-eye.ts

import { adaptedTo, eyeFrame, perceive, stimulusOf } from '../../packages/engine/src/vision/eye.ts';
import { illuminationAt, luxOf, scotLuxOf, skyAt, D65_DAYLIGHT } from '../../packages/engine/src/vision/light.ts';
import { MATERIALS } from '../../packages/engine/src/vision/materials.ts';
import { spectrum, linearToHex, type SensorWeights } from '../../packages/engine/src/pigments/spectral.ts';

const f = (v: number[]) => v.map((x) => x.toFixed(1).padStart(6)).join('');
const cases: [string, SensorWeights][] = [];
for (const clock of [24, 29.5, 30.3, 30.7, 31.0, 31.3, 32]) {
  const s = skyAt(clock);
  cases.push([`clock ${clock.toFixed(1)}h sun ${s.sunElev.toFixed(1)}° moon ${s.moonAlt.toFixed(1)}°`, illuminationAt(s).global]);
}
cases.push(['D65 10 klx', D65_DAYLIGHT]);
const white = spectrum(1);
for (const [name, W] of cases) {
  const wst = stimulusOf(white, W);
  const La = wst.Y * 0.5, Las = wst.V * 0.5; // mean scene reflectance 0.5
  const fr = eyeFrame(adaptedTo(La, Las), La, Las, wst);
  console.log(`\n${name}: ${luxOf(W).toPrecision(3)} lx, S/P ${(scotLuxOf(W) / luxOf(W)).toFixed(2)}, La ${La.toPrecision(3)} cd/m², pupil ${Math.sqrt(fr.area / Math.PI * 4).toFixed(1)} mm, Td ${fr.tdNow.toPrecision(3)}, m ${fr.m.toFixed(2)}, α1 ${fr.a1.toFixed(3)} α2 ${fr.a2.toFixed(3)}, chroma ${fr.chromaAdapt.toFixed(2)}, D ${fr.D.toFixed(2)}, bright ${fr.brightness.toFixed(2)}`);
  for (const m of MATERIALS) {
    const p = perceive(stimulusOf(m.R, W), fr);
    const C = Math.hypot(p.lab[1], p.lab[2]);
    console.log(`  ${m.zh.padEnd(4, '　')} Lab${f(p.lab)}  C ${C.toFixed(1).padStart(5)}  gain ${p.chromaGain.toFixed(2)}  eye ${linearToHex(p.eye)}`);
  }
}
