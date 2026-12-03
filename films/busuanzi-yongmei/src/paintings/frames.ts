// The style frames, in the lab's order (?lab=frame; 定妆, films/busuanzi-yongmei/docs/paint/frames.md).

import { bingyaPlan } from './bingya';
import { brushTestPlan } from './brush-test';
import { duanqiaoPlan } from './duanqiao';
import { MOON_DAWN, MOON_NIGHT, moonPlan } from './moon';
import type { FramePlan } from '@runzhi/engine/paint/frame/plan';
import { tanfenPlan } from './tanfen';
import { testPlan } from './test-plan';
import { yameiPlan } from './yamei';

export const FRAMES: (() => FramePlan)[] = [
  testPlan, () => duanqiaoPlan('dry'), brushTestPlan, () => bingyaPlan(), () => duanqiaoPlan('wet'), () => yameiPlan(), () => bingyaPlan('dusk'),
  // the moon seen close (moon.ts; films/busuanzi-yongmei/docs/paint/moon.md): night, night with the maria, dawn, dawn with the maria
  () => moonPlan({ levels: MOON_NIGHT, id: 'moon-night', label: '月·夜' }),
  () => moonPlan({ levels: ['yue', ...MOON_NIGHT], id: 'moon-night-yue', label: '月·夜(月面淡墨)' }),
  () => moonPlan({ levels: MOON_DAWN, id: 'moon-dawn', label: '月·曙' }),
  () => moonPlan({ levels: ['yue', ...MOON_DAWN], id: 'moon-dawn-yue', label: '月·曙(月面淡墨)' }),
  // the flights layer's atlas (tanfen.ts; films/busuanzi-yongmei/docs/paint/flights.md)
  tanfenPlan,
];
