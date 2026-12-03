// V2 validation curves of the eye model (films/busuanzi-yongmei/docs/vision/DESIGN.md §3.6), as JSON for tools/vision/plot_eye.py.
//
//   node --import ./tools/brush/register.mjs tools/vision/eye-curves.ts > <scratch>/eye.json

import { EYE, adaptedTo, eyeFrame, perceive, stepEye, stimulusOf } from '../../packages/engine/src/vision/eye.ts';
import { D65_DAYLIGHT, illuminationAt, luxOf, skyAt } from '../../packages/engine/src/vision/light.ts';
import { material } from '../../packages/engine/src/vision/materials.ts';
import { mixWeights, spectrum, type SensorWeights } from '../../packages/engine/src/pigments/spectral.ts';

const white = spectrum(1);
const ids = ['petal', 'rockBlue', 'rockGreen', 'flower', 'ice', 'snow', 'bark'];
const scaled = (W: SensorWeights, lux: number) => mixWeights([{ w: W, k: lux / luxOf(W) }]);

function steady(W: SensorWeights) {
  const ws = stimulusOf(white, W);
  const La = ws.Y * 0.5, Las = ws.V * 0.5;
  const fr = eyeFrame(adaptedTo(La, Las), La, Las, ws);
  const out: Record<string, number[]> = {};
  for (const id of ids) out[id] = [...perceive(stimulusOf(material(id).R, W), fr).lab];
  return { La, m: fr.m, a1: fr.a1, a2: fr.a2, chroma: fr.chromaAdapt, td: fr.tdNow, lab: out };
}

// 1. steady state vs illuminance: D65 scaled, and the moon's spectrum scaled
const moonW = illuminationAt(skyAt(24)).global;
const levels: number[] = [];
for (let e = -4; e <= 4.001; e += 0.1) levels.push(10 ** e);
const ladder = {
  lux: levels,
  d65: levels.map((l) => steady(scaled(D65_DAYLIGHT, l))),
  moon: levels.map((l) => steady(scaled(moonW, l))),
};

// 2. the film's night: clock 22 h → 32 h, fully adapted at each moment
const night: unknown[] = [];
for (let c = 22; c <= 32.001; c += 0.05) {
  const s = skyAt(c);
  const W = illuminationAt(s).global;
  night.push({ clock: c, sun: s.sunElev, moon: s.moonAlt, lux: luxOf(W), ...steady(W) });
}

// 3. dark adaptation: daylight (D65 10 klx) then the full moon from t = 0, eye seconds 0…2400
function course(W0: SensorWeights, W1: SensorWeights, tEnd: number, dt: number) {
  const w0 = stimulusOf(white, W0), w1 = stimulusOf(white, W1);
  let st = adaptedTo(w0.Y * 0.5, w0.V * 0.5);
  const p = { ...EYE, compression: 1, tauMinFilm: 0 };
  const rows: unknown[] = [];
  for (let t = 0; t <= tEnd + 1e-9; t += dt) {
    const La = w1.Y * 0.5, Las = w1.V * 0.5;
    const fr = eyeFrame(st, La, Las, w1, p);
    const lab: Record<string, number[]> = {}, eye: Record<string, number[]> = {};
    for (const id of ids) {
      const q = perceive(stimulusOf(material(id).R, W1), fr, p);
      lab[id] = [...q.lab];
      eye[id] = [...q.eye];
    }
    rows.push({ t, logCone: st.logCone, logRod: st.logRod, rodReady: fr.rodReady, m: fr.m, transient: fr.transient, brightness: fr.brightness, lab, eye });
    st = stepEye(st, La, Las, dt, p);
  }
  return rows;
}
const dark = course(D65_DAYLIGHT, moonW, 2400, 5);
const sunrise = illuminationAt(skyAt(31.0)).global;
const light = course(moonW, sunrise, 3, 0.02);

console.log(JSON.stringify({ ids, eye: EYE, ladder, night, dark, light }));
