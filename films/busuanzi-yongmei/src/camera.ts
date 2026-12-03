// The one-take camera of 卜算子·咏梅 (DESIGN §2.1) as framings of the hanging scroll: x across it (0 = the
// waterfall), y down the cliff (0 = its top, where the plum grows; 1 = its foot, the broken bridge), h the
// height of the view in cliff heights (h = 0.016 is the ~80× push onto the plum).
//
// A move eases from the framing the previous move left to its own. Zoom runs in log space, and a move with
// a target keeps that point gliding linearly across the screen while the zoom runs: a 100× push onto the
// plum, or the pull back from it, reads as one steady motion instead of a lurch at either end.

import { ease, type Ease } from '@runzhi/engine/core/curves';

export interface Framing {
  x: number;
  y: number;
  h: number;
}

export interface Move {
  t0: number;
  t1: number;
  to: Framing;
  /** the point kept gliding smoothly across the screen through the move (the push's subject) */
  target?: { x: number; y: number };
  ease: Ease;
}

/** The plum on the cliff top (the middle of its flowers), the broken bridge and Lu You's plum at the foot. */
export const PLUM = { x: 0.0105, y: -0.002 };
export const BRIDGE = { x: -0.15, y: 0.955 };
/** the hanging composition of 百丈冰 and 丛中笑 (the same framing, first and last) */
export const WIDE: Framing = { x: 0, y: 0.4, h: 1.32 };

export function cameraPath(c: (ref: string, off?: number) => number): (t: number) => Framing {
  const start: Framing = { ...BRIDGE, h: 0.16 };
  const moves: Move[] = [
    // 读陆游咏梅词: low, close, sinking a little with the falling petals
    { t0: c('读', -0.4), t1: c('反!'), to: { x: BRIDGE.x, y: BRIDGE.y + 0.02, h: 0.15 }, ease: ease.inOutSine },
    // 反: the sinking stops and turns (candidate 1 of DESIGN §3)
    { t0: c('反!'), t1: c('风', -0.3), to: { x: BRIDGE.x, y: BRIDGE.y + 0.005, h: 0.15 }, ease: ease.inOutSine },
    // 风雨送春归 · 飞雪迎春到: with the wind, back and up the stream to the whole cliff; still on 百
    { t0: c('风', -0.3), t1: c('百'), to: WIDE, ease: ease.inOutSine },
    // 犹: the push, ~80×, onto the dot on the top that becomes the plum (arrives by 枝)
    { t0: c('犹!'), t1: c('枝!'), to: { ...PLUM, h: 0.016 }, target: PLUM, ease: ease.inOutCubic },
    // 待到: the push run backwards, to the same hanging framing
    { t0: c('待'), t1: c('烂'), to: WIDE, target: PLUM, ease: ease.inOutCubic },
  ];

  return framingPath(start, moves);
}

/** the framing at t along a list of moves from `start` (any units, so long as x, y and h share them: the painted
 *  film's are the scroll's mm, painted.ts) */
export function framingPath(start: Framing, moves: Move[]): (t: number) => Framing {
  return (t: number): Framing => {
    let from = start;
    for (const m of moves) {
      if (t < m.t0) return from;
      const u = m.ease(Math.min(1, (t - m.t0) / (m.t1 - m.t0)));
      const h = Math.exp(Math.log(from.h) + (Math.log(m.to.h) - Math.log(from.h)) * u);
      let x: number, y: number;
      if (m.target) {
        // the target's screen position (in view heights from the centre) glides linearly
        const g = (tg: number, a: number, b: number) => {
          const s0 = (tg - a) / from.h, s1 = (tg - b) / m.to.h;
          return tg - (s0 + (s1 - s0) * u) * h;
        };
        x = g(m.target.x, from.x, m.to.x);
        y = g(m.target.y, from.y, m.to.y);
      } else {
        x = from.x + (m.to.x - from.x) * u;
        y = from.y + (m.to.y - from.y) * u;
      }
      if (t < m.t1) return { x, y, h };
      from = m.to;
    }
    return from;
  };
}
