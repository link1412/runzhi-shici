// 试染: the wash brush tried on the frame's sheet before a painting leans on it (定妆, films/busuanzi-yongmei/docs/paint/frames.md). A far
// range painted wet into wet — clear water first below its ridge, then 淡墨 along the ridge, bleeding down into
// the water and the mist — the fall left as a thread of dry paper; a nearer hill in 次墨; strokes of the broad
// brush — reflections, a graded one, a dry one (擦) — and a bloom: clear water, then ink let go into it.

import { MO } from '@runzhi/engine/paint/ink';
import type { FramePlan, WashPlan } from '@runzhi/engine/paint/frame/plan';
import { polygonSdf, region, swath, vnoise, type Grid, type V2 } from '@runzhi/engine/paint/frame/swath';

const SHEET = { w: 480, h: 270 };

/** a ridge over [x0, x1]: its line (peaks and saddles from noise), base at y0 */
export function ridge(x0: number, x1: number, y0: number, top: number, seed: number, rough = 1): V2[] {
  const pts: V2[] = [];
  const n = Math.ceil((x1 - x0) / 1.5);
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, u = i / n;
    // a range swells to its peaks and falls away at its ends
    const env = Math.sin(Math.PI * Math.min(Math.max(u * 1.05 - 0.025, 0), 1)) ** 0.7;
    const h = top * env * (0.35 + 0.5 * vnoise(x / 45, 0.5, seed) + 0.22 * rough * vnoise(x / 13, 2.5, seed) + 0.07 * rough * vnoise(x / 4, 4.5, seed));
    pts.push([x, y0 + h]);
  }
  return pts;
}

/** the shape under a ridge line, down to y0 − 2 (a closed polygon) */
export const under = (line: V2[], y0: number, drop = 0): V2[] => [...line.map(([x, y]): V2 => [x, y - drop]), [line[line.length - 1][0], y0 - 2], [line[0][0], y0 - 2]];

/** distance (mm) per cell to a polyline */
export function lineDist(g: Grid, pts: V2[]): Float32Array {
  const out = new Float32Array(g.W * g.H).fill(1e9);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12, r = 30;
    const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - g.x0) / g.cell)), cx1 = Math.min(g.W - 1, Math.ceil((Math.max(ax, bx) + r - g.x0) / g.cell));
    const cy0 = Math.max(0, Math.floor((Math.min(ay, by) - r - g.y0) / g.cell)), cy1 = Math.min(g.H - 1, Math.ceil((Math.max(ay, by) + r - g.y0) / g.cell));
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = g.x0 + (cx + 0.5) * g.cell, py = g.y0 + (cy + 0.5) * g.cell;
        const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1);
        const d = Math.hypot(px - ax - dx * u, py - ay - dy * u), k = cy * g.W + cx;
        if (d < out[k]) out[k] = d;
      }
  }
  return out;
}

/** keep a pass off where `dist` is under `w` (mm): the brush went round it */
export function keepOff(m: Float32Array, dist: Float32Array, w: number) {
  for (let k = 0; k < dist.length; k++) if (dist[k] < w) m[4 * k] = 0;
}

const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
const FALL: V2[] = [[318, 230], [316, 160], [319, 96]];

export function testPlan(): FramePlan {
  const line = ridge(20, 470, 95, 120, 7);
  const far: WashPlan[] = [
    {
      // clear water below the ridge, left of the fall and right of it (the brush goes round the thread)
      id: 'far-water', t0: 0.3,
      lay: (m, g) => {
        const t = region(m, g, {
          sdf: polygonSdf(g, under(line, 95, 9)), feather: 2, rag: 2, ragScale: 7,
          sat: () => 0.8, ink: () => [0, 0], dir: 4, width: 40, speed: 500, t0: 0.3, gap: 0.1,
        });
        keepOff(m, lineDist(g, FALL), 1.2);
        return t;
      },
    },
    {
      // along the ridge, three strokes of 淡墨 let go into the wet below it: darkest on the ridge
      id: 'far-ridge', t0: 3, pour: true, dur: 0.5,
      lay: (m, g) => {
        let t = 3;
        [[2, 9, 1.3], [9, 13, 0.9], [17, 16, 0.6]].forEach(([drop, w, k], i) => {
          const path = line.filter((_, j) => j % 3 === 0).map(([x, y]): V2 => [x, y - drop - w / 2 + 1]);
          t = swath(m, g, { path, width: (s) => w * (0.8 + 0.4 * Math.sin(Math.PI * s)), sat: 0.55, ink: ink('淡', k), t0: t, speed: 380, soft: 0.1, rag: 0.15, seed: 60 + i });
        });
        keepOff(m, lineDist(g, FALL), 1.2);
        return t;
      },
    },
  ];
  const hill = ridge(-10, 230, 40, 70, 11, 1.4);
  const mid: WashPlan[] = [
    {
      id: 'hill', t0: 0.3,
      lay: (m, g) =>
        region(m, g, {
          sdf: polygonSdf(g, under(hill, 40)), feather: 0.6, rag: 1.2, ragScale: 5,
          sat: (x, y) => 0.95 * Math.min(Math.max((y - 38) / 30, 0.15), 1) ** 0.7,
          ink: (x, y) => ink('次', 0.5 + 0.6 * Math.min(Math.max((y - 50) / 40, 0), 1)),
          dir: -12, width: 26, speed: 420, t0: 0.3, gap: 0.1,
        }),
    },
    {
      id: 'strokes', t0: 0.5,
      lay: (m, g) => {
        let t = 0.5;
        // reflections: short wet horizontal strokes, broken, wider in the middle
        for (let i = 0; i < 9; i++) {
          const y = 32 - i * 2.6, x = 300 + 9 * Math.sin(i * 1.7), l = 40 - 3.5 * i;
          t = swath(m, g, { path: [[x - l / 2, y], [x + l / 2, y + 0.4]], width: (s) => 1.2 + 1.4 * Math.sin(Math.PI * s), sat: 0.9, ink: ink('淡', 1.4), t0: t, speed: 160, soft: 0.1, rag: 0.35, dry: 0.15, seed: 20 + i });
        }
        // graded: 浓 at the start, thinning to 淡
        t = swath(m, g, { path: Array.from({ length: 30 }, (_, i): V2 => [250 + i * 5, 70 + 6 * Math.sin(i / 5)]), width: 9, sat: 0.9, ink: (s) => ink('浓', Math.exp(-3 * s)), t0: t, speed: 160, soft: 0.08, seed: 31 });
        // dry: a 擦 across, the hair streaking it more as it runs out
        t = swath(m, g, { path: Array.from({ length: 30 }, (_, i): V2 => [250 + i * 5, 52 - 4 * Math.sin(i / 4)]), width: 12, sat: 0.55, ink: ink('浓'), t0: t, speed: 260, soft: 0.06, dry: (s) => 0.25 + 0.5 * s, seed: 41 });
        return t;
      },
    },
    // the bloom: clear water, then 次墨 let go into it while it is wet
    { id: 'bloom-water', t0: 2, lay: (m, g) => swath(m, g, { path: [[400, 40], [455, 52]], width: 22, sat: 1.0, ink: [0, 0], t0: 2, speed: 120, soft: 0.1, seed: 51 }) },
    { id: 'bloom-ink', t0: 3.2, pour: true, dur: 0.8, lay: (m, g) => swath(m, g, { path: [[418, 45], [432, 48]], width: 5, sat: 1.6, ink: ink('浓', 1), t0: 3.2, speed: 30, soft: 0.3, seed: 52 }) },
  ];
  return {
    id: 'shiran', label: '试染', caption: '远山:先铺清水,再沿山脊下淡墨,洇入水与雾,留一线瀑布;近丘次墨;宽笔:倒影、浓淡、擦;清水里点墨',
    sheet: SHEET, dur: 30,
    levels: [
      { id: 'mid', box: { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h }, cell: 0.25, start: 0, strokes: [], washes: mid },
      { id: 'far', box: { x0: 0, y0: 0, w: SHEET.w, h: SHEET.h }, cell: 0.4, start: 0, strokes: [], washes: far },
    ],
  };
}
