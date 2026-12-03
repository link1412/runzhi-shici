// A plum painter's plan (画梅 plum.md §2): strokes as data — what each depicts, which brush and ink, and the
// intent (brush/stroke.ts) in a form that can be written to JSON (widths and speeds sampled along the stroke
// instead of functions). The tools compile a plan ahead of time (tools/plum/compile.ts →
// packages/engine/assets/brush/strokes-plum.json, keyed by intentKey); the lab paints it (films/busuanzi-yongmei/src/labs/plum-lab.ts).
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { StrokeIntent } from '../../brush/stroke';
import type { Bleed } from '../../brush/bleed';
import { MO, type MoTone } from '../ink';

/** an intent as JSON: widths and speeds either one number or samples evenly spaced over s ∈ [0, 1] */
export interface IntentJson {
  path: [number, number][];
  width: number | number[];
  feng?: '中' | '侧' | number;
  qi?: '藏' | '露' | '顺';
  shou?: '出' | '回' | '顿' | '提';
  speed: number | number[];
  /** scales the time of 起 and 收's moves (StrokeIntent.tempo) */
  tempo?: number;
}

export type Part = '干' | '枝' | '梢' | '节' | '皴' | '苔' | '瓣' | '心' | '鬚' | '英' | '蒂' | '蕾' | '点瓣' | '线';

export interface PlanStroke {
  /** unique within the lab; the key of its compiled press in packages/engine/assets/brush/strokes-plum.json */
  id: string;
  part: Part;
  /** brush preset (brush.ts BRUSHES) */
  brush: string;
  tone: MoTone;
  /** the brush's saturation as loaded, and the wetness compiled for (default: its ink's) */
  sat?: number;
  intent: IntentJson;
  /** the width asked for is the visible width: the bleed (brush/bleed.ts) is taken off (plum.md §5.2) */
  visible?: boolean;
  /** which hand paints it: strokes of one hand go one after another on one brush (default: the brush id) */
  hand?: string;
  /** dipped afresh before it (default true); false: on with what the last stroke left (一蘸多笔) */
  dip?: boolean;
  /** the pause before it, s (default 0.15: 心欲缓而手欲速) */
  gap?: number;
  /** not before this time into the shot, s (a hand that waits for another: 点花's stamens for its dabs) */
  after?: number;
  /** what the brush is dipped in, when not its tone's ink (定妆's 蛤粉 level: the white as its coarse part, the 墨
   *  drawn over it as its fine; frame/plan.ts Pigment) */
  ink?: { inkC: number; inkF: number };
}

/** samples evenly spaced over [0, 1], read linearly */
export function sampled(a: number[]): (s: number) => number {
  if (a.length === 1) return () => a[0];
  const n = a.length - 1;
  return (s) => {
    const x = Math.min(Math.max(s, 0), 1) * n, i = Math.min(n - 1, Math.floor(x)), f = x - i;
    return a[i] * (1 - f) + a[i + 1] * f;
  };
}

const field = (v: number | number[]) => (typeof v === 'number' ? v : sampled(v));

export function toIntent(j: IntentJson): StrokeIntent {
  return { path: j.path, width: field(j.width), feng: j.feng, qi: j.qi, shou: j.shou, speed: field(j.speed), ...(j.tempo === undefined ? {} : { tempo: j.tempo }) };
}

/** the wetness a stroke is loaded with and compiled for: its ink's */
export function wetOf(p: PlanStroke) {
  return p.sat ?? MO[p.tone].sat;
}

/** the bleed each side along the stroke for a visible width (undefined when the width is the swept one) */
export function bleedOf(p: PlanStroke, table: Bleed | undefined): ((s: number) => number) | undefined {
  if (!p.visible || !table) return undefined;
  const w = field(p.intent.width), v = field(p.intent.speed), wet = wetOf(p);
  const at = (f: number | ((s: number) => number), s: number) => (typeof f === 'number' ? f : f(s));
  return (s) => table.forVisible(wet, at(v, s), at(w, s));
}

/** the length of a polyline (mm) */
export function polyLength(path: [number, number][]) {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return L;
}
