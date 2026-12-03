// Compile the plum lab's strokes ahead of time (画笔 B5; packages/engine/src/paint/plum/lab-plan.ts): every planned stroke
// for its brush, wetness and bleed, with --its corrections (default 4), kept as
// packages/engine/assets/brush/strokes-plum.json (keyed by intentKey) for the lab to load. A stroke whose kept compile still
// matches is not compiled again (unless --force). Prints each stroke's width error.
//
//   node --import ./tools/brush/register.mjs tools/plum/compile.ts [--only yin,miao-r] [--its 4] [--force]
//        [--jobs 8] [--out packages/engine/assets/brush/strokes-plum.json]
//
// With --jobs, the strokes to compile are dealt out to that many processes (each runs this file with --shard).

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Bleed } from '../../packages/engine/src/brush/bleed.ts';
import { BrushCalib } from '../../packages/engine/src/brush/calib.ts';
import { compilePlan, keyOf, type Kept, type Tables } from '../../packages/engine/src/paint/plum/compile.ts';
import { labShots, type LabData } from '../../packages/engine/src/paint/plum/lab-plan.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[i + 1]?.startsWith('--') ? 'true' : (process.argv[++i] ?? 'true'));
const out = args.get('out') ?? 'packages/engine/assets/brush/strokes-plum.json';
const its = Number(args.get('its') ?? 4);
const only = args.get('only')?.split(',');
const force = args.has('force');
const jobs = Number(args.get('jobs') ?? 1);
const shard = args.get('shard')?.split('/').map(Number);

const readJson = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const tables: Tables = { calib: {}, bleed: {} };
for (const b of ['baiyun', 'yejin', 'yanghao', 'yejin-xi']) {
  const c = readJson(`packages/engine/assets/brush/calib-${b}.json`), bl = readJson(`packages/engine/assets/brush/bleed-${b}.json`);
  if (c) tables.calib[b] = new BrushCalib(c);
  if (bl) tables.bleed[b] = new Bleed(bl);
}
const data: LabData = { y02: readJson('packages/engine/assets/brush/plum-y02-p5.json') ?? undefined };
const plans = labShots(data);
const kept: Record<string, Kept> = readJson(out) ?? {};

const all = plans.flatMap((s) => s.strokes.map((p) => ({ shot: s.id, p })));
const ids = new Set<string>();
for (const { p } of all) {
  if (ids.has(p.id)) throw new Error(`duplicate stroke id ${p.id}`);
  ids.add(p.id);
}
const todo = all.filter(({ shot, p }) => (!only || only.includes(shot)) && (force || kept[p.id]?.key !== keyOf(p, tables)));

if (shard) {
  // a worker: compile its share, print it as JSON
  const [k, n] = shard, mine: Record<string, Kept> = {};
  todo.forEach(({ p }, i) => {
    if (i % n === k) mine[p.id] = compilePlan(p, tables, undefined, its).kept;
  });
  // (stdout into a pipe is written asynchronously: exiting before it drains cuts the JSON at the pipe's 64 KB)
  await new Promise<void>((done) => process.stdout.write(JSON.stringify(mine), () => done()));
  process.exit(0);
}

const t0 = performance.now();
let fresh: Record<string, Kept> = {};
if (jobs > 1 && todo.length > 1) {
  const pass = process.argv.slice(2).filter((a, i, A) => !(a === '--jobs' || A[i - 1] === '--jobs'));
  const runs = Array.from({ length: Math.min(jobs, todo.length) }, (_, k) =>
    new Promise<Record<string, Kept>>((res, rej) => {
      const ch = spawn(process.execPath, ['--import', './tools/brush/register.mjs', 'tools/plum/compile.ts', ...pass, '--shard', `${k}/${Math.min(jobs, todo.length)}`], { stdio: ['ignore', 'pipe', 'inherit'] });
      let s = '';
      ch.stdout.on('data', (b) => (s += b));
      ch.on('close', (code) => (code ? rej(new Error(`shard ${k} failed`)) : res(JSON.parse(s))));
    }),
  );
  for (const r of await Promise.all(runs)) fresh = { ...fresh, ...r };
} else for (const { p } of todo) fresh[p.id] = compilePlan(p, tables, undefined, its).kept;

const result: Record<string, Kept> = {};
for (const { shot, p } of all) {
  const k = fresh[p.id] ?? kept[p.id];
  if (!k) continue;
  result[p.id] = k;
  if (fresh[p.id]) {
    const r = k.report;
    const pc = (v: number | null) => (v === null || Number.isNaN(v) ? '—' : `${(100 * v).toFixed(1)}%`);
    console.log(`${shot.padEnd(9)} ${p.id.padEnd(28)} T ${k.T.toFixed(2)} s  ${r ? `${pc(r.err)} (max ${pc(r.worst)}) off ${r.drift?.toFixed(2) ?? '—'}` : '—'}`);
  }
}
writeFileSync(out, JSON.stringify(result));
console.log(`${out}: ${Object.keys(fresh).length} compiled, ${Object.keys(result).length} kept in all (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
