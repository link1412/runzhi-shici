// 卜算子·咏梅: the shot list, anchored to 方明's reading (film/cues.ts). Design: films/busuanzi-yongmei/docs/DESIGN.md §3;
// timing: films/busuanzi-yongmei/docs/shots/00-timing.md; the painted film: films/busuanzi-yongmei/docs/shots/v5.md.
//
// The reading is lines 0–4 (title, date, preface) and 5–12 (the poem); the painted film's track has the preface cut
// (alignment.voice.noxu.json: lines 0–2, then the poem). Times are film seconds; the voice track starts at PRE. A
// character read more than once is named in context: 迎春[到] (not 待到), 枝[俏], [俏]也.

import { Cues, type Alignment } from '@runzhi/engine/film/cues';
import { Film } from '@runzhi/engine/film/film';
import type { Scene } from '@runzhi/engine/render/scene';
import { READING } from './poem';

export const FPS = 24;
/** picture before the voice track starts: none — the track itself opens with 1.0 s of silence, and the title is read
 *  as the picture comes out of black (the painted film's two seconds before it went to the petal's fall: the rest
 *  after the title in alignment.voice.nodate.json) */
export const PRE = 0;
/** after the last syllable: the inscription completes, the seal, black (each line was written as it was read: the
 *  poem comes back onto the sky in one breath, and the film does not linger after its voice) */
export const POST = 4.6;

export interface SceneSet {
  animatic: Scene;
}

/** Slow start, fast end: (e^{kx} − 1) / (e^k − 1). */
const expo = (k: number) => (x: number) => (Math.exp(k * x) - 1) / (Math.exp(k) - 1);

type At = (ref: string, off?: number) => number;

/** the 90° spans' sub-frames, scaled (a working cut's) */
const SUBK = Number(new URLSearchParams(location.search).get('subk') ?? 1);

export function buildYongmei(alignment: Alignment, audioUrl: string, scenes: SceneSet): Film {
  const cues = new Cues(alignment, PRE);
  const xu = cues.lines.some((l) => l.role === 'preface'), date = cues.lines.some((l) => l.role === 'date');
  const read = cues.lines.map((l) => l.text).join('/');
  const want = READING.filter((l) => (xu || l.role !== 'preface') && (date || l.role !== 'date')).map((l) => l.text).join('/');
  if (read !== want) throw new Error(`alignment reads ${read}, expected ${want}`);

  const c: At = (ref, off = 0) => cues.t(ref, off);
  // hits land on the syllable's P-centre one frame early (audio lagging picture reads as sync, the reverse does not)
  const hit = (ref: string) => c(`${ref}!`, -1 / FPS);
  const end = c('笑>', POST);
  const film = new Film(cues, end, FPS, PRE, audioUrl);

  // one-shot events (scenes look these up by id)
  film.event('wind', hit('风'), 7.0);
  film.event('still', hit('冰'), 1.5);
  film.event('dawn', c('只'), 2.3);
  film.event('sunrise', hit('报'), 1.2);
  film.event('pullback', c('待'), 3.0);
  film.event('smile', hit('笑'), 1.5);

  if (xu) animatics(film, c, hit, end);
  else painted(film, c, hit, end);

  film.clip({ id: 'animatic', scene: scenes.animatic, from: 0, to: end });
  return film;
}

/** a shot: its id, label, span, what it shows, its beats */
const shots = (film: Film) => (id: string, label: string, from: number, to: number, caption: string, beats: [number, string][] = []) =>
  film.shot({ id, label, from, to, caption, beats: beats.map(([t, what]) => ({ t, what })) });

/** the painted film (films/busuanzi-yongmei/docs/shots/v5.md, 一片花瓣; its opening films/busuanzi-yongmei/docs/shots/v7.md): its shots and the world's clocks
 *  (§6–§7), which its scene and the flights read */
function painted(film: Film, c: At, hit: (ref: string) => number, end: number) {
  const S = shots(film);
  // (the reading has no date: the poem three seconds after the title, one of them a rest put in for the petal's fall —
  // index.ts)
  const tHang = c('风', -0.6);
  S('open', '开场', 0, c('卜', -0.8), '从黑里直接进老梅的树冠：黄昏雨，花在雨里 · 镜头一路往后往下穿过树，枝从画面滑走，断桥与倒影、雾里的远崖从后面出来（三层纸错开）');
  S('title', '卜算子·咏梅', c('卜', -0.8), c('梅', 0.8), '全景一过，题目写进天的留白，镜头不停、推向长枝梢头 · 「梅」上一片花瓣离枝 · 半拍后镜头扑下去接住它', [[c('卜'), '题'], [c('梅'), '离枝'], [c('梅', 0.8), '扑下']]);
  S('fall', '（落）', c('梅', 0.8), tHang, '跟拍：花瓣翻落，镜头扑向它、贴近水面，背后的桥与拱的倒影虚掉 · 崖顶的光熄了', [[tHang, '光熄']]);
  S('hang', '（悬）', tHang, c('风', -0.05), '大特写：花瓣悬在自己倒影上方 · 雨慢下来，悬成一粒粒墨点，四周的雨圈慢慢张开——离「零落成泥」只差这一下');
  S('wind', '风雨送春归', c('风', -0.05), c('飞', -0.3), '「风」画面一震，镜头被吹退到全树：风从右下卷来一条花河，穿过树、扑过镜头，风的前沿扯下满树的花 · 暴云从远崖上压过来 · 「送」起升，花河跟我们一起升，断桥从画面底边滑出去',
    [[hit('风'), '风起'], [c('送'), '卷起'], [c('归'), '断桥滑出']]);
  S('snow', '飞雪迎春到', c('飞', -0.3), c('已', -0.3), '升进暴云：三层泼墨的云错开往下滑，雨丝在墨上发银 · 「飞」雨变成白色的干笔，被风往左上横吹 · 「迎」云沿冰瀑裂开一线白，「春」往两边张开 · 「到」云破，月下的冰崖立在那里', [[c('飞'), '雨成雪'], [c('迎'), '云裂'], [c('迎春[到]'), '见崖']]);
  S('cliff', '已是悬崖百丈冰', c('已', -0.3), c('犹', -0.15), '最后的云散尽，一路拉开到全崖、满月 · 「冰」上镜头与雪一起刹住，全片最静 · 再极慢地向崖顶爬', [[c('已'), '云散'], [hit('冰'), '刹住']]);
  S('branch', '犹有花枝', c('犹', -0.15), c('枝[俏]', -0.3), '俯冲：先屏住、再冲过悬停的雪推上崖顶、最后长长地落在月亮的线上 · 一枝光秃的铁干，雪悬在它周围', [[c('犹!'), '起推'], [c('枝'), '到']]);
  S('qiao', '俏', c('枝[俏]', -0.3), c('[俏]也', -0.2), '时间回来：雪落到枝上，落一片开一朵，从根到梢 · 冬至那一瓣暗下去', [[hit('枝[俏]'), '雪落成花']]);
  S('days', '俏也不争春', c('[俏]也', -0.2), c('只', -0.2), '一夜一瓣变黑，越来越快，到「春」八十瓣 · 停顿里满枝全黑 · 镜头缓缓收紧，月滑到枝后', [[c('[俏]也'), '加速'], [c('争[春]>'), '全黑']]);
  S('dawn', '只把春来报', c('只', -0.2), c('报>', 0.3), '天发白，黑瓣里透出暗红 · 沿月亮的线后退、拉长焦：枝不变，月涨大 · 「报」日出，第八十一瓣，满枝正红；镜头吸一口气',
    [[c('只'), '天白'], [hit('报'), '红']]);
  S('poster', '（停）', c('报>', 0.3), c('待', -0.2), '海报帧：大月、红梅');
  S('bloom', '待到山花烂漫时', c('待', -0.2), c('她', -0.3), '万山：从梅一路拉回，过全崖不停，崖成了云海上群山里的一座小峰 · 日照金山，光沿群山往下走 · 「烂」红从她那里往外漫开，漫过所有的山（红装素裹）· 定住',
    [[c('待'), '拉回'], [c('山[花]'), '过全崖'], [c('烂'), '红起'], [c('时>'), '万山红遍']]);
  S('smile', '她在丛中笑', c('她', -0.3), c('笑>', 0.8), '「她」崖脚的云涌起吞没群山，一头扎进白里 · 「丛」云底从下方裂开，断桥与老梅从云缝里出来 · 老梅重开；远处崖顶、黄昏最后那点光的位置，是一点红 · 「笑」一阵风过',
    [[c('她'), '俯冲'], [c('丛'), '云开'], [c('中'), '老梅重开'], [hit('笑'), '风过']]);
  S('inscription', '题画', c('笑>', 0.4), end - 1.9, '开头写下的题目还在天上，整首一口气写完');
  S('seal', '印', end - 1.9, end, '一方印盖下 · 黑场 · 字幕：词 毛泽东 / 朗诵 方明');

  // 九九: the solstice's petal is dyed once the flowers are out, in the pause between the stanzas (painted.ts
  // solstice); then a petal a night, slow enough to be told one by one, and faster and faster from 也 — eighty just
  // after 争春, all of them dark in the pause before 只; the 81st on 报. (Eighty in a second, from 也, the flowers
  // turned red at once: no days counted)
  film.param('days', [
    [c('枝[俏]', 1.6), 1], [c('枝[俏]', 2.2), 2, 'linear'], [c('枝[俏]', 2.75), 3, 'linear'], [c('枝[俏]', 3.25), 4, 'linear'],
    [c('争[春]>', 0.35), 80, expo(5)], [hit('报'), 81, 'linear'],
  ]);
  // the sky's clock (local apparent solar time, hours; 24 = midnight): the sun goes down behind the cliff (to the
  // left) as the petal comes down to the water; the long night passes in the storm, so that the cloud opens on the
  // small hours, the moon low over the cliff; civil twilight over 只…报, the sun up on 报
  film.param('clock', [
    [c('卜', -0.8), 16.95],
    [tHang, 17.08, 'linear'],
    [c('风'), 17.3, 'linear'],
    [c('迎春[到]'), 19.5, 'linear'],
    [c('百'), 29.95, 'inOutSine'],
    [c('只'), 30.35, 'linear'],
    [hit('报'), 30.95, 'linear'],
    [c('时>'), 31.6, 'outSine'],
    [end, 31.8, 'linear'],
  ]);
  // sky: 0 dusk · 1 night (falling as we rise into the storm) · 2 sunrise · 3 morning
  film.param('sky', [[c('风'), 0], [c('已'), 1, 'inOutSine'], [c('只', -0.2), 1], [hit('报'), 2, 'inSine'], [c('时>'), 3, 'outSine']]);
  // the rain until 飞, the snow from it: thick in the storm, thinning as the cloud opens; stopped in the air on 冰
  // (snowRate: its clock's rate), going again on 俏 (from the plum outward: the flights'); the nights' weather as they
  // go by (俏也不争春: a night of thick snow, then a night of wind, then still, clear nights), gone by the dawn
  film.param('rain', [[0, 1], [c('飞', -0.5), 1], [c('飞', 0.4), 0]]);
  film.param('snow', [
    [c('飞', -0.3), 0], [c('雪'), 1], [c('已'), 0.6], [c('百'), 0.35], [c('[俏]也'), 0.35],
    [c('[俏]也', 0.45), 0.85, 'inOutSine'], [c('也', 0.05), 0.3, 'inOutSine'], [c('争', 0.3), 0.22], [c('只'), 0.12], [hit('报'), 0],
  ]);
  film.param('snowRate', [[hit('冰') - 0.05, 1], [hit('冰') + 0.3, 0, 'outQuad'], [hit('枝[俏]') - 0.05, 0], [hit('枝[俏]') + 0.35, 1, 'inQuad']]);
  film.param('gust', [
    [hit('风'), 0], [hit('风') + 0.35, 1, 'outQuad'], [c('迎春[到]'), 0.6], [c('已'), 0.15], [c('百'), 0],
    [c('不', -0.05), 0], [c('不', 0.2), 0.7, 'outQuad'], [c('争', 0.45), 0, 'inOutSine'],
  ]);
  // 暴, the storm (painted.ts, bao.ts): rolling in over the far cliff as the wind tears the tree, all round us as we
  // rise; it cracks on 迎 down the 百丈冰 (the ice a blade of light in the dark), the rift widening out to either
  // side through 春 and breaking on 到 (the banks' thin parts before their cores), the last of it gone on 已是悬崖.
  // The cliff and the sky are veiled behind it until they show through it
  film.param('clouds', [[c('风', 0.3), 0], [c('送'), 0.75, 'inOutSine'], [c('归'), 1, 'inOutSine'], [c('已'), 1], [c('崖>'), 0, 'inOutSine']]);
  // (the threshold on each bank's order — bao.ts: 0.025 + 0.975 × (0.7 × o + 0.3 × the density's rank, that only
  // from ~3 mm off the crack), o the crack's distance from the axis over 110 mm + 0.012 × the height from its middle
  // over 70 mm — so on 迎 a line ~6 mm wide and the frame's height darts open in three frames (it had opened over a
  // quarter second from its middle out, a short crooked thread); it widens a little to 春, then tears out to either
  // side (~20–35 mm by the cloud's thickness), the frame's edge on 到)
  film.param('storm', [
    [c('迎', -0.05), 0.02], [c('迎', 0.07), 0.05, 'outQuad'], [c('迎[春]', -0.05), 0.065, 'linear'], [c('迎[春]', 0.4), 0.3, 'outQuad'],
    [c('迎春[到]', -0.42), 0.62, 'inSine'], [c('迎春[到]', -0.27), 0.95, 'linear'], [c('迎春[到]', 0.05), 1.08, 'outSine'],
  ]);
  // (the last of it torn away a quarter second before 到, in a few frames: left on the cliff to 到 and past it, its
  // cores were a scene not cleared — black strokes and a blot on the face)
  film.param('veil', [[0, 1], [c('迎'), 1], [c('迎春[到]'), 0, 'inOutSine']]);
  // the grade (painting.wgsl): the paper is the sky's light — grey at dusk and in the storm, the night's by the moon,
  // white only once the sun is up. Exposure ×, contrast (the shadows crushed), 烘托 (the frame's edge darkened), the
  // flash of 报 (the eye adapting to the sun)
  film.param('expo', [
    [0, 0.75], [c('梅'), 0.75], [tHang - 0.5, 0.72, 'inOutSine'], [hit('风'), 0.72], [hit('风') + 0.6, 0.62, 'inOutSine'],
    // (the storm's paper given its light back as we rise into it — the dark is the ink's, 墨分五色, the paper
    // white kept for the light in the rifts; held down it was a photograph's night, a frame of greys)
    [c('送'), 0.62], [c('归'), 0.9, 'inOutSine'], [c('迎'), 0.9], [c('迎春[到]'), 0.8, 'inOutSine'], [c('[俏]也'), 0.8], [c('争[春]>'), 0.6, 'inOutSine'], [c('只'), 0.6],
    // (held under the moon's own light until 报: the moon's edge kept against the dawn — at 1.0 the frame went white
    // before the flash, the moon lost in it)
    // (the day no brighter than the dusk: one paper through the film, its white the dusk's warm white — at 1.0 the
    // morning's paper and cloud clipped to a screen's white, the paper's warmth and grain gone; the morning's light is
    // in what is laid on it, and in 报's flash)
    [c('只', 1.0), 0.8, 'inOutSine'], [hit('报'), 0.8, 'inOutSine'], [hit('报') + 0.35, 0.78, 'outSine'], [end, 0.78],
  ]);
  film.param('contrast', [
    // (eased a little in the storm, its greys not crushed — the dark is the near bank's ink; in the darkest of the
    // nights no more than the ink's own black: at 0.4 the plum went to a black hole, its red to clots; by day the
    // dusk's, so that 焦墨 is one black through the film)
    [0, 0.1], [hit('风'), 0.1], [hit('风') + 0.5, 0.25, 'inOutSine'], [c('送'), 0.25], [c('归'), 0.22, 'inOutSine'], [c('迎'), 0.22],
    [c('迎春[到]'), 0.25, 'inOutSine'], [c('已'), 0.15, 'inOutSine'],
    [c('[俏]也'), 0.15], [c('争[春]>'), 0.18, 'inOutSine'], [c('只', 0.3), 0.18], [hit('报'), 0.1, 'inOutSine'], [end, 0.1],
  ]);
  film.param('tuo', [
    [0, 0.25], [tHang - 0.5, 0.45, 'inOutSine'], [hit('风'), 0.45], [hit('风') + 0.6, 0.3, 'inOutSine'], [c('送'), 0.3],
    [c('归'), 0.2, 'inOutSine'], [c('迎'), 0.2], [c('迎春[到]'), 0.25, 'inOutSine'],
    [c('[俏]也'), 0.3], [c('争[春]>'), 0.45, 'inOutSine'], [c('只', 0.3), 0.45], [hit('报'), 0.1, 'inOutSine'], [end, 0.1],
  ]);
  // the morning's paper warm (the blue held back): the after-light of A′ — a breath of it (at 1 the sheet went yellow,
  // another paper from the dusk's)
  film.param('warm', [[0, 0], [c('中'), 0], [c('中', 1.5), 0.35, 'inOutSine'], [end, 0.35]]);
  // the first light's warmth over the sun's edge (日照金山: painted.ts FIRST_LIGHT_H), whiter as the sun climbs
  // the first light's rose-gold (painted.ts, painting.wgsl FIRST_LIGHT): the snow peaks gold as the range is seen,
  // gone to white (红装素裹) by the time the red has them all
  film.param('glow', [[hit('报'), 1], [c('时', 0.4), 1], [c('时', 1.7), 0.3, 'inOutSine']]);
  // 飞: the one flash of lightning in the film, behind the storm as the rain turns to snow — twice (two frames lit, two
  // dark, again a little less, gone over 0.3 s): the paper behind the cloud white, the near bank's cores 焦墨 against
  // it, the cliff's outline dark in it for a moment (painting.wgsl, the bolt; painted.ts: each bank how much it lets
  // through)
  // (off: only the paper in the far bank's rift at the frame's upper right went white with it, a corner of the frame
  // flashing — read as a glitch, not lightning)
  film.param('bolt', [[0, 0], [end, 0]]);
  film.param('flash', [[hit('报') - 0.01, 0], [hit('报') + 0.03, 1, 'outQuad'], [hit('报') + 0.11, 0.3, 'outQuad'], [hit('报') + 0.4, 0, 'outQuad']]);
  // the sunlit cards (the cliff and the plum on it) in the sun's shade: their gain — the plum gone to a silhouette
  // against the moonlit sky in the darkest of the nights, and against the dawn until the sun reaches it on 报; then
  // the cliff under the light's edge cold and dark — and their night (< 0: the frame's)
  film.param('shadeGain', [[c('[俏]也'), 1], [c('争[春]>', -0.3), 0.35, 'inOutSine'], [hit('报'), 0.4], [hit('报') + 0.35, 0.6], [end, 0.6]]);
  film.param('shadeNight', [[c('争[春]>', -0.31), -1], [c('争[春]>', -0.3), 1, 'linear'], [hit('报'), 1], [hit('报') + 0.3, 0.5, 'linear'], [end, 0.5]]);
  // the edge of the sunlight on the cliff (cliff heights from the top; < 0: not yet risen): the plum first on 报 (its
  // flowers stand 6–12 mm over the cliff's top: the edge down over them in a third of a second), then from 待 down
  // the cliff, gathering speed, to the foot just after 时
  film.param('light', [
    [hit('报'), -0.09],
    [hit('报') + 0.35, -0.03, 'linear'],
    [hit('报') + 0.6, 0.012, 'outQuad'],
    [c('待'), 0.02],
    [c('待[到]', 0.25), 0.084, 'inSine'],
    [c('山[花]', 0.25), 0.25, 'linear'],
    [c('漫'), 0.47, 'linear'],
    [c('时', 0.16), 0.67, 'linear'],
    [c('时', 0.8), 0.92, 'linear'],
    [c('时', 1.2), 1.0, 'linear'],
    // (on past the cliff's foot: over the sea of cloud, nearer and nearer — the range's cards' sea, laid on them
    // under their mountains: painted.ts)
    [c('时', 2.0), 1.5, 'outSine'],
  ]);
  // the sub-frames (render --sub auto): 4, but where the camera flies fast through the world in three dimensions
  // (painted.ts) — the climb onto the cliff, the pull-back to the range, the dive (painted.ts DIVE, LAND) — 12, and through the snow hanging
  // up the cliff and as the pull-back sets out 24; where the painting rushes past — the chase for the petal, the wind
  // and the rain carrying it off — 24 (at 4 a fast mark is a ladder of copies); riding down with the petal 16
  film.sub(c('梅', 0.7), c('梅', 2.4), 24);
  film.sub(c('梅', 2.4), c('风', -0.6), 16);
  // (the wind's blow-back and the rise into the storm at a 90° shutter: at 180° the frame was one heavy smear along
  // the camera's way, nothing in it with a shape)
  film.sub(c('风', -0.02), c('归', 1.25), 24, 0.25);
  // (the climb: painted.ts CLIMB_AT, to the cut under the blown snow, DRIFT_CUT) — and over the climb and the
  // pull-back's first second a 90° shutter: at 180° the rock streaming past was smeared into grey plastic, the cliff's
  // top into a zoom's blur. (&subk=0.5 for a working cut: 12 at 90° spaces the copies as 24 at 180° do; these two
  // spans are a third of the render)
  film.sub(hit('冰') + 0.45, c('犹', 0.6), Math.round(24 * SUBK), 0.25);
  // (the pull-back sets out 0.7 s before 待: painted.ts PULL)
  film.sub(c('待', -0.7), c('待', 0.35), Math.round(24 * SUBK), 0.25);
  // (and at 90° on out to the range: at 180° the pull-back's speed was a zoom's radial blur)
  film.sub(c('待', 0.35), c('烂', 0.45), 12, 0.25);
  film.sub(c('她', -1.25), c('她', 0.2), 12);
}

/** the animatics (the greybox, the 2-D one: DESIGN §3, the reading with its preface): their shots and clocks */
function animatics(film: Film, c: At, hit: (ref: string) => number, end: number) {
  const S = shots(film);
  S('open', '开场', 0, c('卜', -0.8), '黑场 → 纸 · 黄昏的雨先于一切');
  S('title', '卜算子·咏梅', c('卜', -0.8), c('读', -0.4),
    '黄昏的山脚：断了的石桥，桥边一株老梅，稀疏的白花 · 淡墨湿笔，斜雨，天边一点残暖 · 题目，日期',
    [[c('卜'), '题'], [c('[一]九'), '日期']]);
  S('luyou', '读陆游咏梅词', c('读', -0.4), c('反', -0.25),
    '陆游的梅：花瓣一片片落进桥下的溪水，顺水漂走；落进泥里的被雨打碎（零落成泥碾作尘）· 镜头低、近、平，随落瓣微微下移',
    [[c('陆'), '第一瓣落水'], [c('词>'), '落瓣漂走']]);
  S('turn', '反其意而用之', c('反', -0.25), c('风', -0.3),
    '「反」上转折（候选：下移的镜头停住、转而向上 / 最后一瓣被上升的风托起 / 雨的斜向转过来）· 之后静：雨，落瓣漂走',
    [[c('反!'), '反'], [c('之>'), '静']]);
  S('wind', '风雨送春归 · 飞雪迎春到', c('风', -0.3), c('已', -0.3),
    '「风」起：春天最后的花被卷走，一阵风过一年（花瓣 → 叶 → 雪）· 镜头跟风向后、向上 · 天黑 · 瀑布结冰',
    [[c('风!'), '风起'], [c('送'), '花瓣卷走'], [c('归'), '最后一片出画'], [c('雪'), '叶变雪'], [c('迎春[到]'), '雪住']]);
  S('cliff', '已是悬崖百丈冰', c('已', -0.3), c('犹', -0.15),
    '云开，满月当空 · 百丈冰崖立在中轴：冰是留白，石是积墨 · 崖顶一个极小的墨点 · 全片最静的一帧',
    [[c('百'), '停稳'], [c('冰!'), '最后一粒冰屑']]);
  S('branch', '犹有花枝俏', c('犹', -0.15), c('枝[俏]>', 0.1),
    '「犹」起推约百倍：墨点成一枝梅，从冰缝斜出，老干如铁，新枝如箭 · 积雪，冰壳；素梅，只有冬至那一瓣染过（月下是黑的）· 「俏」风过，枝弹起抖雪',
    [[c('犹!'), '起推'], [c('枝'), '到'], [c('枝[俏]!'), '弹起']]);
  S('days', '俏也不争春', c('枝[俏]>', 0.1), c('只', -0.2),
    '换阕：镜头绕枝 · 消寒图在走：一夜一瓣，胭脂撞粉，月下染过的瓣是黑的；花苞随日子开 · 月西斜 · 四周没有别的花',
    [[c('[俏]也'), '加速'], [c('争'), '不争'], [c('争[春]'), '月近崖']]);
  S('dawn', '只把春来报', c('只', -0.2), c('报>', 0.3),
    '「只」东方发白，高处先见日 · 日月同天 · 「报」阳光到梅，第八十一瓣：墨瓣一瞬烧成正红，全片第一个饱和色 · 冰壳亮起、滴水，融雪圈',
    [[c('只'), '天白'], [c('来'), '光近'], [c('报!'), '红']]);
  S('drop', '（停）', c('报>', 0.3), c('待', -0.2), '一滴融水从枝头落下，闪了一下光', [[c('报>', 0.6), '滴落']]);
  S('bloom', '待到山花烂漫时', c('待', -0.2), c('她', -0.3),
    '「待到」拉回「百丈冰」机位 · 光沿冰崖往下走：冰化成瀑（第一股水就是那一滴），雪退，花在光到的那一刻开 · 泼彩：胭脂、朱砂、藤黄、蛤粉、石青、石绿',
    [[c('待'), '拉回'], [c('烂'), '光到半山'], [c('漫'), '烂漫'], [c('时>'), '光到山脚']]);
  S('smile', '她在丛中笑', c('她', -0.3), c('笑>', 0.8),
    '同一机位、同一构图：满山是花，那一点红还在原处 · 「笑」一阵风过，满山的花一起摇动',
    [[c('丛'), '断桥边陆游的梅也在花里'], [c('笑!'), '风过']]);
  S('inscription', '题画', c('笑>', 0.8), end - 3, '整首词落在天空的留白里');
  S('seal', '印', end - 3, end, '一方印盖下 · 黑场 · 字幕：词 毛泽东 / 朗诵 方明');

  film.event('turn', hit('反'), 1.5);
  film.event('spring', hit('枝[俏]'), 0.8);
  film.event('drop', c('报>', 0.6), 1.0);

  // 九九: the winter-solstice petal is dyed by 犹; from the change of stanza the days run, a petal a night
  // at first (≈0.7 s each, readable as days), then a flurry: the 81st on 报
  film.param('days', [[c('枝[俏]>'), 1], [hit('报'), 81, expo(4.3)]]);

  // the sky's clock (local apparent solar time, hours; 24 = midnight): dusk in the rain under the title, night
  // falling with the wind, the storm, the small hours clearing by 百 with the moon over the cliff, then civil
  // twilight laid over 只…报: the sky whitens and colour comes back on 只 (sun −7°), the sun is up on 报
  // (DESIGN §11 item 6; vision/DESIGN.md §4.5)
  film.param('clock', [
    [c('卜', -0.8), 16.9],
    [c('风'), 17.6, 'linear'],
    [c('迎春[到]'), 19.5, 'linear'],
    [c('百'), 29.95, 'inOutSine'],
    [c('只'), 30.35, 'linear'],
    [hit('报'), 30.95, 'linear'],
    [c('时>'), 31.6, 'outSine'],
    [end, 31.8, 'linear'],
  ]);
  // sky: 0 dusk (the prologue) · 1 night · 2 sunrise · 3 morning
  film.param('sky', [[c('风'), 0], [c('迎春[到]>'), 1, 'inOutSine'], [c('只', -0.2), 1], [hit('报'), 2, 'inSine'], [c('时>'), 3, 'outSine']]);
  film.param('rain', [[0, 1], [c('飞'), 1], [c('雪'), 0]]);
  film.param('snow', [[c('飞'), 0], [c('雪'), 1], [c('迎春[到]'), 1], [c('迎春[到]>', 0.4), 0]]);
  // what the gust carries, as the year in it: 0 the last spring petals · 0.3 green leaves · 0.6 autumn leaves ·
  // 0.8 snow (on 雪) · 1 the gust is spent (on 到)
  film.param('year', [[hit('风'), 0], [c('归'), 0.3, 'linear'], [c('飞'), 0.6, 'linear'], [hit('雪'), 0.8, 'linear'], [c('迎春[到]'), 1, 'linear']]);
  film.param('gust', [[hit('风'), 0], [hit('风') + 0.4, 1, 'outQuad'], [c('迎春[到]'), 1], [c('迎春[到]>', 0.5), 0]]);
  film.param('ice', [[c('飞'), 0], [c('迎春[到]>'), 1, 'inOutSine']]);
  film.param('clouds', [[c('迎春[到]>'), 1], [c('已'), 0.7], [c('百'), 0]]);
  // the full moon from high in the south to behind the cliff; it sets after the sun rises (日月同天 on 报)
  film.param('moon', [[c('已'), 0], [c('枝[俏]>'), 0.15, 'linear'], [hit('报'), 0.9], [c('待', 0.6), 1]]);
  // the edge of the sunlight on the cliff (cliff heights from the top; < 0: not yet risen): the plum first on 报,
  // then from 待 down the cliff, gathering speed, a little ahead of the camera that rides it down (camera3d.ts),
  // to the foot just after 时
  film.param('light', [
    [hit('报'), -0.05],
    [hit('报') + 0.12, 0.012, 'outQuad'],
    [c('待'), 0.02],
    [c('待[到]', 0.25), 0.084, 'inSine'],
    [c('山[花]', 0.25), 0.25, 'linear'],
    [c('漫'), 0.47, 'linear'],
    [c('时', 0.16), 0.67, 'linear'],
    [c('时', 0.8), 0.92, 'linear'],
    [c('时', 1.2), 1.0, 'outSine'],
  ]);
  // the valley's mist (the painting's blank): its density at the floor (1/m) and scale height (m). The rain's mist
  // low under the prologue; the storm's cloud coming down the cliff; cleared on 百 to a band at the foot, so the cliff
  // stands on nothing; the valley full under the plum through the night; the morning sun burns it off as it comes
  // down (greybox.wgsl), leaving a little for depth
  film.param('mist', [[0, 0.006], [c('风'), 0.006], [c('迎春[到]'), 0.012, 'inOutSine'], [c('百'), 0.01, 'inOutSine'], [hit('枝'), 0.012], [c('待'), 0.012], [c('时>'), 0.004, 'inOutSine'], [end, 0.003]]);
  film.param('mistH', [[0, 22], [c('风'), 22], [c('迎春[到]'), 70, 'inOutSine'], [c('百'), 16, 'inOutSine'], [hit('枝'), 30, 'inOutSine'], [c('待'), 30], [c('时>'), 45, 'inOutSine'], [end, 50]]);
}
