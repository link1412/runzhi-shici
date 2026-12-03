// The brush's calibration table (画笔 B4; packages/engine/src/brush/calib.ts): the tuft drawn along a straight line at a
// steady press, for each angle against the path, wetness and press; the trace's width and where the contact
// patch lies from the handle. The stroke compiler reads it backwards.
//
//   node --import ./tools/brush/register.mjs tools/brush/calib.ts [--brush baiyun] [--speed 40]
//        [--press 0.6,1,1.5,…] [--alt 0.08 --feng 0,45] [--out packages/engine/assets/brush/calib-baiyun.json]
//
// Prints the widths, one row per angle and wetness. The press axis (mm) is the brush's own: a fine brush
// draws its finest lines over a few tenths of a mm of press as its tip lies down (叶筋: nothing below 1.5,
// 0.6 mm wide by 2), so it is sampled densely there (PRESS below; --press overrides).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BRUSHES } from '../../packages/engine/src/brush/brush.ts';
import { measure, type CalibTable } from '../../packages/engine/src/brush/calib.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i] ?? '');
const id = args.get('brush') ?? 'baiyun';
const spec = BRUSHES[id];
const speed = Number(args.get('speed') ?? 40);
const out = args.get('out') ?? `packages/engine/assets/brush/calib-${id}.json`;

/** --alt: hold the handle at this tilt from upright for every angle (B5: an upright 叶筋 for 圈花's small
 *  strokes, whose contact trails the handle less), written into the table; --feng: the angles (deg) */
const alt = args.has('alt') ? Number(args.get('alt')) : undefined;
const feng = args.has('feng') ? args.get('feng')!.split(',').map((v) => (Number(v) * Math.PI) / 180) : [0, Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8, Math.PI / 2];
const wet = [0.2, 0.5, 0.8];
/** each brush's press axis (mm): 白云 as B4 made it; 叶筋 every 0.05 mm where its tip comes down */
const PRESS: Record<string, number[]> = {
  baiyun: [0.6, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16],
  yejin: [0.6, 1, 1.2, 1.3, 1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 1.95, 2, 2.1, 2.2, 2.35, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4, 4.5, 5, 5.5, 6, 7, 8, 9, 10],
  'yejin-xi': [0.6, 1, 1.1, 1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.35, 2.5, 2.75, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10],
};
const press = args.has('press') ? args.get('press')!.split(',').map(Number) : (PRESS[id] ?? PRESS.baiyun);
const t: CalibTable = { brush: id, speed, feng, wet, press, width: [], along: [], across: [], ...(alt === undefined ? {} : { alt }) };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const t0 = performance.now();
for (const f of feng) {
  const W: number[][] = [], A: number[][] = [], C: number[][] = [];
  for (const s of wet) {
    const w: number[] = [], a: number[] = [], c: number[] = [];
    for (const d of press) {
      const m = measure(spec, f, s, d, speed, alt);
      // (a solver that failed leaves the last good value: the compiler reads widths as non-decreasing)
      const ok = Number.isFinite(m.width) && Number.isFinite(m.along) && Number.isFinite(m.across);
      w.push(r3(ok ? m.width : (w.at(-1) ?? 0)));
      a.push(r3(ok ? m.along : (a.at(-1) ?? 0)));
      c.push(r3(ok ? m.across : (c.at(-1) ?? 0)));
    }
    console.log(`锋 ${((f * 180) / Math.PI).toFixed(1).padStart(4)}°  湿 ${s}  宽 ${w.map((v) => v.toFixed(2)).join(' ')}`);
    console.log(`               沿 ${a.map((v) => v.toFixed(1)).join(' ')}  横 ${c.map((v) => v.toFixed(1)).join(' ')}`);
    W.push(w);
    A.push(a);
    C.push(c);
  }
  t.width.push(W);
  t.along.push(A);
  t.across.push(C);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(t));
console.log(`${out}  (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
