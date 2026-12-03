// The stroke compiler's strokes for the brush-ink lab (画笔 B4; ?lab=brushink, shots 宽度 and 起收): intents
// only, no page, so tools/brush/compile.ts can compile them ahead of time (--write) into
// packages/engine/assets/brush/strokes-lab.json, which the lab loads. Sheet mm, y up as the lab shows it.

import type { StrokeIntent } from '@runzhi/engine/brush/stroke';

export interface LabIntent {
  id: string;
  /** what it is called on the sheet */
  name: string;
  intent: StrokeIntent;
}

/** the hair's wetness they are compiled for, and the brush they are drawn with is set to (Stroke.load.sat) */
export const B4_WET = 0.5;

const line = (x: number, y: number, len: number): [number, number][] => [[x, y], [x + len, y]];

/** 给宽度画出宽度: widths asked for, 中锋 and 侧锋, steady and changing */
export const B4_WIDTH: LabIntent[] = [
  { id: 'w2', name: '中锋 宽 2', intent: { path: line(0, 24, 50), width: 2, speed: 40 } },
  { id: 'w4', name: '中锋 宽 4', intent: { path: line(0, 12, 50), width: 4, speed: 40 } },
  { id: 'w7', name: '中锋 宽 7', intent: { path: line(0, -2, 50), width: 7, speed: 40 } },
  { id: 'w6h', name: '半侧 宽 6', intent: { path: line(0, -20, 50), width: 6, feng: Math.PI / 4, speed: 40 } },
  {
    id: 'ws', name: 'S 形 宽 2→7→2',
    intent: { path: [[80, 16], [100, 24], [120, 8], [140, 16]], width: (s) => 2 + 5 * Math.sin(Math.PI * s), speed: 50, qi: '露', shou: '出' },
  },
  { id: 'w12c', name: '侧锋 宽 12', intent: { path: line(80, -14, 55), width: 12, feng: '侧', speed: 40 } },
];

/** 起与收: how a stroke comes in and goes out */
export const B4_ENDS: LabIntent[] = [
  { id: 'cang', name: '藏锋 · 回锋', intent: { path: line(5, 14, 55), width: 6, speed: 30, qi: '藏', shou: '回' } },
  { id: 'shu', name: '顺入 · 鼠尾', intent: { path: line(90, 14, 55), width: (s) => 7 - 6 * s, speed: 60, qi: '顺', shou: '出' } },
  { id: 'dun', name: '顺入 · 顿', intent: { path: line(5, -14, 55), width: 4, speed: 40, qi: '顺', shou: '顿' } },
  { id: 'lu', name: '露锋 · 提', intent: { path: line(90, -14, 55), width: 5, speed: 50, qi: '露', shou: '提' } },
];

export const B4_INTENTS = [...B4_WIDTH, ...B4_ENDS];
