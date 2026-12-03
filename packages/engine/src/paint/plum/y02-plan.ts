// 描 (画笔 B5; plum.md §9): the seven twig primers of 《芥子园画传·梅谱》p.5 (起手式), traced from Y02's
// measurements of the woodblock (tools/plum/y02.ts → packages/engine/assets/brush/plum-y02-p5.json), painted at the page's
// scale: 白云, 浓墨, the widths as the woodblock shows them (visible: the bleed is taken off). One hand a
// figure, its strokes parent first, a fresh dip each (描 compares shapes, not how a brush runs dry).
//
// Sheet mm: each leaf's frame has its top-right corner at (0, 0), x right, y up (Y02's x left, y down,
// turned).

import type { ShotPlan } from './lab-plan';
import type { IntentJson, PlanStroke } from './plan';

export interface Y02Stroke {
  id: string;
  parent: string | null;
  reversed: boolean;
  path: [number, number][];
  width: number[];
  qi: IntentJson['qi'];
  shou: IntentJson['shou'];
  speed: number;
  y02: { length: number; maxWidth: number; head: string; direction: string; profile: number[] };
}

export interface Y02Figure {
  name: string;
  way: '上發' | '下垂' | '左橫' | '右橫';
  leaf: 'left' | 'right';
  pxPerMm: number;
  /** the figure's box on the scan (px: x0, y0, x1, y1), and the leaf frame's top right there */
  cropPx: number[];
  originPx: [number, number];
  strokes: Y02Stroke[];
}

export interface Y02Data {
  source: string;
  figures: Y02Figure[];
  /** p.5's normalised width profile: mean and 10–90% band over s (V3) */
  band: { s: number[]; mean: number[]; p10: number[]; p90: number[] };
}

/** the sheet each leaf's figures need (mm, frame top right at 0, 0) */
const SHEETS = {
  right: { x0: -106, y0: -160, w: 94, h: 150 },
  left: { x0: -118, y0: -170, w: 120, h: 162 },
};

/** the brush's water (a little drier than 浓's own: twig lines are crisp, B5) and how quick the hand is at
 *  the ends (a lingering 回 or 顿 leaves a pool that bleeds into a fuzzy ball) */
export const MIAO_SAT = 0.4;
export const MIAO_TEMPO = 0.5;

export function y02Strokes(fig: Y02Figure): PlanStroke[] {
  return fig.strokes.map((s) => ({
    id: `miao-${fig.name}-${s.id}`, part: '枝', brush: 'baiyun', tone: '浓', sat: MIAO_SAT, visible: true, hand: fig.name,
    intent: { path: s.path, width: s.width, qi: s.qi, shou: s.shou, speed: s.speed, tempo: MIAO_TEMPO },
  }));
}

export function y02Shot(d: Y02Data, leaf: 'right' | 'left'): ShotPlan {
  const figs = d.figures.filter((f) => f.leaf === leaf);
  const sheet = SHEETS[leaf];
  return {
    id: leaf === 'right' ? 'miao-r' : 'miao-l',
    label: leaf === 'right' ? '描 · 右' : '描 · 左',
    caption: `芥子园梅谱 p.5 起手式(${leaf === 'right' ? '右半叶' : '左半叶'}):${figs.map((f) => f.name).join(' · ')} —— 由 Y02 的量测描出,白云浓墨,按页面比例`,
    sheet, view: { cx: sheet.x0 + sheet.w / 2, cy: sheet.y0 + sheet.h / 2, field: sheet.w + 6 },
    strokes: figs.flatMap(y02Strokes),
  };
}
