// 云 (the film's storm, films/busuanzi-yongmei/docs/shots/v5.md §3, §5): two banks of cloud on the cards before the cliff, which the camera
// rises through with the snow — long wisps of 淡墨 run into one wet band, so their edges go soft in the wet and no
// tide line forms inside it (a bank of separate wet wisps dries into hard-edged blots); the white between them left.
// The snow shows only against them and the night sky (以墨衬雪). Each bank is a level of one sheet, laid out as the
// cliff's (the 百丈冰 sheet's mm, as REF sees it), wider than it: the cards lie nearer than the cliff, and the camera
// moves. Where a bank is thick it hides the cliff behind it (its card's body: wisps()), so the cliff shows in its gaps.
// The camera rises from the bridge at the cliff's foot (lower right on the sheet) and draws back until the frame is
// the whole sheet: the banks lie low, where it looks on the way.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import { MO } from '@runzhi/engine/paint/ink';
import type { Box, FramePlan, LevelPlan } from '@runzhi/engine/paint/frame/plan';
import { fbm, field, type V2 } from '@runzhi/engine/paint/frame/swath';

/** the banks' sheet (mm) */
export const YUN_BOX: Box = { x0: -120, y0: -20, w: 560, h: 220 };

const ink = (t: keyof typeof MO, k = 1): V2 => [MO[t].inkC * k, MO[t].inkF * k];
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** the two banks: the near one (before the bridge's sheet's card) and the far one, the heights they lie between (mm) */
export const BANKS: Record<'yunA' | 'yunB', { seed: number; y: [number, number] }> = {
  yunA: { seed: 701, y: [-12, 96] },
  yunB: { seed: 711, y: [4, 118] },
};

/** how thick a bank's cloud is at a point (0 … 1): streaks long across and broad, rising a little to the right, in
 *  clumps with gaps between, thinning softly at their edges (where a bank is thin the cliff shows through it, as a
 *  mountain's ink fades into a band of cloud — never cut) */
export function wisps(id: 'yunA' | 'yunB') {
  const { seed, y: [y0, y1] } = BANKS[id];
  return (x: number, y: number) =>
    smooth(0.36, 0.8, fbm(x / 80 + y / 240, (y - 0.08 * x) / 15, seed, 4)) * (0.55 + 0.45 * fbm(x / 26, y / 14, seed + 1, 3))
    * smooth(0.25, 0.6, fbm(x / 150, y / 70, seed + 5, 2)) * smooth(y0, y0 + 20, y) * smooth(y1, y1 - 20, y);
}

export function yunPlan(): FramePlan {
  const levels: LevelPlan[] = (Object.keys(BANKS) as ('yunA' | 'yunB')[]).map((id) => {
    const { seed, y: [y0, y1] } = BANKS[id], w = wisps(id);
    return {
      id, box: YUN_BOX, cell: 0.5, start: 0, strokes: [], dry: { start: 3, ramp: 2 }, end: 7,
      washes: [{
        id, t0: 0.3,
        lay: (m, g) =>
          field(m, g, {
            // one wet band, its water fading out softly above and below; the wisps in its ink alone
            sat: (x, y) => 0.6 * smooth(y0 - 10, y0 + 22, y + 6 * (fbm(x / 40, 1.5, seed + 2, 2) - 0.5)) * smooth(y1 + 10, y1 - 22, y + 6 * (fbm(x / 40, 2.5, seed + 3, 2) - 0.5)),
            ink: (x, y) => ink('水', (0.25 + 6.5 * w(x, y)) * (0.85 + 0.3 * fbm(x / 14, y / 9, seed + 4, 3))),
            t: (x) => 0.3 + (x - YUN_BOX.x0) / 300,
          }),
      }],
    };
  });
  return { id: 'yun', label: '云', caption: '风雪里的云:两层淡墨的云絮,渗在一条湿带里,边虚,无水痕;云间留白(第三版:云絮宽、边软)', sheet: { w: YUN_BOX.w, h: YUN_BOX.h }, dur: 8, levels };
}
