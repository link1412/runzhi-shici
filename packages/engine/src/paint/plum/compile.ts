// A plan's strokes compiled (画笔 B5): the intent with its bleed taken off, for its brush and wetness, keyed
// as brush/stroke.ts intentKey has it, so a press compiled ahead of time (tools/plum/compile.ts →
// packages/engine/assets/brush/strokes-plum.json) is reused while it still matches.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { BRUSHES } from '../../brush/brush';
import type { Bleed } from '../../brush/bleed';
import type { BrushCalib } from '../../brush/calib';
import { compileStroke, intentKey, type CompiledStroke } from '../../brush/stroke';
import { bleedOf, toIntent, wetOf, type PlanStroke } from './plan';

/** what is kept of a compile: its key, the corrected press and shift, how long the hand takes, how it came out */
export interface Kept {
  key: string;
  press: number[];
  shift: number[];
  T: number;
  report: { err: number; worst: number; drift: number; at: number[]; want: (number | null)[]; got: (number | null)[] } | null;
}

export interface Tables {
  calib: Record<string, BrushCalib>;
  bleed: Record<string, Bleed>;
}

export function keyOf(p: PlanStroke, t: Tables) {
  const spec = BRUSHES[p.brush], calib = t.calib[p.brush];
  return intentKey(toIntent(p.intent), spec, calib, wetOf(p), bleedOf(p, t.bleed[p.brush]));
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Compile a planned stroke: from what was kept if it still matches (no tuft runs), else afresh with
 *  `iterations` corrections. */
export function compilePlan(p: PlanStroke, t: Tables, kept?: Kept, iterations = 4): { c: CompiledStroke; kept: Kept; fresh: boolean } {
  const spec = BRUSHES[p.brush], calib = t.calib[p.brush];
  if (!spec || !calib) throw new Error(`plum: no brush or calibration for ${p.brush}`);
  const intent = toIntent(p.intent), wet = wetOf(p), bleed = bleedOf(p, t.bleed[p.brush]);
  const key = intentKey(intent, spec, calib, wet, bleed);
  if (kept && kept.key === key) {
    const c = compileStroke(intent, spec, calib, { wet, bleed, press: kept.press, shift: kept.shift, iterations: 0, check: false });
    return { c, kept, fresh: false };
  }
  const c = compileStroke(intent, spec, calib, { wet, bleed, iterations });
  const r = c.report!;
  const opt = (a: number[]) => a.map((g) => (Number.isNaN(g) ? null : r4(g)));
  const k: Kept = {
    key, press: c.press.map(r4), shift: c.shift.map(r4), T: c.T,
    report: { err: r4(r.err), worst: r4(r.worst), drift: r4(r.drift), at: r.at, want: opt(r.want), got: opt(r.got) },
  };
  return { c, kept: k, fresh: true };
}
