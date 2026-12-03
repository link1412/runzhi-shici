// Headless check of the stroke compiler (画笔 B4; packages/engine/src/brush/stroke.ts): compiles the brush-ink lab's intents
// (films/busuanzi-yongmei/src/labs/brush-intents.ts) for a brush against its calibration and prints how close the width the
// tuft swept came to the width asked for, and how far off the path the sweep lay (mean and largest, mm),
// after each number of correcting runs. With --write, keeps the last compile of each (its press, shift and
// report, keyed by what it was compiled from) for the lab to load.
//
//   node --import ./tools/brush/register.mjs tools/brush/compile.ts [--brush baiyun] [--its 0,1,2,3]
//        [--write packages/engine/assets/brush/strokes-lab.json]

import { readFileSync, writeFileSync } from 'node:fs';
import { BRUSHES } from '../../packages/engine/src/brush/brush.ts';
import { BrushCalib } from '../../packages/engine/src/brush/calib.ts';
import { compileStroke, intentKey } from '../../packages/engine/src/brush/stroke.ts';
import { B4_INTENTS, B4_WET } from '../../films/busuanzi-yongmei/src/labs/brush-intents.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i] ?? '');
const id = args.get('brush') ?? 'baiyun';
const spec = BRUSHES[id];
const calib = new BrushCalib(JSON.parse(readFileSync(`packages/engine/assets/brush/calib-${id}.json`, 'utf8')));
const its = (args.get('its') ?? (args.has('write') ? '4' : '0,1,2,3')).split(',').map(Number);
const out = args.get('write');

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const kept: Record<string, unknown> = {};
for (const { id: sid, name, intent } of B4_INTENTS) {
  const row: string[] = [];
  let T = 0, ms = 0;
  for (const it of its) {
    const t0 = performance.now();
    const c = compileStroke(intent, spec, calib, { wet: B4_WET, iterations: it });
    ms = performance.now() - t0;
    T = c.T;
    const r = c.report!;
    row.push(`${it}: ${(100 * r.err).toFixed(1)}% (max ${(100 * r.worst).toFixed(0)}%) off ${r.drift.toFixed(2)} (${r.worstOff.toFixed(1)})`);
    const opt = (a: number[]) => a.map((g) => (Number.isNaN(g) ? null : r4(g)));
    kept[sid] = {
      key: intentKey(intent, spec, calib, B4_WET), press: c.press.map(r4), shift: c.shift.map(r4),
      report: {
        err: r4(r.err), worst: r4(r.worst), drift: r4(r.drift), worstOff: r4(r.worstOff),
        at: r.at, want: r.want.map(r4), got: opt(r.got), off: opt(r.off),
      },
    };
  }
  console.log(`${name.padEnd(14)} T ${T.toFixed(2)} s  ${row.join('  ')}  [${(ms / 1000).toFixed(1)} s at ${its.at(-1)}]`);
}
if (out) {
  writeFileSync(out, JSON.stringify(kept));
  console.log(out);
}
