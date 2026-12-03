// A painting as the painter plans it (定妆, films/busuanzi-yongmei/docs/paint/frames.md): a sheet, painted in levels — each its own ink
// sim over part of the sheet at its own cell size (far washes coarse, the near tree fine), painted when the one
// before has dried, so their ink adds (积墨: a dry layer under a wet one stays where it is). A level holds brush
// strokes (packages/engine/src/paint/plum/plan.ts PlanStroke, through the brush and its deposit) and wash passes (swath.ts, the
// broad brush). Times are seconds of the level's own clock, from its start.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

import type { Drop } from '../../media/ink';
import type { PlanStroke } from '../plum/plan';
import type { Grid } from './swath';

export interface Box {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** a wash pass as planned: its map is laid on the level's grid (swath.ts), so it is made there */
export interface WashPlan {
  id: string;
  /** lay the pass into the map (passMap(g)) on grid g; returns when its brush leaves the sheet (s) */
  lay: (m: Float32Array, g: Grid) => number;
  /** when its brush comes (s; the pass's own swaths carry their times — this is for ordering and the dispatch) */
  t0: number;
  dur?: number;
  rate?: number;
  /** let go of its water whatever is there (media/wash.ts WashPass.pour) */
  pour?: boolean;
}

/** what a level is painted in: 墨, or a colour (国画色) — the renderer takes each level's ink as this
 *  pigment's (yongmei/painting.wgsl: absorption per unit, RGB). 蛤粉 (the shell white) lies on the paper's face
 *  and scatters: in its level the coarse part of what the brush carries is the white, and the fine part is 墨
 *  drawn over the white once it is dry (the petals' lines, the stamens; PlanStroke.ink sets what each carries) */
export type Pigment = '墨' | '花青' | '胭脂' | '赭石' | '蛤粉' | '藤黄' | '朱砂' | '石青' | '石绿' | '胭朱';

/** absorption per unit amount (RGB), as the renderer's ink (inkK): 墨 nearly flat; 花青 (indigo) takes the reds
 *  and leaves the blues; 胭脂 (carmine) takes the greens; 赭石 (ochre) the blues; 藤黄 (gamboge) the blues hard;
 *  朱砂 (vermilion) the greens and blues; 石青 (azurite) the reds; 石绿 (malachite) the reds and the blues. The
 *  colours of 泼彩 (films/busuanzi-yongmei/docs/DESIGN.md §4.3) as stains for now: the minerals' body (their scattering, their
 *  settling) is the pigment module's (packages/engine/src/pigments/) to give */
export const PIGMENT_K: Record<Pigment, [number, number, number]> = {
  墨: [7.5, 7.2, 6.6],
  花青: [5.6, 3.4, 1.6],
  胭脂: [0.6, 6.5, 3.6],
  赭石: [0.8, 1.9, 4.8],
  蛤粉: [0.02, 0.022, 0.027],
  藤黄: [0.1, 0.6, 5.0],
  朱砂: [0.3, 4.5, 5.5],
  石青: [4.5, 2.0, 0.6],
  石绿: [4.0, 0.8, 3.5],
  // her red on the plum's petals: 胭脂 with a little 朱砂 to warm it and a breath of 墨 to grey it (0.65, 0.3, 0.05) —
  // 胭脂 alone over the white read as a screen's magenta
  胭朱: [0.86, 5.94, 4.32],
};

/** scattering per unit amount: 蛤粉's, and the minerals' — a layer of it over the inked paper (KM), covering the ink
 *  as azurite, malachite and vermilion lie on the paper's face (泼彩 over 墨: the colour glows on the dark rock); with
 *  their K, R∞ comes out a middle blue, a jade green and a brick red. The others (墨 and the dyes, 赭石) stain the
 *  fibres and scatter as the paper does. A level in one of these draws its coarse part on the face and its fine part
 *  over it (painting.wgsl) */
export const PIGMENT_S: Partial<Record<Pigment, number>> = { 蛤粉: 4, 石青: 1.8, 石绿: 1.8, 朱砂: 1.5 };

export interface LevelPlan {
  id: string;
  /** what it is painted in (default 墨) */
  pigment?: Pigment;
  /** what the fine part of what is laid on it is, if not the same: a level can carry two pigments, its strokes'
   *  and washes' coarse part one and their fine part the other (their ink: [coarse, fine]) — 赭石 in the sky
   *  round a far cliff in 墨. With 蛤粉, what is drawn over the white (default 墨; 胭脂 dyes a petal) */
  fine?: Pigment;
  /** where on the sheet it is simulated (mm) and its cell (mm) */
  box: Box;
  cell: number;
  /** when on the painting's clock it starts (s) */
  start: number;
  strokes: PlanStroke[];
  washes: WashPlan[];
  /** drops landing on it (media/ink.ts Drop: laid on, or striking it — a splash, with the beads its fingers pinch
   *  off, splash.ts): 弹粉, the white flicked onto the paper (tanfen.ts). Absent: none, and no satellites */
  drops?: Drop[];
  /** the drying: full drying ramps in from `start` over `ramp` (s of the level's clock); before, the sheet
   *  dries as a sheet left alone does (slowly) */
  dry?: { start: number; ramp: number };
  /** when it is done (s of its clock): the sim is not stepped past it (it should be dry by then) */
  end?: number;
  /** or, with `dry`: done this long after its last stroke (s) */
  endAfter?: number;
  /** how fast its ink binds to the fibres once the drying is on (1/s; default the sheet's own, slow): a layer of
   *  积墨 painted over a dry one leaves the dry one where it is */
  bind?: number;
  /** or: dry `wait` s after its last stroke or wash is down (over `ramp`), and be done `hold` s after that —
   *  in place of `dry` and `end` (the lab knows when the strokes end once they are compiled) */
  settle?: { wait: number; ramp: number; hold: number };
  /** the soluble matter its water takes from the fibres, which dries as a dark tide line at its edge (media/ink.ts
   *  InkParams.solute; default the sheet's): 0 for a level of 蛤粉, where the line would be drawn over the white as 墨 —
   *  a ring round every dab */
  solute?: number;
}

export interface FramePlan {
  id: string;
  label: string;
  caption: string;
  /** the sheet (mm); the frame shows all of it */
  sheet: { w: number; h: number };
  /** finest first: at most sixteen (yongmei/painting.wgsl's levels) */
  levels: LevelPlan[];
  /** how long the painting takes on its clock (s) */
  dur: number;
}

/** a level's grid */
export function gridOf(l: LevelPlan): Grid {
  return { W: Math.round(l.box.w / l.cell), H: Math.round(l.box.h / l.cell), x0: l.box.x0, y0: l.box.y0, cell: l.cell };
}
