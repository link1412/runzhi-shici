// How far the ink bleeds past the hair (画笔 B5; films/busuanzi-yongmei/docs/brush/plum.md §5.2): the stroke compiler draws the
// width the hair sweeps (stroke.ts), but the ink spreads out into the paper after it, so the trace the eye
// sees is wider. Per brush, measured in the plum lab's paper (tools/plum/bleed.py → packages/engine/assets/brush/bleed-<brush>.json):
// straight compiled lines in 浓墨 at several wetnesses, speeds and widths; the visible width (the ink darker
// than 72% of the paper around it — Y02's threshold for the woodblock's ink) less the width swept (the
// compiler's own check), halved: mm each side, once the sheet has settled.
//
// No parameter properties or enums here: the tools run this file under Node's type stripping.

export interface BleedTable {
  brush: string;
  /** what was measured and how (free text) */
  method: string;
  /** the axes: the brush's wetness (its saturation as loaded), speed (mm/s), swept width (mm) */
  wet: number[];
  speed: number[];
  width: number[];
  /** per [wet][speed][width]: the bleed each side, mm */
  bleed: number[][][];
}

function locate(axis: number[], v: number): [number, number] {
  if (axis.length < 2 || v <= axis[0]) return [0, 0];
  const n = axis.length;
  if (v >= axis[n - 1]) return [n - 2, 1];
  let i = 0;
  while (axis[i + 1] < v) i++;
  return [i, (v - axis[i]) / (axis[i + 1] - axis[i])];
}

export class Bleed {
  readonly t: BleedTable;

  constructor(t: BleedTable) {
    this.t = t;
  }

  /** the bleed each side (mm) at a wetness, speed and swept width (trilinear, clamped to the table) */
  at(wet: number, speed: number, width: number) {
    const ax = [this.t.wet, this.t.speed, this.t.width];
    const loc = [wet, speed, width].map((v, k) => locate(ax[k], v));
    const pick = (a: number, k: number) => (ax[k].length < 2 ? 0 : loc[k][0] + a);
    let v = 0;
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++)
        for (let c = 0; c < 2; c++) {
          const w = (a ? loc[0][1] : 1 - loc[0][1]) * (b ? loc[1][1] : 1 - loc[1][1]) * (c ? loc[2][1] : 1 - loc[2][1]);
          if (w) v += w * this.t.bleed[pick(a, 0)][pick(b, 1)][pick(c, 2)];
        }
    return v;
  }

  /** the bleed for a visible width: the swept width it comes from is found by iterating w = v − 2·bleed(w) */
  forVisible(wet: number, speed: number, visible: number) {
    let w = visible;
    for (let k = 0; k < 6; k++) w = Math.max(0, visible - 2 * this.at(wet, speed, w));
    return this.at(wet, speed, w);
  }
}

export async function loadBleed(brush: string, url = `/assets/brush/bleed-${brush}.json`) {
  return new Bleed(await fetch(url).then((r) => r.json()));
}
