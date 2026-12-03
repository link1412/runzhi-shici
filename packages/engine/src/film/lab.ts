// Lab films: one scene in isolation on its own silent timeline, for building
// and judging style frames (?lab=<name>). Shots mark the parameter setups.

import type { Scene } from '../render/scene';
import { Cues, type Alignment } from './cues';
import { Film, type Shot } from './film';

export function buildLabFilm(alignment: Alignment, scene: Scene, shots: Omit<Shot, 'beats'>[], fps = 24): Film {
  const duration = shots[shots.length - 1].to;
  const never = 1e4; // audio would start long after the end: the lab is silent
  const film = new Film(new Cues(alignment, never), duration, fps, never, '');
  for (const s of shots) film.shot({ ...s });
  film.clip({ id: scene.id, scene, from: 0, to: duration });
  return film;
}
