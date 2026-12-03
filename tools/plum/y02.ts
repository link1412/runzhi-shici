// The manual's seven twig primers (《芥子园画传·梅谱》p.5 起手式) as intents (画笔 B5; plum.md §9 描): from
// Y02's measurements of the woodblock (films/busuanzi-yongmei/assets/refs/measure/Y02/figures/p5_*.json) to
// packages/engine/assets/brush/plum-y02-p5.json, which the plum lab paints (packages/engine/src/paint/plum/y02-plan.ts).
//
//   node --import ./tools/brush/register.mjs tools/plum/y02.ts [--y02 films/busuanzi-yongmei/assets/refs/measure/Y02]
//        [--out packages/engine/assets/brush/plum-y02-p5.json]
//
// Per stroke:
//   - the centre line: Y02's mm (origin at the leaf's frame, top right; x left, y down) turned to the sheet's
//     (x right, y up: x = −x, y = −y), smoothed over ~1.5 of its 64 samples, every ~2.5 mm;
//   - the direction: 上發 drawn upward (from the lower end), 下垂 downward, 橫 as Y02 found it (all its 橫
//     strokes have a known direction); a stroke turned round keeps its profile turned with it;
//   - the width: Y02's profile, the visible width (the plan takes the bleed off), with where another stroke's
//     end overlaps it bridged over (the woodblock's mask is their union), and the last 3% at each end held
//     at the next sample's (an inscribed width falls to nothing at a mask's end; the head and the tail are
//     起 and 收's);
//   - 起 from the head as drawn: on a parent 露 (the brush comes down moving, its head inside the parent's ink;
//     there the woodblock's width is the two strokes' union, and is held at what it is beyond); else Y02's class (round, hooked →
//     藏; pointed → 露; blunt → 顺), or, turned round, from how thick it comes in;
//   - 收: 出 (鼠尾) at a free end that thins (the last tenth under 0.75 of the body; its path runs on a tenth
//     of its length past the woodblock's end, where the lifting tip still touches); at the 折 into another
//     stroke 顿; else 回 (the woodblock's blunt, rounded twig ends, a little hooked back);
//   - speed 60–100 mm/s, faster the longer.
// Prints each stroke's decisions.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i] ?? '');
const dir = args.get('y02') ?? 'films/busuanzi-yongmei/assets/refs/measure/Y02';
const out = args.get('out') ?? 'packages/engine/assets/brush/plum-y02-p5.json';

type P = [number, number];
interface Y02Stroke {
  id: string;
  direction_of_travel: string;
  centreline_mm: P[];
  width_profile_mm: number[];
  length_mm: number;
  max_width_mm: number;
  head: { shape_class: string; length_mm: number; length_right_censored: boolean };
  tail: { tip_width_mm: number };
  parent: { stroke_id: string; attachment_s: number; child_attachment_s: number } | null;
}
interface Y02Figure {
  label: string;
  leaf: 'left' | 'right';
  px_per_mm: number;
  crop_bbox_px: number[];
  coordinate_system: { origin_px: P };
  strokes: Y02Stroke[];
  joints: { parent: string; child: string; attachment_s: number; child_attachment_s: number; angle_deg: number }[];
}

const figDir = join(dir, 'figures');
if (!existsSync(figDir)) throw new Error(`no ${figDir}`);
const files = readdirSync(figDir).filter((f) => /^p5_.*\.json$/.test(f)).sort();
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function smooth(a: number[], sigma: number) {
  const n = a.length, R = Math.ceil(3 * sigma), out: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let k = -R; k <= R; k++) {
      const j = Math.min(n - 1, Math.max(0, i + k)), g = Math.exp(-(k * k) / (2 * sigma * sigma));
      s += g * a[j];
      w += g;
    }
    out.push(s / w);
  }
  return out;
}
function median(a: number[]) {
  const b = [...a].sort((x, y) => x - y);
  return b.length ? b[b.length >> 1] : NaN;
}
/** a polyline resampled at n points evenly by length */
function resample(p: P[], n: number): P[] {
  const L = [0];
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const T = L[L.length - 1], out: P[] = [];
  for (let k = 0; k < n; k++) {
    const l = (T * k) / (n - 1);
    let i = 0;
    while (i < p.length - 2 && L[i + 1] < l) i++;
    const f = L[i + 1] > L[i] ? (l - L[i]) / (L[i + 1] - L[i]) : 0;
    out.push([p[i][0] + f * (p[i + 1][0] - p[i][0]), p[i][1] + f * (p[i + 1][1] - p[i][1])]);
  }
  return out;
}

const figures = files.map((f) => {
  const fig: Y02Figure = JSON.parse(readFileSync(join(figDir, f), 'utf8'));
  const name = fig.label;
  const way = name.includes('上發') ? '上發' : name.includes('下垂') ? '下垂' : name.includes('左橫') ? '左橫' : '右橫';
  // every stroke's ends (Y02 mm), to find where one overlaps another
  const ends = fig.strokes.flatMap((s) => [s.centreline_mm[0], s.centreline_mm[63]].map((p) => ({ id: s.id, p })));
  const strokes = fig.strokes.map((s) => {
    const c = s.centreline_mm;
    // drawn which way: 上發 from the lower end (y down larger), 下垂 from the upper, 橫 as Y02 has it
    const reversed = way === '上發' ? c[63][1] > c[0][1] : way === '下垂' ? c[63][1] < c[0][1] : false;
    const pts = reversed ? [...c].reverse() : c;
    let w = reversed ? [...s.width_profile_mm].reverse() : [...s.width_profile_mm];
    const prof = w.slice();
    // where another stroke's end lies on this one (within its width), the woodblock's union: bridge over it
    const body = median(w.slice(8, 56));
    const masked = w.map(() => false);
    for (const e of ends) {
      if (e.id === s.id) continue;
      pts.forEach((q, i) => {
        if (Math.hypot(q[0] - e.p[0], q[1] - e.p[1]) < Math.max(1.5, 1.5 * body)) masked[i] = true;
      });
    }
    for (let i = 0; i < 64; i++)
      if (masked[i] && w[i] > 1.15 * body) {
        let a = i, b = i;
        while (a > 0 && masked[a]) a--;
        while (b < 63 && masked[b]) b++;
        const wa = masked[a] ? body : w[a], wb = masked[b] ? body : w[b];
        w[i] = Math.min(w[i], wa + ((i - a) / Math.max(1, b - a)) * (wb - wa));
      }
    // a child's head lies on its parent: where it is inside the parent's ink, the width is the union's
    const onParent = !!s.parent && (reversed ? s.parent.child_attachment_s > 0.5 : s.parent.child_attachment_s < 0.5);
    if (onParent) {
      const par = fig.strokes.find((o) => o.id === s.parent!.stroke_id)!;
      const pw = par.width_profile_mm[Math.round(s.parent!.attachment_s * 63)];
      let L = 0, k = 1;
      for (; k < 32; k++) {
        L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (L > 0.8 * pw + 0.5) break;
      }
      for (let i = 0; i < k; i++) w[i] = Math.min(w[i], w[k]);
    }
    // the ends: an inscribed width falls to nothing at the end of a mask
    w[0] = w[1] = w[2];
    w[63] = w[62] = w[61];
    w = smooth(w, 1);
    // the centre line, smoothed, every ~2.5 mm; on the sheet
    const xs = smooth(pts.map((p) => p[0]), 1.5), ys = smooth(pts.map((p) => p[1]), 1.5);
    xs[0] = pts[0][0], ys[0] = pts[0][1], xs[63] = pts[63][0], ys[63] = pts[63][1];
    const n = Math.max(3, Math.round(s.length_mm / 2.5) + 1);
    const path = resample(xs.map((x, i) => [x, ys[i]] as P), n).map(([x, y]) => [r3(-x), r3(-y)] as P);
    // 起
    const parentAtStart = (() => {
      if (!s.parent) return false;
      const cs = s.parent.child_attachment_s;
      return reversed ? cs > 0.5 : cs < 0.5;
    })();
    const headIn = median(w.slice(2, 6)) / body;
    let qi: '藏' | '露' | '顺';
    if (parentAtStart) qi = '露';
    else if (!reversed) qi = ({ round: '藏', hooked: '藏', pointed: '露', blunt: '顺' } as Record<string, '藏' | '露' | '顺'>)[s.head.shape_class] ?? '顺';
    else qi = headIn < 0.85 ? '露' : headIn > 1.25 ? '藏' : '顺';
    // 收: does another stroke go on from this one's end (a 折), is the end free and thinning
    const endP = pts[63];
    const onward = fig.strokes.some((o) => o.id !== s.id && [o.centreline_mm[0], o.centreline_mm[63]].some((p) => Math.hypot(p[0] - endP[0], p[1] - endP[1]) < 2.5));
    const tailIn = median(prof.slice(57, 62)) / body;
    const shou: '出' | '顿' | '回' = onward ? '顿' : tailIn < 0.75 ? '出' : '回';
    const L = s.length_mm, speed = Math.round(60 + 40 * Math.min(1, Math.max(0, (L - 15) / 50)));
    // a 出 runs on a tenth past the woodblock's end: the hand lifts over the last ~18% of the path and the tip
    // leaves the paper before the end of it (V3: the visible 出 tails stopped at s ≈ 0.85–0.9, B5)
    if (shou === '出') {
      const a = path[path.length - 2], b = path[path.length - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = 0.1 * L;
      path.push([r3(b[0] + ((b[0] - a[0]) * e) / d), r3(b[1] + ((b[1] - a[1]) * e) / d)]);
    }
    const parent = s.parent?.stroke_id ?? null;
    console.log(
      `${name.padEnd(8)} ${s.id} ${reversed ? '↺' : '→'} L ${L.toFixed(1)} 宽 ${body.toFixed(2)} 头 ${s.head.shape_class}${parentAtStart ? '(母上)' : ''} ${headIn.toFixed(2)} → ${qi}  尾 ${tailIn.toFixed(2)}${onward ? ' 折' : ''} → ${shou}  ${speed} mm/s`,
    );
    return {
      id: s.id, parent, reversed, path, width: Array.from({ length: 33 }, (_, k) => r3(w[2 * k] ?? w[63])), qi, shou, speed,
      y02: {
        length: r3(L), maxWidth: r3(s.max_width_mm), head: s.head.shape_class, direction: s.direction_of_travel,
        // its width over its own maximum, as drawn (V3)
        profile: prof.map((v) => r3(v / s.max_width_mm)),
      },
    };
  });
  // paint parents before children
  const order: typeof strokes = [];
  const add = (st: (typeof strokes)[number]) => {
    if (order.includes(st)) return;
    const p = strokes.find((o) => o.id === st.parent);
    if (p) add(p);
    order.push(st);
  };
  strokes.forEach(add);
  return {
    name, way, leaf: fig.leaf, pxPerMm: fig.px_per_mm, cropPx: fig.crop_bbox_px, originPx: fig.coordinate_system.origin_px,
    strokes: order,
  };
});

const page = JSON.parse(readFileSync(join(dir, 'stats_p5.json'), 'utf8')).normalised_width_profile;
writeFileSync(out, JSON.stringify({
  source: 'Y02 (films/busuanzi-yongmei/assets/refs/measure/Y02), 《芥子园画传·二集·梅谱》NDL 本 p.5 起手式; tools/plum/y02.ts',
  figures,
  band: { s: page.s.map(r3), mean: page.mean.map(r3), p10: page.p10.map(r3), p90: page.p90.map(r3) },
}));
console.log(out);
