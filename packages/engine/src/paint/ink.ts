// The painter's inks (画梅 plum.md §5.6): 墨有四色 —— "一曰焦做蒂點鬚,二曰淡梢枝椒眼,三曰次寫花作蕊,四曰水乾心作地"
// (松斋梅谱) —— and clear water. Each is what the brush is dipped in: ink per unit water, coarse (soot) and
// fine (glue and the finest soot), as the ink sim's drops have it (brush/deposit.ts Ink), and how full of water
// the brush goes down (its saturation, 0 … 1; also the wetness the stroke compiler solves the hair for).
//
// Provisional (画笔 B5): the renderer compresses ink tones (KM spreads the ink through the paper's whole
// thickness; a coarse ink of 0.13 reads about as dark as 0.5, B3), so these are spaced for what can be told
// apart now, not for what the inks are. Retune once ink depth reaches the renderer (brush DESIGN §13); the
// values the lab showed apart, and what each tone looks like, are in films/busuanzi-yongmei/docs/brush/B5-LOG.md.

import type { BrushLoad, Ink } from '../brush/deposit';

export type MoTone = '焦' | '浓' | '次' | '淡' | '水';

export interface Mo extends BrushLoad {
  name: MoTone;
  /** what it paints (松斋) */
  use: string;
}

export const MO: Record<MoTone, Mo> = {
  /** 焦: ink ground thick and left to stand — the darkest, a dry, glossy black; 蒂, 鬚, 英, 苔 */
  焦: { name: '焦', use: '蒂、点鬚、英、苔', inkC: 2.0, inkF: 0.3, sat: 0.4 },
  /** 浓: dark; old wood, branches */
  浓: { name: '浓', use: '老干、枝', inkC: 1.0, inkF: 0.15, sat: 0.5 },
  /** 次: the middle tone; the flower's outline and its heart */
  次: { name: '次', use: '圈花、心', inkC: 0.3, inkF: 0.06, sat: 0.5 },
  /** 淡: light; young shoots, 椒眼, boneless petals */
  淡: { name: '淡', use: '梢、椒眼、点花', inkC: 0.08, inkF: 0.03, sat: 0.6 },
  /** 水: barely ink — a wash for the ground */
  水: { name: '水', use: '乾心作地', inkC: 0.015, inkF: 0.008, sat: 0.7 },
};

/** the ink alone (for a Dip) */
export function inkOf(t: MoTone): Ink {
  const m = MO[t];
  return { inkC: m.inkC, inkF: m.inkF };
}

/** the brush set to a tone (Stroke.load) */
export function loadOf(t: MoTone, sat?: number): BrushLoad {
  const m = MO[t];
  return { inkC: m.inkC, inkF: m.inkF, sat: sat ?? m.sat };
}
