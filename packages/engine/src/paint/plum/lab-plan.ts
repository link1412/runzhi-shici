// The plum lab's shots as plans (画笔 B5; plum.md §9): what each shot paints, as data shared by the page
// (films/busuanzi-yongmei/src/labs/plum-lab.ts) and the tools that compile it ahead of time (tools/plum/compile.ts). The shot list
// (ids, durations) is fixed; what is in the shots may come from data loaded first (the woodblock's figures
// from Y02, packages/engine/assets/brush/plum-y02-p5.json; tools/plum/y02.ts writes it).
//
// Sheet mm, y up as the lab shows it.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { PlanStroke } from './plan';
import type { MoTone } from '../ink';
import { y02Shot, type Y02Data } from './y02-plan';
import { qishouShot } from './qishou';
import { flowerShot, dianhuaShot, shengzhiShot } from './flower-plan';

export interface ShotPlan {
  id: string;
  label: string;
  caption: string;
  /** the sim's sheet (mm) and the frame (centre, width, mm) */
  sheet: { x0: number; y0: number; w: number; h: number };
  view: { cx: number; cy: number; field: number };
  /** the sim's cell (mm; default 0.1) */
  cell?: number;
  strokes: PlanStroke[];
  /** labels on the sheet */
  names?: { at: [number, number]; text: string }[];
}

export interface LabData {
  y02?: Y02Data;
}

/** the shots: id, label, duration (s) — fixed, for the lab film's timeline */
export const PLUM_SHOT_LIST: { id: string; label: string; dur: number }[] = [
  { id: 'mo', label: '墨色', dur: 10 },
  { id: 'yin', label: '洇', dur: 9 },
  { id: 'miao-r', label: '描 · 右', dur: 9 },
  { id: 'miao-l', label: '描 · 左', dur: 9 },
  { id: 'sheng-a', label: '生 · 一', dur: 9 },
  { id: 'sheng-b', label: '生 · 二', dur: 9 },
  { id: 'sheng-c', label: '生 · 三', dur: 9 },
  { id: 'sheng-d', label: '生 · 四', dur: 9 },
  { id: 'quan', label: '圈花', dur: 11 },
  { id: 'dian', label: '点花', dur: 10 },
  { id: 'shengzhi', label: '生枝', dur: 13 },
];

const line = (x: number, y: number, len: number): [number, number][] => [[x, y], [x + len, y]];

/** 墨有四色, and water: a line of each in 白云 and in 叶筋 */
function moShot(): ShotPlan {
  const tones: MoTone[] = ['焦', '浓', '次', '淡', '水'];
  const strokes: PlanStroke[] = tones.flatMap((tone, k) => [
    { id: `mo-by-${k}`, part: '线', brush: 'baiyun', tone, hand: 'by', intent: { path: line(0, 20 - 10 * k, 40), width: 3, speed: 50, qi: '顺', shou: '提' } },
    { id: `mo-yj-${k}`, part: '线', brush: 'yejin', tone, hand: 'yj', intent: { path: line(50, 20 - 10 * k, 40), width: 0.5, speed: 40, qi: '顺', shou: '提' } },
  ]);
  return {
    id: 'mo', label: '墨色', caption: '墨有四色:焦 · 浓 · 次 · 淡,加水 —— 白云宽 3,叶筋宽 0.5(扫过的宽)',
    sheet: { x0: -8, y0: -30, w: 106, h: 60 }, view: { cx: 45, cy: 0, field: 110 }, strokes,
    names: tones.map((t, k) => ({ at: [-6, 20 - 10 * k + 2] as [number, number], text: t })),
  };
}

/** the bleed table's lines: per brush, wetness × width (rows) × speed (columns), 浓墨 */
export const YIN = {
  baiyun: { widths: [1.2, 2.5], speeds: [40, 80, 120] },
  yejin: { widths: [0.3, 0.6], speeds: [30, 60, 100] },
  wets: [0.2, 0.5, 0.8],
  len: 30,
};

/** where the bleed shot puts each line: its row's y and column's x (mm) */
export function yinLines() {
  const out: { id: string; brush: string; wet: number; width: number; speed: number; x: number; y: number }[] = [];
  let row = 0;
  for (const brush of ['baiyun', 'yejin'] as const)
    for (const wet of YIN.wets)
      for (const width of YIN[brush].widths) {
        YIN[brush].speeds.forEach((speed, c) => out.push({ id: `yin-${brush}-${wet}-${width}-${speed}`, brush, wet, width, speed, x: c * 40, y: 44 - 8 * row }));
        row++;
      }
  return out;
}

function yinShot(): ShotPlan {
  const strokes: PlanStroke[] = yinLines().map((l) => ({
    id: l.id, part: '线', brush: l.brush, tone: '浓', sat: l.wet, hand: `${l.brush}-${l.wet}-${l.width}`,
    intent: { path: line(l.x, l.y, YIN.len), width: l.width, speed: l.speed, qi: '顺', shou: '提' },
  }));
  return {
    id: 'yin', label: '洇', caption: '洇:浓墨直线 —— 白云、叶筋 × 湿 0.2 / 0.5 / 0.8 × 两种宽 × 三种速度;看到的宽减扫过的宽',
    sheet: { x0: -6, y0: -52, w: 122, h: 104 }, view: { cx: 55, cy: -2, field: 124 }, strokes,
  };
}

export function labShots(data: LabData): ShotPlan[] {
  const empty = (id: string, label: string): ShotPlan => ({
    id, label, caption: '(没有数据)', sheet: { x0: 0, y0: 0, w: 20, h: 20 }, view: { cx: 10, cy: 10, field: 20 }, strokes: [],
  });
  const plans: ShotPlan[] = [
    moShot(),
    yinShot(),
    data.y02 ? y02Shot(data.y02, 'right') : empty('miao-r', '描 · 右'),
    data.y02 ? y02Shot(data.y02, 'left') : empty('miao-l', '描 · 左'),
    ...[0, 1, 2, 3].map((k) => qishouShot(k)),
    flowerShot(),
    dianhuaShot(),
    shengzhiShot(),
  ];
  for (const [i, s] of PLUM_SHOT_LIST.entries())
    if (plans[i].id !== s.id) throw new Error(`plum lab: shot ${i} is ${plans[i].id}, the list says ${s.id}`);
  return plans;
}
