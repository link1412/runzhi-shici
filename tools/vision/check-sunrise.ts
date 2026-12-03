// V3 check (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.5): the still life painted along the lab's night, with the eye adapting.
// When does the petal turn to 胭脂, against sunrise? And after a hard cut from moonlight to sunrise?
//
//   node --import ./tools/brush/register.mjs tools/vision/check-sunrise.ts [out.json] [compression | clock]

import { readFileSync, writeFileSync } from 'node:fs';
import { EYE, eyeFrame, perceive, stimulusOf, type EyeParams } from '../../packages/engine/src/vision/eye.ts';
import { MATERIALS } from '../../packages/engine/src/vision/materials.ts';
import { EyeTrack, clockAt, momentAt, filmTimeOf, NIGHT_KEYS } from '../../packages/engine/src/vision/timeline.ts';
import { UnmixLut } from '../../packages/engine/src/unmix/lut.ts';
import { targetOf, recipeText } from '../../packages/engine/src/unmix/solve.ts';
import { PIGMENT_INDEX } from '../../packages/engine/src/pigments/palette.ts';
import { skyAt } from '../../packages/engine/src/vision/light.ts';

const lut = new UnmixLut(new Uint8Array(readFileSync(new URL('../../films/busuanzi-yongmei/assets/vision/unmix_lut.bin', import.meta.url))));
const out = process.argv[2];
const followClock = process.argv[3] === 'clock';
const p: EyeParams = { ...EYE, compression: followClock ? EYE.compression : Number(process.argv[3] ?? EYE.compression) };
const T = NIGHT_KEYS[NIGHT_KEYS.length - 1][0];
const track = new EyeTrack(T, { p, followClock });
const YZ = PIGMENT_INDEX.yanzhi, MO = PIGMENT_INDEX.mo;
const reads = (c: ArrayLike<number>) => c[YZ] > 0.5 && c[YZ] > c[MO];

// sunrise: the upper limb on the horizon, geometric centre −0.833° (refraction 34′, semidiameter 16′)
let lo = 30, hi = 32;
for (let i = 0; i < 40; i++) {
  const m = 0.5 * (lo + hi);
  if (skyAt(m).sunElev < -0.833) lo = m;
  else hi = m;
}
const sunriseClock = 0.5 * (lo + hi), sunriseT = filmTimeOf(sunriseClock);

const rows: { t: number; clock: number; sunElev: number; lux: number; m: number; mats: Record<string, { lab: number[]; c: number[]; dE: number }> }[] = [];
let firstYz = -1, readsAt = -1, readsAtAdapted = -1, lostAt = -1, lostAtAdapted = -1;
const petal = MATERIALS.find((m) => m.id === 'petal')!;
for (let k = 0; k <= T * 50; k++) {
  const t = k / 50;
  const mo = momentAt(t);
  const fr = eyeFrame(track.at(t), mo.La, mo.Las, mo.white, p);
  const mats: Record<string, { lab: number[]; c: number[]; dE: number }> = {};
  for (const m of MATERIALS) {
    const lab = perceive(stimulusOf(m.R, mo.light.global), fr, p).lab;
    const s = lut.solve(targetOf(lab));
    mats[m.id] = { lab: lab.map((v) => +v.toFixed(2)), c: Array.from(s.c, (v) => +v.toFixed(4)), dE: +s.dE.toFixed(2) };
  }
  if (t < 24) {
    // dusk: the last moment the petal still reads as 胭脂, with the adapting eye and fully adapted
    const fa = eyeFrame({ logCone: Math.log10(mo.La), logRod: Math.log10(mo.Las) }, mo.La, mo.Las, mo.white, p);
    if (reads(mats.petal.c)) lostAt = t;
    if (reads(lut.solve(targetOf(perceive(stimulusOf(petal.R, mo.light.global), fa, p).lab)).c)) lostAtAdapted = t;
  }
  if (t >= 40) {
    const c = mats.petal.c;
    if (firstYz < 0 && c[YZ] > 0.05) firstYz = t;
    if (readsAt < 0 && reads(c)) readsAt = t;
    if (readsAtAdapted < 0) {
      const fa = eyeFrame({ logCone: Math.log10(mo.La), logRod: Math.log10(mo.Las) }, mo.La, mo.Las, mo.white, p);
      if (reads(lut.solve(targetOf(perceive(stimulusOf(petal.R, mo.light.global), fa, p).lab)).c)) readsAtAdapted = t;
    }
  }
  rows.push({ t, clock: +mo.sky.clock.toFixed(4), sunElev: +mo.sky.sunElev.toFixed(3), lux: +(mo.white.Y * Math.PI).toPrecision(4), m: +fr.m.toFixed(3), mats });
}
console.log(`compression ${followClock ? 'clock' : p.compression}`);
console.log(`dusk: the petal last reads as 胭脂 at ${lostAt.toFixed(2)} s (clock ${clockAt(lostAt).toFixed(2)} h, sun ${skyAt(clockAt(lostAt)).sunElev.toFixed(1)}°) with the adapting eye, ${lostAtAdapted.toFixed(2)} s fully adapted`);
console.log(`sunrise (upper limb): clock ${sunriseClock.toFixed(3)} h = film ${sunriseT.toFixed(2)} s`);
console.log(`petal: first 胭脂 > 0.05 at ${firstYz.toFixed(2)} s; reads as 胭脂 (> 0.5 coat and > 墨) at ${readsAt.toFixed(2)} s with the adapting eye, ${readsAtAdapted.toFixed(2)} s fully adapted (lag ${(readsAt - readsAtAdapted).toFixed(2)} s); ${(readsAt - sunriseT).toFixed(2)} s from sunrise`);
for (const t of [24, 34, 42, 44, 46, 46.2, 46.4, 46.6, 46.8, 47, 47.3, 48, 52, 60]) {
  const r = rows[Math.round(t * 50)];
  if (!r) continue;
  console.log(`  t ${t.toFixed(1).padStart(4)} s  clock ${r.clock.toFixed(2)}  sun ${r.sunElev.toFixed(1).padStart(6)}°  ${String(r.lux).padStart(8)} lx  m ${r.m.toFixed(2)}  petal ${recipeText(r.mats.petal.c).padEnd(26)} ice ${recipeText(r.mats.ice.c).padEnd(22)} snow ${recipeText(r.mats.snow.c)}`);
}

// a hard cut: an eye adapted to the full moon (midnight) looks at the sunrise
{
  const night = momentAt(24), dawn = momentAt(sunriseT + 0.5);
  const cut = new EyeTrack(3, { p, adapting: (t) => (t < 0.5 ? [night.La, night.Las] : [dawn.La, dawn.Las]) });
  let at = -1;
  for (let k = 0; k <= 60; k++) {
    const t = 0.5 + k / 40;
    const fr = eyeFrame(cut.at(t), dawn.La, dawn.Las, dawn.white, p);
    const c = lut.solve(targetOf(perceive(stimulusOf(petal.R, dawn.light.global), fr, p).lab)).c;
    if (at < 0 && reads(c)) at = t - 0.5;
  }
  console.log(`hard cut moonlight → sunrise: the petal reads as 胭脂 after ${at.toFixed(3)} s of film`);
}
if (out) writeFileSync(out, JSON.stringify({ lostAt, lostAtAdapted, sunriseT, compression: followClock ? 'clock' : p.compression, firstYz, readsAt, readsAtAdapted, rows }));
