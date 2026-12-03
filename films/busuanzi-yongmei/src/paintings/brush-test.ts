// 笔试: the brush's 九宫格 again (?lab=brushink's grid), at the cells the paintings are simulated at (定妆,
// films/busuanzi-yongmei/docs/paint/frames.md) — the brush lab's was 0.1 mm; the tree is painted at 0.15. The same strokes on two
// halves of the sheet: left at 0.15 mm, right at 0.1. Rows, top to bottom: 侧锋 9 mm wide (the trunk's) in 次 at
// three wetnesses, the same in 浓, then 中锋 4.5 mm (a limb's) in 次 and 浓 at two; columns: 70, 140, 240 mm/s.

import type { MoTone } from '@runzhi/engine/paint/ink';
import type { PlanStroke } from '@runzhi/engine/paint/plum/plan';
import type { FramePlan } from '@runzhi/engine/paint/frame/plan';

const ROWS: { tone: MoTone; sat: number; ce: boolean }[] = [
  { tone: '次', sat: 0.22, ce: true },
  { tone: '次', sat: 0.28, ce: true },
  { tone: '次', sat: 0.34, ce: true },
  { tone: '浓', sat: 0.22, ce: true },
  { tone: '浓', sat: 0.28, ce: true },
  { tone: '浓', sat: 0.34, ce: true },
  { tone: '次', sat: 0.28, ce: false },
  { tone: '次', sat: 0.36, ce: false },
  { tone: '浓', sat: 0.28, ce: false },
  { tone: '浓', sat: 0.36, ce: false },
];
const SPEEDS = [70, 140, 240];

function strokes(x0: number, tag: string): PlanStroke[] {
  const out: PlanStroke[] = [];
  ROWS.forEach((r, i) => {
    const y = 168 - 15.5 * i;
    SPEEDS.forEach((v, j) => {
      const k = i * SPEEDS.length + j, a = x0 + 8 + 50 * j;
      out.push({
        id: `bt${tag}-${k}`, part: r.ce ? '干' : '枝', brush: 'baiyun', tone: r.tone, sat: r.sat, visible: true, hand: `t${k % 15}`, gap: 0.3,
        intent: {
          path: [[a, y], [a + 12, y + 0.4], [a + 24, y - 0.3], [a + 36, y]],
          width: r.ce ? [7, 9, 9, 8.5, 6] : [4, 4.5, 4.5, 4.2, 3.5], feng: r.ce ? 1.2 : 0, qi: '顺', shou: r.ce ? '出' : '提', speed: v, tempo: 0.5,
        },
      });
    });
  });
  return out;
}

export function brushTestPlan(): FramePlan {
  return {
    id: 'bishi', label: '笔试', caption: '白云在画的格子上:左 0.15 mm,右 0.1 mm;行:侧锋 9 mm 次 0.22/0.28/0.34、浓 同,中锋 4.5 mm 次 0.28/0.36、浓 同;列:70/140/240 mm/s',
    sheet: { w: 320, h: 180 }, dur: 14,
    levels: [
      { id: 'b10', box: { x0: 160, y0: 20, w: 160, h: 160 }, cell: 0.1, start: 0, strokes: strokes(160, 'a'), washes: [], settle: { wait: 1.5, ramp: 2, hold: 1 } },
      { id: 'b15', box: { x0: 0, y0: 20, w: 160, h: 160 }, cell: 0.15, start: 0, strokes: strokes(0, 'b'), washes: [], settle: { wait: 1.5, ramp: 2, hold: 1 } },
    ],
  };
}
