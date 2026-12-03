// 卜算子·咏梅 (?film=yongmei), the second film on the engine. Design: films/busuanzi-yongmei/docs/DESIGN.md.

import './shaders';
import type { FilmDef } from '@runzhi/engine/film/film';
import { YongmeiAnimatic } from './animatic';
import { YongmeiGreybox } from './greybox';
import { LABS } from './labs';
import { YongmeiPainted } from './painted';
import { POEM } from './poem';
import { buildYongmei } from './sequence';

const Q = new URLSearchParams(location.search);
const which = Q.get('animatic');
// the voice alone (tools/audio/voice.py): separated, gated, the music interlude cut; its alignment is on the same
// time base. The painted film is read without the preface (cut 2026-10-20: alignment.voice.noxu.json) nor the date
// (cut in S6: alignment.voice.nodate.json — the poem three seconds after the title, one of them a rest put in for the
// petal's fall, the title read as the film opens: sequence.ts PRE; and a second's rest between 时 and 她, the range in
// bloom held); the animatics keep both; &xu gives
// the painted film the preface and the date back, &date the date alone
const XU = which !== 'painted' || Q.has('xu');
const VOICE = XU ? 'voice' : Q.has('date') ? 'voice_noxu' : 'voice_nodate';
const AUDIO_URL = `/assets/yongmei/audio/fangming_yongmei_${VOICE}_48k.wav`;

export const YONGMEI: FilmDef = {
  id: 'yongmei',
  title: POEM.title,
  audioUrl: AUDIO_URL,
  alignmentUrl: `/assets/yongmei/audio/alignment.${VOICE.replace('_', '.')}.json`,
  lines: POEM.lines,
  labs: LABS,
  // the 3-D greybox; ?animatic=2d for the 2-D one, ?animatic=painted for the paintings (the rough cut, painted.ts)
  build: (alignment) => {
    const animatic = which === '2d' ? new YongmeiAnimatic() : which === 'painted' ? new YongmeiPainted() : new YongmeiGreybox();
    return buildYongmei(alignment, AUDIO_URL, { animatic });
  },
};
