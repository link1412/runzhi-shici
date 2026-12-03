// V8 (画笔 B5; plum.md §4, §10): the quantities Y02 measured on the manual's 起手式 (p.5), measured the same
// way on twigs as planned — the lab's twenty grown ones (packages/engine/src/paint/plum/qishou.ts) and, for reference, the
// p.5 figures as 描 paints them (packages/engine/assets/brush/plum-y02-p5.json: Y02's strokes with the directions they are
// drawn in) — against Y02's own quartiles (films/busuanzi-yongmei/assets/refs/measure/Y02/stats_p5.json).
//
//   node --import ./tools/brush/register.mjs tools/plum/stats.ts [--y02 films/busuanzi-yongmei/assets/refs/measure/Y02]
//        [--json out/plum/twigs.json]
//
// Per stroke: its length (mm), its widest (visible width, mm), length over widest. Per joint (a stroke
// leaving another; Y02's "attachment"): the angle between the child's first 3 mm and the parent's heading
// where it leaves (0–180°), its side. Per parent with two children or more: the spacing of consecutive
// children along it (mm, and over the parent's width there), whether consecutive children change sides.
// Crossings between strokes that do not join (acute angle). V8 holds where our median lies in Y02's 25–75%.
// Measured on the plans (the intent's centre line and visible width), not on the renders; the compiler
// draws the swept width within 0.1–3% of it (tools/plum/compile.ts prints each).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { labTwigs, polyLen, segCross } from '../../packages/engine/src/paint/plum/qishou.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i] ?? '');
const y02dir = args.get('y02') ?? 'films/busuanzi-yongmei/assets/refs/measure/Y02';

type V = [number, number];
interface S {
  id: string;
  parent: string | null;
  /** a child leaves its parent here; a 折 continuation is not a joint */
  joint: boolean;
  path: V[];
  width: number[];
}
interface Fig {
  name: string;
  strokes: S[];
}

/** nearest point on a polyline: arc length there, and the heading */
function nearest(p: V, q: V[]) {
  let best = { d: Infinity, l: 0, dir: [1, 0] as V }, acc = 0;
  for (let i = 1; i < q.length; i++) {
    const a = q[i - 1], b = q[i], ab: V = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(ab[0], ab[1]) || 1e-9;
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (L * L)));
    const d = Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1]);
    if (d < best.d) best = { d, l: acc + t * L, dir: [ab[0] / L, ab[1] / L] };
    acc += L;
  }
  return best;
}
/** heading over the first `len` mm */
function headDir(p: V[], len = 3): V {
  let acc = 0, i = 1;
  for (; i < p.length - 1; i++) {
    acc += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (acc >= len) break;
  }
  const d: V = [p[i][0] - p[0][0], p[i][1] - p[0][1]], n = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / n, d[1] / n];
}
const deg = (a: V, b: V) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) * 180) / Math.PI;

function measure(figs: Fig[]) {
  const length: number[] = [], maxW: number[] = [], ratio: number[] = [], angle: number[] = [], spacing: number[] = [], spacingW: number[] = [];
  const crossings: number[] = [];
  let pairs = 0, alt = 0;
  for (const f of figs) {
    for (const s of f.strokes) {
      const L = polyLen(s.path), W = Math.max(...s.width);
      length.push(L);
      maxW.push(W);
      ratio.push(L / W);
    }
    const byId = new Map(f.strokes.map((s) => [s.id, s]));
    const kids = new Map<string, { l: number; side: number; w: number }[]>();
    for (const s of f.strokes) {
      if (!s.parent || !s.joint) continue;
      const p = byId.get(s.parent)!, at = nearest(s.path[0], p.path), h = headDir(s.path);
      angle.push(deg(at.dir, h));
      const side = Math.sign(at.dir[0] * h[1] - at.dir[1] * h[0]);
      const k = Math.min(p.width.length - 1, Math.round((at.l / polyLen(p.path)) * (p.width.length - 1)));
      if (!kids.has(p.id)) kids.set(p.id, []);
      kids.get(p.id)!.push({ l: at.l, side, w: p.width[k] });
    }
    for (const list of kids.values()) {
      list.sort((a, b) => a.l - b.l);
      for (let i = 1; i < list.length; i++) {
        spacing.push(list[i].l - list[i - 1].l);
        spacingW.push((list[i].l - list[i - 1].l) / ((list[i].w + list[i - 1].w) / 2));
        pairs++;
        if (list[i].side !== list[i - 1].side) alt++;
      }
    }
    // crossings of strokes that do not join
    for (let i = 0; i < f.strokes.length; i++)
      for (let j = i + 1; j < f.strokes.length; j++) {
        const a = f.strokes[i], b = f.strokes[j];
        if (a.parent === b.id || b.parent === a.id) continue;
        for (let u = 1; u < a.path.length; u++)
          for (let v = 1; v < b.path.length; v++) {
            if (!segCross(a.path[u - 1], a.path[u], b.path[v - 1], b.path[v])) continue;
            const da: V = [a.path[u][0] - a.path[u - 1][0], a.path[u][1] - a.path[u - 1][1]], db: V = [b.path[v][0] - b.path[v - 1][0], b.path[v][1] - b.path[v - 1][1]];
            const na = Math.hypot(...da), nb = Math.hypot(...db), t = deg([da[0] / na, da[1] / na], [db[0] / nb, db[1] / nb]);
            crossings.push(Math.min(t, 180 - t));
          }
      }
  }
  return { length, maxW, ratio, angle, spacing, spacingW, crossings, alternation: pairs ? alt / pairs : NaN, pairs };
}

const q = (a: number[], p: number) => {
  if (!a.length) return NaN;
  const b = [...a].sort((x, y) => x - y), i = (b.length - 1) * p, lo = Math.floor(i);
  return b[lo] + (b[Math.min(b.length - 1, lo + 1)] - b[lo]) * (i - lo);
};

// the grown twenty
const twigs = labTwigs();
const grown: Fig[] = twigs.map((t) => ({
  name: `${t.way}${t.strokes.length} #${t.seed}`,
  strokes: t.strokes.map((s) => ({ id: s.id, parent: s.parent, joint: s.kind === '子', path: s.path, width: s.width })),
}));
// p.5 as 描 paints it
const y02 = existsSync('packages/engine/assets/brush/plum-y02-p5.json') ? JSON.parse(readFileSync('packages/engine/assets/brush/plum-y02-p5.json', 'utf8')) : null;
const traced: Fig[] = y02
  ? y02.figures.map((f: { name: string; strokes: { id: string; parent: string | null; path: V[]; width: number[] }[] }) => ({
      name: f.name, strokes: f.strokes.map((s) => ({ id: s.id, parent: s.parent, joint: !!s.parent, path: s.path, width: s.width })),
    }))
  : [];
const ref = existsSync(join(y02dir, 'stats_p5.json')) ? JSON.parse(readFileSync(join(y02dir, 'stats_p5.json'), 'utf8')).distributions : null;

const G = measure(grown), T = measure(traced);
const rows: [string, keyof typeof G, string | null][] = [
  ['一笔长 (mm)', 'length', 'length_mm'],
  ['最宽 (mm)', 'maxW', 'max_width_mm'],
  ['长 / 宽', 'ratio', 'length_over_max_width'],
  ['子枝与母枝的夹角 (°)', 'angle', 'joint_angle_deg'],
  ['子枝间距 (mm)', 'spacing', 'child_spacing_mm'],
  ['子枝间距 / 母枝宽', 'spacingW', 'child_spacing_in_parent_widths'],
  ['交叉的锐角 (°)', 'crossings', null],
];
const f1 = (v: number) => (Number.isNaN(v) ? '  —  ' : v.toFixed(1).padStart(5));
console.log(`${'量'.padEnd(18)} | Y02 p.5 median [25%, 75%] (n) | 描 (Y02 as drawn) median [25, 75] | 生 (20 grown) median [25, 75] (n) | V8`);
for (const [name, key, rk] of rows) {
  const g = G[key] as number[], t = T[key] as number[], r = rk && ref ? ref[rk] : null;
  const inside = r ? q(g, 0.5) >= r.p25 && q(g, 0.5) <= r.p75 : null;
  console.log(
    `${name.padEnd(18)} | ${r ? `${f1(r.median)} [${f1(r.p25)}, ${f1(r.p75)}] (${r.n})` : '  none'.padEnd(26)} | ${f1(q(t, 0.5))} [${f1(q(t, 0.25))}, ${f1(q(t, 0.75))}] (${t.length}) | ${f1(q(g, 0.5))} [${f1(q(g, 0.25))}, ${f1(q(g, 0.75))}] (${g.length}) | ${inside === null ? '' : inside ? '✓' : '✗'}`,
  );
}
console.log(`换边(相邻子枝): Y02 p.5 0.50; 描 ${T.alternation.toFixed(2)} (${T.pairs}); 生 ${G.alternation.toFixed(2)} (${G.pairs})`);
console.log(`交叉: 生 ${G.crossings.length}${G.crossings.length ? ` (${G.crossings.map((v) => v.toFixed(0)).join(', ')}°)` : ''}; 描 ${T.crossings.length}`);
if (args.get('json')) {
  const out = args.get('json')!;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ grown: twigs, stats: { grown: G, traced: T } }));
  console.log(out);
}
