// The film: shots, scene clips, parameter curves and one-shot events, all on
// one timeline in film seconds.

import { Track, type EaseName, type Ease } from '../core/curves';
import type { Scene } from '../render/scene';
import type { Alignment, Cues } from './cues';

/** A film the app can boot besides the default 浪淘沙 (?film=<id>): its voice, its alignment, its timeline. */
export interface FilmDef {
  id: string;
  title: string;
  audioUrl: string;
  alignmentUrl: string;
  /** the poem's lines, for a provisional alignment when the film has none yet (film/cues.ts) */
  lines?: readonly string[];
  /** the film's labs (?lab=<name>): one scene alone on a silent timeline */
  labs?: Record<string, LabDef>;
  build(alignment: Alignment): Film;
}

/** A lab: its scene and the shots that mark its setups (film/lab.ts buildLabFilm). */
export type LabDef = (
  alignment: Alignment,
  params: URLSearchParams,
) => Promise<{ scene: Scene; shots: Omit<Shot, 'beats'>[] }>;

export interface Shot {
  id: string;
  /** Short Chinese label for the timeline. */
  label: string;
  from: number;
  to: number;
  /** What happens in the shot (animatic caption). */
  caption: string;
  /** Sync notes: cue → action. */
  beats?: { t: number; what: string }[];
}

export interface Clip {
  id: string;
  scene: Scene;
  from: number;
  to: number;
  /** Simulation may need to run before the clip is visible. */
  simFrom?: number;
  layer?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** the fades' curve: opacity = ramp^fadeGamma (2.2: even to the eye, a fade to or from black being mixed in linear
   *  light); default 1 */
  fadeGamma?: number;
  /** its alpha is how much of it covers the clips under it (straight, not premultiplied): they show where it is not
   *  (a rubbing peeled off the stone uncovers the dawn); otherwise it covers them whole, by its opacity */
  over?: boolean;
}

/** sub-frames per output frame over a stretch of the film (motion blur and anti-aliasing, for `--sub auto`); the
 *  shutter there, if the stretch has its own (a fraction of the frame interval) */
export interface SubSpan {
  from: number;
  to: number;
  n: number;
  shutter?: number;
}

export interface FilmEvent {
  id: string;
  t: number;
  dur: number;
  data?: Record<string, number>;
}

export class Film {
  readonly shots: Shot[] = [];
  readonly clips: Clip[] = [];
  readonly params = new Map<string, Track>();
  readonly events: FilmEvent[] = [];
  readonly subs: SubSpan[] = [];
  /** sub-frames where no span says otherwise */
  subDefault = 4;

  constructor(
    readonly cues: Cues,
    readonly duration: number,
    readonly fps: number,
    readonly audioStart: number,
    readonly audioUrl: string,
  ) {}

  shot(s: Shot) {
    this.shots.push(s);
    return this;
  }

  clip(c: Clip) {
    this.clips.push(c);
    return this;
  }

  /** keys: [time, value, ease-of-segment-ending-here?] */
  param(name: string, keys: [number, number, (EaseName | Ease)?][]) {
    this.params.set(name, new Track(keys.map(([t, v, e]) => ({ t, v, e }))));
    return this;
  }

  /** n sub-frames per frame over [from, to) (the most of the spans that hold t); a shutter of its own there (the
   *  shortest of the spans' that hold t) */
  sub(from: number, to: number, n: number, shutter?: number) {
    this.subs.push({ from, to, n, shutter });
    return this;
  }

  subAt(t: number): number {
    let n = 0;
    for (const s of this.subs) if (t >= s.from && t < s.to) n = Math.max(n, s.n);
    return n || this.subDefault;
  }

  /** the shutter at t (a fraction of the frame interval) if a span there has its own */
  shutterAt(t: number): number | undefined {
    let sh: number | undefined;
    for (const s of this.subs) if (s.shutter !== undefined && t >= s.from && t < s.to) sh = Math.min(sh ?? s.shutter, s.shutter);
    return sh;
  }

  event(id: string, t: number, dur = 0, data?: Record<string, number>) {
    this.events.push({ id, t, dur, data });
    return this;
  }

  p(name: string, t: number, fallback = 0): number {
    const tr = this.params.get(name);
    return tr ? tr.at(t) : fallback;
  }

  /** Events with this id that have started by t; age = t - start. */
  ev(id: string, t: number): { e: FilmEvent; age: number; progress: number }[] {
    const out: { e: FilmEvent; age: number; progress: number }[] = [];
    for (const e of this.events)
      if (e.id === id && t >= e.t) out.push({ e, age: t - e.t, progress: e.dur > 0 ? Math.min(1, (t - e.t) / e.dur) : 1 });
    return out;
  }

  shotAt(t: number): Shot | null {
    for (const s of this.shots) if (t >= s.from && t < s.to) return s;
    return null;
  }

  /** Clips that must be updated at t (simulation range). */
  simulating(t: number): Clip[] {
    return this.clips.filter((c) => t >= (c.simFrom ?? c.from) && t < c.to);
  }

  /** Visible clips at t with their opacity, bottom layer first. */
  visible(t: number): { clip: Clip; opacity: number }[] {
    return this.clips
      .filter((c) => t >= c.from && t < c.to)
      .map((clip) => {
        let o = 1;
        if (clip.fadeIn) o = Math.min(o, (t - clip.from) / clip.fadeIn);
        if (clip.fadeOut) o = Math.min(o, (clip.to - t) / clip.fadeOut);
        return { clip, opacity: Math.max(0, Math.min(1, o)) ** (clip.fadeGamma ?? 1) };
      })
      .sort((a, b) => (a.clip.layer ?? 0) - (b.clip.layer ?? 0));
  }
}
