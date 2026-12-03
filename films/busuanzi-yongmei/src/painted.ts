// 卜算子·咏梅 painted (?film=yongmei&animatic=painted; films/busuanzi-yongmei/docs/shots/v5.md): the film as paintings on cards at depths
// (stage.ts, 多层纸) filmed in one take. Nearest first: two banks of the storm's cloud; the bridge's sheet (断桥孤梅),
// well before the cliff's foot, its bridge laid on the 百丈冰's; the plum's sheet just before the cliff's top; the
// cliff's face with its paintings on it (the night, the colour); the far sky.
//
// The film (v5, 一片花瓣): 陆游's old plum by the broken bridge, dusk, rain; the last of the sun on the far peak goes
// out and the warmth sinks out of the sky; 风 tears the flowers off the tree (taken off the paper along the wind) and
// we rise out of the bridge's sheet with the petals, into the snow and the cloud, the night behind it; the cloud
// opens on the whole cliff under the moon; 冰; the push onto the cliff's top, the bare plum; 俏: the snow comes down on
// it and its flowers open along the branch; the nights dye the petals dark; the dolly zoom back along the moon's line
// (the plum the same size, the moon growing behind it); 报 the sun; back out to the cliff by day as the light comes
// down it with the colour (泼彩); down to the bridge in the morning, the old plum in flower again — in her red, the
// thickets of mountain flowers round its foot (她在丛中笑). What flies (the petal, the snow) is the flights layer's
// (not yet in).
// A sheet laid into the cards behind it (the bridge's, the plum's) shows while it is the size it was painted at on the
// screen, its edge mist while it is smaller than the screen; where it shows it hides what lies behind it. The cliff
// shows while the camera is far enough for its cells not to show; between, the paper is mist. The night is seen as
// the rods see it until the dawn.
//
// The rough cut (原型). The sims step on the frame's nominal time, so a frame's sub-frames share them and never send
// one back; before an exported frame they are brought up to it in chunks (settle).
//   &clean    no captions
//   &cost     log the sims' cost each second of film (GPU ms per frame, cell-steps; render with --verbose)
//   &eye=x,y,z,tx,ty,tz[,fov]   (debug) the camera put at x,y,z looking at tx,ty,tz (the cards and the world as
//             seen from there: does the plum stand on its stone?)
//   &bake     the levels played back from their bakes (paint/frame/baked.ts: from out/cache, or baked when first
//             asked for, one at a time), but for the sheets or levels named in &live=… (night, top.hua, …); only a
//             baked level is taken off the paper (or put on it) by its fronts (a live one fades)

import type { Gpu } from '@runzhi/engine/core/gpu';
import { ease, type Ease, type V3 } from '@runzhi/engine/core/curves';
import type { Film } from '@runzhi/engine/film/film';
import { BakedLevel, bakedLevel, type Rewind } from '@runzhi/engine/paint/frame/baked';
import { bingyaPlan, bodyOf, BRIDGE_AT, FILM_SKY, kindAt, MOON, MOON_R, PLUM_AT } from './paintings/bingya';
import { BodyAtlas, type BodyRect } from '@runzhi/engine/paint/frame/body';
import { BRIDGE } from './paintings/bridge';
import { bankBody, duanqiaoPlan, SPRING, TITLE_INK, TITLE_PAD, WASHES } from './paintings/duanqiao';
import { LiveLevel, MAX_LEVELS, PaintingPass, PaintKit, settleLevels, type Placed } from '@runzhi/engine/paint/frame/live';
import { dawnSkyLevels } from './paintings/moon';
import type { Box, FramePlan, LevelPlan } from '@runzhi/engine/paint/frame/plan';
import { growOldPlum } from './paintings/oldplum';
import { pocaiLevels, redLandings } from './paintings/pocai';
import { cliffHuaLevel, qianshanBody, qianshanPlan, RANGES, SEA_Y, VIEW } from './paintings/qianshan';
import { yameiAnchor, yameiBody, yameiNine, yameiPlan } from './paintings/yamei';
import { fbm } from '@runzhi/engine/paint/frame/swath';
import { BAO, BAO_BAND, baoAt, baoBand, baoField, baoPlan, type BaoId } from './paintings/bao';
import type { FrameInfo, Scene } from '@runzhi/engine/render/scene';
import { TextLayer } from '@runzhi/engine/render/text-layer';
import { Choreo, heroFall } from './choreo';
import { Flights } from './flights';
import { KAI_BOX, kaiAt, kaiField } from './gaps';
import { Inscription } from './inscription';
import { Subtitles } from './subtitles';
import { dirOf, Shan, type ShanLook } from './shan';
import { aimOn, Card, eyeOf, eyePath, flight, FOV0, K, REF, SCREEN, type Aim, type Eye, type Move } from './stage';

type V2 = [number, number];
const Q = new URLSearchParams(location.search);
/** the plum's sheet: its tree about the size of the 百丈冰's dot, just before the cliff's top (m) */
const S_TOP = 1 / 30;
const TOP_Z = 8;
/** the bridge's sheet: well before the cliff's foot (m), its bridge (r 19 mm) laid on the 百丈冰's (r 4.2 mm) */
const DQ_Z = 150;
const DQ_S = 4.2 / BRIDGE.r;
/** ... in three, as A (the film's first frame and its last, which sees them as one painting) sees it: the near bank
 *  and its tree before it, the sky and the far cliff with the 题画 behind it (m) — so the camera's moves part them */
const DQN_Z = 190;
const DQF_Z = 60;
/** the opening crane (开): from the old plum's crown (the near sheet's mm: centre, height) back and down through the
 *  tree to OPEN as the title starts, already moving as the picture comes out of black (its speed leaving the crown, a
 *  share of the leg's mean) */
const CROWN: [number, number, number] = [95, 125, 60];
const CRANE_V0 = 1.2;
/** the storm's near and middle banks (m: bao.ts) */
const FOG_Z: [number, number] = [250, 120];
/** the sky, far behind the cliff (m) */
const SKY_Z = -4000;
/** an inner sheet's edge feather, as a share of its height on the screen */
const FEATHER = 0.02;
/** the magnification (over REF's) over which the cliff gives way to the mist as the camera passes it on the way to
 *  the plum and back (the plum's sheet takes over the frame by the end of it); from SOFT on it is drawn from coarser
 *  mips, out of focus, rather than showing its cells; the sky's (by then the moon's sheet, laid into it, covers the
 *  frame) */
const MIST: [number, number] = [2.6, 6];
const PULL_IN = 0.75;
/** the storm's far bank, just before the cliff (m: bao.ts) */
const GAPS_Z = 40;
const SOFT = 2.5;
/** the cards the sun comes onto (the cliff and the plum on its top, the range, the cloud before the cliff): lit above
 *  the light's edge, in its shade below */
const SUNLIT: Record<string, number> = { cliff: 1, top: 2, wrap: 1, foot: 1, ...Object.fromEntries(RANGES.map((R) => [R.id, 1])) };
const MIST_SKY: [number, number] = [5, 7];
/** an inner sheet's shape (painting.wgsl sheetShape): the radius of its mist's edge while it is smaller than the
 *  screen, and once it fills it with a margin (the rectangle alone), over its height on the screen 0.98 … 1.1 */
const SHAPE: [number, number] = [0.95, 2];
/** the wind on the bridge's sheet (it blows the rain to the left, and the petals up toward the cliff's top, which is
 *  up and to the left of the bridge): its direction, how fast its front crosses the tree (mm/s: the flowers in ~0.9
 *  s, the windward side first — at 360, in 0.42 s, the whole tree let go in one frame and burst like a shell), and
 *  how far behind its front a flower is gone (mm: within a frame or two) */
const WIND: V2 = [-1 / Math.hypot(1, 0.5), 0.5 / Math.hypot(1, 0.5)];
const WIND_V = 170;
const WIND_ZONE = 12;
/** the gust's front reaches the tree's first flower this long after 风 (as the camera is coming to rest on it: the
 *  slower front has done with the tree by about 送) */
const WIND_AT = 0.5;
/** the flower at the long limb's tip, whose petal falls on 梅 (the bridge's sheet, mm); the petal (its length on the
 *  sheet, mm, as the painted ones); where it hangs over the water (the sheet's mm: left of the bridge, its
 *  arch's reflection behind to the right), the frame's height there as the fall ends and as 悬 ends (sheet mm: a
 *  zoom), and where the operator holds it on the screen (frame heights from the centre, y up: left of the middle and a
 *  little above, the water and its reflection below, the arch's reflection out of focus to the right) */
const PETAL_FROM: V2 = [185.5, 65.3];
const DQ_PETAL = 1.3;
/** 报: the sun's edge sets out over the plum this long before the word, and comes to its nine flowers one after
 *  another this far apart (s: 2–3 frames) — from the trunk out; at once, all nine went red in two frames */
const BAO_SUN = [0.05, 0.11];
/** 笑: how many of the old plum's petals a breath of air lets go (choreo.ts: a few, slowly — she does not shed, she
 *  smiles; fifty-odd in a gust read as the blossom falling, a curtain call), how far its flowers stir on the sheet (mm);
 *  the buds that open on the word (the nearest to these places on the bridge's sheet, mm) — a bud to a full flower */
const SMILE_N = 4;
const SHAKE = 0.25;
const OPENING: V2[] = [[171, 82], [96, 95]];
const HANG: V2 = [226.8, 41.9];
const HANG_H: [number, number] = [66, 52];
const HANG_AT: V2 = [-0.2, 0.12];
/** ... its size on the screen as it comes to hang (px at 540 lines): it hangs that near the camera, before the bridge
 *  and its reflection out of focus (a little nearer than the near sheet) */
const HANG_PX = 120;
/** the petal's size on the screen as the operator closes on it (when: a share of the way from 梅 to the hang; px at
 *  540 lines): fast, then less fast (with the rest after the title, unhurried — a second's swoop, not a whip — and
 *  large: the fall is the shot's subject, the bridge behind it). (In shares: the rest after the title went from two
 *  seconds to one, 2026-10-21) */
const CHASE: [number, number][] = [[0.47, 50], [0.62, 85], [0.78, 105]];
/** how long the petal hangs a finger over its reflection before 风 (s) */
const HANG_S = 0.6;
/** 万山 (待到山花烂漫时; qianshan.ts): the pull-back from her goes on past the whole cliff to the range's view (VIEW),
 *  coming to rest RANGE_IN s after 烂 as her red sets out from her over it (v8: from 山花, the bloom going out over
 *  the range WAVE s; the cards' wave (qianshan) from 烂, reaching the frame's far corners — WAVE_R mm from her on the
 *  view's screen — WAVE s later; never before the light); held (v8: END, HELD_BACK) — then in the reader's breath
 *  between 时 and 她 it dives (DIVE s before 她) through the sea of cloud for the bridge's sheet (A), landing LAND s
 *  after 她: 她 is the old plum in her red, not the white */
const RANGE_IN = 0.1;
/** the pull-back sets out PULL s before 待 (the poster frame held from 报 till then). (From 0.4 s before it, the pull-back
 *  had a second to the cliff's face: the top's rock went past in streaks) */
const PULL = 0.9;
const WAVE = 1.4;
const WAVE_R = 200;
const DIVE = 1.1;
const LAND = 0.2;
/** the dive (s after it starts): half-way down and in (DIVE_EYE, m), the cloud welling up in front of the cliff; at
 *  the bridge's sheet in the white (A, a few m back: DIVE_BACK) — then settling onto it as it comes up out of the white.
 *  (At 0.42, 0.78 the white held for most of a second: a blank sheet before 她) */
const DIVE_AT: [number, number] = [0.38, 0.64];
const DIVE_EYE: Eye = { x: 30, y: 340, z: 1500, fov: FOV0, ax: 0, ay: -0.08 };
const DIVE_BACK: [number, number, number] = [0, 0, 8];
/** a range's card shows only while it is not much larger on the screen than it was painted (its scale against
 *  VIEW's, which is 1): gone over RANGE_MAG[1] times, whole under RANGE_MAG[0] — not looming dark and blurred behind
 *  the plum as the pull-back sets out with the long lens, nor as the dive passes the near ones */
const RANGE_MAG: [number, number] = [3, 6];
/** how much faster the sun's edge goes down a card's sea than its mountains (painted.ts sunAt) */
const SEA_SWEEP = 4.5;
/** how far over the sun's edge its first light is warm (m: the cliff, the near range, the clouds); the snow peaks
 *  behind, the mid range's and the far's, rose-gold all over (日照金山) while the first light lasts (the glow) */
const FIRST_LIGHT_H = 220;
const FIRST_LIGHT_PEAKS = 5000;
/** the cloud on the cliff's flanks (云锁山腰: a body just before the cliff, z m) — the range's view sees past the
 *  cliff's sheet, so its sides go into cloud — rising over WRAP_UP (s, from before the pull-back passes the whole cliff:
 *  s after 待) */
const WRAP_Z = 4;
const WRAP_UP: [number, number] = [0.15, 0.7];
/** the morning's mist at the cliff's foot (a body before the cliff, z m): its top (the card's mm) graded over FOOT[1]
 *  mm, in heaps FOOT_BILLOW mm high or low, a dome over the cliff (((x − 160) / FOOT_DOME)² mm lower away from its
 *  middle), its sides going out over FOOT_SIDE mm; from the dive + FOOT_UP[0] it wells up FOOT_UP[2] mm over FOOT_UP[1] s, over the
 *  cliff and the range behind it, as the camera goes down into it */
const FOOT_Z = 2;
const FOOT: [number, number] = [58, 26];
const FOOT_BILLOW = 11;
const FOOT_DOME = 45;
const FOOT_SIDE = 80;
const FOOT_UP: [number, number, number] = [0.05, 0.55, 300];
/** 云开: the cloud base the camera comes down out of, just before the bridge's near sheet (a body on A's screen at KAI_Z m;
 *  gaps.ts kaiField) — there once the foot's mist has the whole frame; thinning over KAI[1] s from KAI[0] s before the
 *  camera is at the sheet (DIVE_AT[1]: before that the sheet does not fill the frame), from the frame's foot up, a
 *  plain fade (no grain), drifting up KAI_UP mm/s as we come down out of it */
const KAI_Z = 200;
const KAI: [number, number] = [0.05, 0.65];
const KAI_UP = 24;
/** the bridge's sheet, let show once the cloud base is there: its mist's top (sheet mm) over the old plum's crown,
 *  held there, then (the far things under it come out of the mist over the last DQ_FAR s) over the sheet's top */
const DQ_LINE: [number, number] = [162, 262];
const DQ_FAR = 1.3;
/** the bridge's sheet out of focus behind the falling and hanging petal (mips): the bridge and the water a soft
 *  ground behind it, not their lines (in focus behind it for three seconds, the flat bridge with its striped side and
 *  the ruled ripples were the shot) */
const DQ_MACRO = 3.4;
/** the old plum flowering again in the morning, from the trunk out (its direction on the sheet) */
const BLOOM: V2 = [0.8, 0.6];
/** A′ (the bridge's sheet, mm: centre x, y, the frame's height): a breath out A_BREATH s after 丛, nearest on 笑, out
 *  again by the end — within what the three cards cover (the near one's bottom edge comes up at a height of ~168);
 *  the eye's own drift all the while (sheet mm/s: right, up) */
const A_KEYS: [number, number, number][] = [[161, 88, 164], [150, 89, 142], [159, 88, 166]];
const A_BREATH = 0.85;
const A_DRIFT: V2 = [0.55, 0.1];
/** the end: a beat after the seal the light is let go, into black by just before the film's end (s after the seal,
 *  s before the end) */
const DIM: [number, number] = [1.0, 0.04];
/** the cliff's plum opening on 俏 from the root along the branch (its direction on the plum's sheet) */
const ALONG: V2 = [-0.95 / Math.hypot(0.95, 0.3), 0.3 / Math.hypot(0.95, 0.3)];
/** the plum framed on its plane at C (m), and the camera's distance from it (m), back along the moon's line and off it
 *  so that the moon (a crescent, a tenth of the frame's height) is in the frame's upper third on the left, clear of the
 *  branches — not behind the flowers in the middle (C_MOON: where, frame heights from the centre, y up; the plum held
 *  in the middle by the lens's shift) */
const C_H = 10.5;
/** closing in on the plum through the nights (its framing's height at 只, m) */
const C_H1 = 8.0;
const C_D: [number, number] = [12, 90];
const C_MOON: V2 = [-0.52, 0.24];
/** 只把春来报: a slow push in on the flowers (the share of the distance and the framing left by 报, then by the pull-back),
 *  the field unchanged — the moon neither growing nor moving in the frame. (The dolly zoom swelled the moon behind the
 *  plum to six tenths of the frame: a white disk, read as a sun) */
const PUSH: V2 = [0.92, 0.9];
/** ... the moon's share gone into the dawn's wash by just after 报 */
const MOON_FADE = 0.7;
const BAKE = Q.has('bake');
const LIVE = new Set((Q.get('live') ?? '').split(',').filter(Boolean));
/** cards left out (a look at what each holds: &hide=fogB,gaps; `world`, the world in three dimensions; `ti`, the 题画
 *  and its seal — the covers' stills) */
const HIDE = new Set((Q.get('hide') ?? '').split(',').filter(Boolean));
/** debug, for timing: &skip=<mask> leaves parts of the world's painting out (shan.ts ShanLook.skip) */
const SKIP = Number(Q.get('skip') ?? 0);
/** the world by night (shan-lab.ts NIGHT): the light the painter gives it — from the right and a little before the
 *  face, the pillars' right edges lit, the face in shade — and the valley's mist at the foot, dense (its drift, m a
 *  second of film); its sky and its moon are the cards' */
const FOG: [number, number, number, number] = [0.02, -5, 40, 30];
/** the snow line on the range (m: the near rings ink, only the far snow peaks white; the cliff is not under it) */
const SNOW_LINE = 1800;
/** the night's look: the moon's light from the front and right (az 125°, up 32°) — so each of the cliff's pillars has
 *  a lit plane and a dark one, 墨分五色 down the face (raking from the right, az 100°, the face was one dark grey, a
 *  wall of noise) */
const NIGHT: ShanLook = { key: dirOf(125, 32), keyI: 0.9, night: 1, ownSky: false, snow: 1, fog: FOG, vanish: 1300 };

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const dot = (p: V2, d: V2) => p[0] * d[0] + p[1] * d[1];
/** the climb up the cliff (v8: the world in three dimensions), from the fall's foot on 冰 (LOW) to the top's lip
 *  (CREST): where the eye is (m) and how it looks (the lens's shift; field of view, deg) on the way — up the fall and in
 *  toward it (its tiers going down past us; the eye looking up the face), gathering speed, the lip coming down to the
 *  middle of the frame as the snow on the top is blown up over it; under the snow the frame is the plum's (C0: back on
 *  the moon's line), pushing in onto C as it clears. (It went on over the top, looking down on her and her stone, and
 *  down onto C after 枝: from over it the plum's card, flat, lay on the rock like a print; and 有、花、枝 were read over
 *  a white fog — the branch was not seen till 枝 had gone. It set out from the whole cliff, 700 m off, on 犹 and had
 *  1.7 s: a whip) */
const CLIMB: { x: number; y: number; z: number; ax: number; ay: number; fov: number }[] = [
  { x: 22, y: 200, z: 222, ax: 0.08, ay: 0.25, fov: 45 },
  { x: 32, y: 320, z: 190, ax: 0.05, ay: 0.12, fov: 46 },
];
const CREST = { x: 33, y: 366, z: 140, ax: 0.06, ay: 0.02, fov: 48 };
/** ... C0: how far back on the moon's line (× C's) and how much taller its frame (× C_H) */
const C0: V2 = [1.6, 1.35];
/** how long 冰 is held before the climb (s), and how long after 枝 it lands on C */
const CLIMB_AT = 0.45;
/** the whole cliff held still this long before 已 (s) */
const WIDE_HOLD = 0.6;
const CLIMB_LAND = 0.6;
/** 冰: a cold light down the fall as the frame comes to rest — setting out from its lip (m up) GLINT[0] s after 冰,
 *  at its foot GLINT[1] s later; its band's half-width (m) */
const GLINT = [-0.1, 0.65, 332, 40];
/** ... and till then the fall in the cliff's shade, this deep (0 … 1): lit as it comes down, 冰 is the ice catching the
 *  moon (a band of white down a fall already white was not seen) */
const ICE_DIM = 0.6;
/** ... its speed (the way measured in the log of the distance from the plum: so the frame's speed is about even all
 *  the way): up to it over the first share of the time, and not down from it — it goes into the snow at speed */
const CLIMB_EASE: [number, number] = [0.18, 0];
/** 飞雪 over the top: the snow on it blown up over its edge by the wind up the face as the camera comes to it — its
 *  front up the frame (s after 犹), the cut under it (s after 犹: the plum's card comes in with it), its tail up the
 *  frame (s after the cut): the branch there as it clears, before 花. (Held over the top for 1.5 s it was a white fog
 *  over 有、花、枝) */
const DRIFT_IN: V2 = [-0.05, 0.3];
const DRIFT_CUT = 0.47;
const DRIFT_OUT: V2 = [0.1, 0.58];
/** ... the moon kept back past the cut (s after it: from, gone — a little after the drift's tail has cleared the sky),
 *  over how far round it (× its radius); and on 到 (s before it the ink is on; it goes from … to as far after) */
const MOON_VEIL: [number, number, number] = [0.45, 1.15, 1];
/** ... and before the cut the sky (its moon) laid this far over on its sheet (mm): left and up, clear of the lines
 *  written down the frame's right over the whole cliff (飞雪迎春到, 13.3–15.4 s), and above the ridge */
const SKY_SLIDE: V2 = [-38, 18];
const MOON_RIFT: V2 = [0.45, 0.3];
/** 俏: her flowers opening along the branch from the trunk out, from and to (s about 枝[俏]) — a burst on the word
 *  (over 1.25 s from just before it, they were a slow tide: nothing happened on 俏) */
const QIAO: V2 = [-0.12, 0.55];
/** how far past the plum the land on the cliff's top reaches, from the push on — over its edge (her stone and the
 *  top in the frame), and from C — and over how far it goes (m). (It drew in over the last 1.3 s of the landing: the
 *  top behind her goes into the night as we come down to her, not in a quarter of a second, which once the landing
 *  was slow read as the mountain switched off) */
const NEAR_PAST: V2 = [60, 8];
const NEAR_SOFT = 12;
/** the paper's grain (the lab's: 1) */
const GRAIN = 0.35;
/** 万山 (v8): the pull-back's end — far out over the sea of cloud, high, a long lens, the cliff a small peak in the
 *  rings of the range a quarter up the frame, the sea below it, she on its right shoulder ((0, 1400, 10000) looking at
 *  (0, 770, −4000)); held,
 *  the camera drifting back HELD_BACK more and up HELD_UP m. The range opening out from her as the pull-back begins
 *  (the land's reach growing by OPEN_TO m over OPEN_S s — slowly at first, as OPEN_R m would grow by its whole OPEN_TO
 *  — its edge OPEN_SOFT of the growth softer than NEAR_SOFT); the brush's dab growing with it */
const END: Eye = { x: 0, y: 1400, z: 10000, fov: (14 * Math.PI) / 180, ax: 0, ay: -0.045 };
/** ... on the way: the cliff face on, from under its top — looking up a little at her on it, the face towering, its
 *  top edge against the range (from over it the top's snow read as a roof) (m) */
const FACE = [0, 260, 2300];
const HELD_BACK = 0.02;
const HELD_UP = 12;
/** ... and trucking right (m): the near masses sliding over the far */
const HELD_RIGHT = 160;
const OPEN_TO = 60000;
const OPEN_R = 20;
const OPEN_S = 1;
const OPEN_SOFT = 0.35;
/** ... and never short of this many times the camera's distance from her (from the poster frame close on her, the
 *  reach grew slower than the frame widened: her stone floated alone in the sky) */
const OPEN_CAM = 1.6;
/** the haze (m: how far off a thing is a third as dark) by the dawn, and at END */
const HAZE: [number, number] = [12000, 22000];
/** the sea of cloud's top (m), and on the dive (她), risen in SEA_UP s */
const SEA_TOP: V2 = [110, 1600];
/** ... its billows' size (m) at END */
const SEA_BILLOW = 190;
const SEA_UP = 1;
/** where her red sets out from over the range (the plum's root, x and z, m) and how far it has gone at the wave's end */
const ROOT: V2 = [41.2, 8];
const RED_R = 30000;
/** ... and climbing the slopes up out of the cloud over this long from 山[花] (s): 烂漫, the slopes filling */
const RED_UP = 2.0;
/** over the cloud sea, from the pull-back on, the horizon left to the paper up to this far over the level (rad) */
const HORIZON = 0.04;
/** the cards the world stands in for while it is in the film: the range's four sheets, the cloud on the cliff's flanks
 *  and at its foot */
const WORLD_OFF = new Set(['wrap', 'foot', ...RANGES.map((R) => R.id)]);
/** (debug) the camera put at x,y,z looking at tx,ty,tz with field of view fov (deg): &eye=120,360,80,41.2,346.3,8,30 */
const DEBUG_EYE = ((): Eye | null => {
  const v = (Q.get('eye') ?? '').split(',').map(Number);
  if (v.length < 6 || v.some(Number.isNaN)) return null;
  const [x, y, z, tx, ty, tz, fov = 35] = v;
  return { x, y, z, fov: (fov * Math.PI) / 180, ax: (tx - x) / (z - tz), ay: (ty - y) / (z - tz) };
})();
/** 风's knock on the camera: its roll at the height (rad; − the picture clockwise: the gust from the right shoves the
 *  camera's top to the left), and its course s s after the hit — up in 0.07 s, back through level at 0.3 s, a tenth
 *  past it, still by 0.8 s */
const KNOCK = (-1.4 * Math.PI) / 180;
const knock = (s: number) =>
  s <= 0 ? 0 : s < 0.07 ? 1 - (1 - s / 0.07) ** 3 : Math.exp(-(s - 0.07) / 0.2) * Math.cos((Math.PI / 0.46) * (s - 0.07)) * (1 - smooth(0.6, 0.8, s));
/** the rise through the storm (送 … 到): the camera swaying in the wind, its roll at most (rad; × 1.8 in 飞雪's gust) */
const SWAY = (0.45 * Math.PI) / 180;

/** a front sweeping a sheet (its mm): along dir, now at `at` along it, a cell taken from its end all the way back
 *  over `zone` mm behind it */
interface Sweep {
  dir: V2;
  at: number;
  zone: number;
}

/** a painting: its plan (the levels it takes of it), the card each level lies on, each level's clock (its time is
 *  (film t − t0) × rate), what sweeps it off the paper (or onto it) and how ragged, how much of it shows (0: not
 *  drawn), while it is live (film s: built as the window opens, or on a seek into it; freed after) */
interface SheetDef {
  id: string;
  make: () => FramePlan;
  levels?: string[];
  card: (level: string) => string;
  clock: (level: string) => { t0: number; rate: number };
  sweeps?: (level: string, t: number) => { fronts: Sweep[]; dry?: boolean; rag?: number } | null;
  alpha?: (level: string, t: number) => number;
  /** a level shaken on its card (sheet mm): its flowers trembling in a gust against the still wood */
  shake?: (level: string, t: number) => V2 | null;
  live: [number, number];
}

/** a card: its plane; how much its paintings show, and how much of what lies behind them their painted part hides;
 *  its body (a mask over a box of its sheet, mm), how much it hides (default as much as the paintings show: the
 *  cliff's keeps hiding the sky as the cliff gives way to the mist, so the mist is paper, not sky) and its rim's share
 *  at t; a sheet laid into the cards behind it (its sheet's box, the sizes on the screen over which it shows, and over
 *  which its edge goes from mist to the rectangle — default as it comes to fill the screen) and the card whose levels
 *  give way to it where it shows */
interface CardDef {
  id: string;
  card: Card;
  opacity: (t: number, e: Eye) => number;
  hides?: (t: number, level: string) => number;
  /** how much a level's ink hides the flights layer (the rain behind the near tree) */
  overRain?: (t: number, level: string) => number;
  body?: { box: Box; res: number; f: (x: number, y: number) => [number, number]; k?: (t: number, e: Eye) => number; rim?: (t: number) => number; th?: (t: number) => number; grain?: number; band?: number | ((t: number) => number); shift?: (t: number) => V2; inkGoes?: boolean; occludes?: boolean };
  /** a sheet laid in at another scale: shown by its size on the screen (fade), or as `gate` says at t given that */
  inset?: { sheet: Box; fade: [number, number]; shape?: [number, number]; over?: string; mist?: (t: number) => number; box?: (t: number) => Box | null; gate?: (t: number, k: number) => number; feather?: (t: number) => number };
  /** mips added to its levels (out of focus) */
  lod?: (e: Eye, t: number) => number;
  /** its levels laid this far over on its sheet at t (mm) */
  slide?: (t: number) => V2;
  /** where the sun's edge lies on the screen for it (mm, y up: the light's level in the world at its depth) — default
   *  the frame's (the cliff's) */
  edge?: (t: number, e: Eye) => number | undefined;
  /** how far over the sun's edge the first light's warmth reaches for it (mm on the screen) */
  glow?: (e: Eye) => number;
  /** laid in among the world's depths this much nearer than its plane (m): the storm's far bank before all of the
   *  cliff (the ice fall stands out from the face past the card's 40 m, and showed through the cloud, a pale column) */
  nearer?: number;
  /** how much a flash behind the storm lights its ink through (Look.bolt: the far bank all but gone to light, the near
   *  one's cores a silhouette) */
  lit?: number;
}

type Level = LiveLevel | BakedLevel;

interface LiveSheet {
  def: SheetDef;
  plan: FramePlan;
  /** the levels it takes; their levels ((&bake) null until a bake is loaded or made) */
  plans: LevelPlan[];
  levels: (Level | null)[];
  loading?: Promise<void>;
}

/** the film time at which a rising curve f reaches v, between a and b (bisection) */
function when(f: (t: number) => number, v: number, a: number, b: number) {
  if (f(a) >= v) return a;
  if (f(b) < v) return b;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (f(m) < v) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** a monotone cubic through keys (t, v) (Fritsch–Carlson), held past its ends */
function pchip(keys: [number, number][], ends?: [number, number]) {
  const n = keys.length, t = keys.map((k) => k[0]), v = keys.map((k) => k[1]);
  const d = t.slice(1).map((x, i) => (v[i + 1] - v[i]) / (x - t[i]));
  const m = t.map((_, i) => (i === 0 ? (ends ? ends[0] : d[0]) : i === n - 1 ? (ends ? ends[1] : d[n - 2]) : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (x: number) => {
    if (x <= t[0]) return v[0];
    if (x >= t[n - 1]) return v[n - 1];
    let i = 0;
    while (x > t[i + 1]) i++;
    const h = t[i + 1] - t[i], s = (x - t[i]) / h;
    return (2 * s ** 3 - 3 * s * s + 1) * v[i] + (s ** 3 - 2 * s * s + s) * h * m[i] + (-2 * s ** 3 + 3 * s * s) * v[i + 1] + (s ** 3 - s * s) * h * m[i + 1];
  };
}

/** a box's extent along a direction (mm) */
function span(b: Box, d: V2): [number, number] {
  const c = ([[b.x0, b.y0], [b.x0 + b.w, b.y0], [b.x0, b.y0 + b.h], [b.x0 + b.w, b.y0 + b.h]] as V2[]).map((p) => dot(p, d));
  return [Math.min(...c), Math.max(...c)];
}

/** a front putting a level on the paper along u (unit), from its near edge at t0 to its far edge at t1: cells develop
 *  as it passes, over `zone` mm (a front taking it back along −u, receding) */
function develop(box: Box, u: V2, t0: number, t1: number, zone: number, t: number, e: Ease = ease.inOutSine): Sweep {
  const [a, b] = span(box, u), s = a - zone + (b - a + zone) * e(clamp01((t - t0) / (t1 - t0)));
  return { dir: [-u[0], -u[1]], at: -s, zone };
}

export class YongmeiPainted implements Scene {
  readonly id = 'yongmei-painted';
  private gpu!: Gpu;
  private kit!: PaintKit;
  private painting!: PaintingPass;
  private layer!: TextLayer;
  private atlas!: BodyAtlas;
  private flights!: Flights;
  private choreo!: Choreo;
  /** the 题画 and its seal on the bridge's sheet (inscription.ts) */
  private ti!: Inscription;
  /** the line being read, written at the frame's foot (subtitles.ts); 蛤粉 rather than 墨 at t (0 … 1) */
  private subs!: Subtitles;
  private subFen: (t: number) => number = () => 0;
  /** the world in three dimensions (shan.ts; films/busuanzi-yongmei/docs/shots/v8.md), and while it is in the film (film s) */
  private shan!: Shan;
  private world: (t: number) => boolean = () => false;
  private drawn: (t: number) => boolean = () => false;
  private defs: SheetDef[] | null = null;
  private cards: CardDef[] = [];
  private bodies = new Map<string, BodyRect>();
  private live = new Map<string, LiveSheet>();
  private cam: (t: number) => Eye = () => REF;
  /** the 题画's weight on the bridge's sheet beyond the sheet's own */
  private writK: (t: number) => number = () => 1;
  /** 报: the sun's edge over the plum on its own line — toward the trunk, its place along it, its width (screen mm) —
   *  while it goes from flower to flower; else null */
  private baoSun: (t: number, e: Eye) => [number, number, number, number] | null = () => null;
  /** whether the cliff's foot mist has the whole frame at t, seen by e (the roll's margins mx, my) */
  private footCovers: (t: number, e: Eye, mx?: number, my?: number) => boolean = () => false;
  private cost = { sec: -1, ms: 0, frames: 0, cells: 0 };
  /** (&bake) the bakes being loaded or made, one after another */
  private queue: Promise<void> = Promise.resolve();

  async init(gpu: Gpu) {
    this.gpu = gpu;
    this.kit = await PaintKit.load(gpu);
    this.painting = new PaintingPass(this.kit);
    this.layer = new TextLayer(gpu.device, 1280, 720);
    this.atlas = new BodyAtlas(gpu.device, 4096, 4096);
    this.flights = await Flights.create(this.kit);
    this.ti = new Inscription(gpu, Q);
    await this.ti.init();
    this.subs = new Subtitles(gpu);
    await this.subs.init();
    this.shan = await Shan.create(gpu);
  }

  /** the cards, the sheets, their clocks and the camera, from the film's cues (once) */
  private setup(film: Film) {
    if (this.defs) return;
    this.ti.setup(film);
    this.subs.setup(film);
    const c = (r: string, o = 0) => film.cues.t(r, o);
    const hit = (r: string) => c(`${r}!`, -1 / film.fps);
    const end = film.duration;
    // the subtitles' colour by the sky under them (the frame's upper right): 墨 over the dusk's water, 蛤粉 as the
    // storm comes over 雨 and through the night, 墨 again as the dawn whitens the sky under 春来
    this.grainK = (t) => 1 - 0.65 * smooth(c('送', -0.2), c('归'), t) * (1 - smooth(c('迎春[到]', -0.3), c('迎春[到]', 0.4), t));
    this.subFen = (t) => smooth(c('风', 0.55), c('风', 0.85), t) * (1 - smooth(c('只', 1.1), c('只', 1.6), t));

    // ---- the cards, nearest first
    const cliff = new Card(0);
    // (on 迎: the frame the storm cracks in, down the 百丈冰; on 到: the frame it breaks in, the 百丈冰 in its middle)
    const CRACK = cliff.aim(168, 109, 94), BREAK = cliff.aim(164, 121, 106);
    const nine = yameiAnchor();
    const top = new Card(TOP_Z, nine, [PLUM_AT[0] - 1.2, PLUM_AT[1] + 3.1], S_TOP);
    const dq = new Card(DQ_Z, BRIDGE.c, BRIDGE_AT, DQ_S), A = dq.aim(160, 90, 160), eA = eyeOf(A);
    const dqN = dq.alike(eA, DQN_Z), dqF = dq.alike(eA, DQF_Z), kaiC = Card.seenBy(eA, KAI_Z);
    const sky = new Card(SKY_Z);
    const fogA = new Card(FOG_Z[0]), fogB = new Card(FOG_Z[1]);
    // the range (万山): its sheets laid out as its view sees them, each at its depth; the cloud on the cliff's flanks
    const ranges = RANGES.map((R) => ({ R, card: Card.seenBy(VIEW, R.z) }));
    const wrapC = new Card(WRAP_Z);
    const [px, py] = top.world(nine);
    // the storm's cloud: from the wind until the sky clears on 百; the paper is mist while the camera rises, the cliff
    // and the sky behind it veiled until they show through the cloud on 迎春到
    const clouds = (t: number) => film.p('clouds', t);
    const veil = (t: number) => film.p('veil', t);
    // (the cliff itself is behind the storm from tGap0: drawn, hidden but where the storm has opened)
    const gapsC = new Card(GAPS_Z), tGap0 = c('归>', 0.5);
    // (待到山花烂漫时: the pull-back from her to the range's view, at rest as her red sets out over it; held; on 她 the
    // dive through the sea for the bridge's sheet, landing on it at tEnd)
    const tMega = c('烂', RANGE_IN), tDive = c('她', -DIVE), tEnd = c('她', LAND);
    // (冰 held, then the climb)
    const tClimb = hit('冰') + CLIMB_AT, tCut = c('犹', DRIFT_CUT);
    // (the sky and its moon gone white where the blown snow is thickest, over the climb's cut: seen through it, the
    // moon jumped across the frame)
    const snowed = (t: number) => smooth(tCut - 0.2, tCut - 0.05, t) * (1 - smooth(tCut + 0.06, tCut + 0.3, t));
    // (... and under the cut, a last of the snow held over the moon where the plum's frame has it: the sky comes back
    // first, the moon after, slowly, out of the snow — it came back with the sky, jumped across the frame)
    // (and on 到, as the storm's far bank tears open round it in a few frames: the moon let come out of the sky over
    // half a second, not pop out of the rift)
    const tB = c('迎春[到]');
    // (the sky — and its moon — laid further left and up until the climb's cut, where the snow hides the sky: over the
    // whole cliff the moon stood up against the lines written down the frame's right (subtitles.ts); under the cut it
    // is back where the plum's frame has it, on the moon's line)
    const skySlide = (t: number): V2 => (t < tCut ? SKY_SLIDE : [0, 0]);
    const moonVeil = (t: number) =>
      t < tB + 1 ? smooth(tB - MOON_RIFT[0] - 0.15, tB - MOON_RIFT[0], t) * (1 - smooth(tB - MOON_RIFT[1], tB + MOON_RIFT[1], t))
      : smooth(tCut - 0.1, tCut - 0.02, t) * (1 - smooth(tCut + MOON_VEIL[0], tCut + MOON_VEIL[1], t));
    this.veilAt = (t, e) => {
      const k = moonVeil(t);
      const [sx, sy] = skySlide(t), r = k > 0.001 ? sky.onScreen(e, { x0: MOON[0] + sx, y0: MOON[1] + sy, w: MOON_R, h: 0 }) : null;
      return r ? [r.x0, r.y0, MOON_VEIL[2] * r.w, k] : undefined;
    };
    const footC = new Card(FOOT_Z), FOOT_BOX: Box = { x0: -320, y0: -260, w: 960, h: 330 };
    const footHeap = (x: number) =>
      FOOT_BILLOW * (1.3 * Math.abs(Math.sin(x / 11 + 3 * fbm(x / 45, 2.3, 852, 2))) ** 0.7 - 0.65 + 0.7 * (fbm(x / 25, 1.3, 851, 2) - 0.5)) - ((x - 160) / FOOT_DOME) ** 2;
    const footSides = (x: number) => smooth(FOOT_BOX.x0, FOOT_BOX.x0 + FOOT_SIDE, x) * smooth(FOOT_BOX.x0 + FOOT_BOX.w, FOOT_BOX.x0 + FOOT_BOX.w - FOOT_SIDE, x);
    const footField = (x: number, y: number): [number, number] => [(1 - smooth(FOOT[0] - FOOT[1], FOOT[0], y - footHeap(x))) * footSides(x), 0];
    const footUp = (t: number) => FOOT_UP[2] * ease.inOutSine(clamp01((t - tDive - FOOT_UP[0]) / FOOT_UP[1]));
    // (云锁山腰: over the cliff's sheet's sides, billowing up its flanks from the mist at its foot, rising as the pull-back
    // comes to the whole cliff — out of it, the sheet's edges would show)
    // (two mounds of cloud, one over each of the sheet's edges, their tops in rounded heaps; mist, thinning upward)
    const WRAP_BOX: Box = { x0: -140, y0: -40, w: 610, h: 190 };
    const WRAP: V2[][] = [
      [[-140, 24], [-96, 50], [-58, 82], [-28, 110], [-8, 130], [14, 133], [32, 108], [56, 72], [82, 40], [104, 24]],
      [[214, 24], [244, 40], [268, 62], [288, 88], [306, 101], [330, 103], [352, 88], [382, 64], [424, 42], [470, 24]],
    ];
    const lerpPts = (P: V2[], x: number) => {
      if (x <= P[0][0] || x >= P[P.length - 1][0]) return 24;
      let i = 1;
      while (x > P[i][0]) i++;
      const u = (x - P[i - 1][0]) / (P[i][0] - P[i - 1][0]);
      return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u * u * (3 - 2 * u);
    };
    const wrapTop = (x: number) => {
      const h = Math.max(lerpPts(WRAP[0], x), lerpPts(WRAP[1], x)), k = smooth(24, 60, h);
      return h + k * (6 * Math.abs(Math.sin(x / 7 + 2.5 * fbm(x / 26, 0.7, 861, 2))) ** 0.7 + 5 * (fbm(x / 20, 1.7, 862, 3) - 0.5));
    };
    const wrapField = (x: number, y: number): [number, number] => [smooth(2, -14, y - wrapTop(x) + 3 * (fbm(x / 9, y / 6, 863, 2) - 0.5)), 0];
    const wrapUp = (t: number) => -120 * (1 - ease.inOutSine(clamp01((t - c('待', WRAP_UP[0])) / WRAP_UP[1])));
    const cliffVeil = (t: number) => veil(t) * (1 - smooth(tGap0, tGap0 + 0.1, t));
    // (v8: from tGap0, when the storm's far bank already hides the cliff, the cliff is the world in three dimensions,
    // and its card — with all that is painted on it — is off; the sky and the moon stay cards behind it; through the push
    // onto the top, C and the dolly zoom, the cliff's top under the plum; the pull-back to the range (万山) and held on it;
    // the dive, the sea of cloud rising over the range, until the foot's cloud has the whole frame (armed))
    const world = (t: number) => t >= tGap0 && t < armed();
    this.world = world;
    // (drawn only once the far bank's rift opens on 迎: before it the storm hides every pixel of it, the flash too — a
    // still with it and one without were the same to the bit — and it was a tenth of the render)
    this.drawn = (t) => world(t) && t >= c('迎', -0.06);
    this.tDive = tDive;
    const tG = hit('冰') + GLINT[0];
    this.glintAt = (t) => {
      const u = (t - tG) / GLINT[1];
      const y = u <= 0 ? 1e4 : u >= 1 ? -1e4 : GLINT[2] * (1 - u) - GLINT[3] * u;
      return [y, GLINT[3], u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0, ICE_DIM];
    };
    const tD = [c('犹', DRIFT_IN[0]), c('犹', DRIFT_IN[1]), tCut + DRIFT_OUT[0], tCut + DRIFT_OUT[1]];
    this.driftAt = (t) => (t <= tD[0] || t >= tD[3] ? 0 : t < tD[1] ? (t - tD[0]) / (tD[1] - tD[0]) : t < tD[2] ? 1 : 1 + (t - tD[2]) / (tD[3] - tD[2]));
    // (from the push on, the land beyond the cliff's top goes into the night a little past her: on the moon's line it
    // would stand between her and the moon (the sky is the cards'))
    // (on the pull-back it opens out from her, ring by ring, out to the farthest range: measured from where the camera
    // set out — so at first just as before — not from the camera: going back from the cliff, its face all as far off,
    // the face came in at once; from a point near her the rock fills in behind her, then the rings go out from her)
    const tPull = c('待', -PULL), tLan = c('山[花]');
    const reach = (t: number, e: Eye) => Math.hypot(e.x - px, e.y - py, e.z - TOP_Z) + NEAR_PAST[0] + (NEAR_PAST[1] - NEAR_PAST[0]) * smooth(tCut - 0.05, tCut + 0.05, t);
    let reach0 = NaN, from: V3 | undefined;
    // (the earth's shadow: from 只 down the range from over its highest peaks (only the snow peaks lit first), down to
    // the light's own line on the cliff as the sun comes to her on 报, then with it down the cliff (ye: the height in the
    // world over which the cards are lit) — so her stone is lit as her card is)
    const shadowTop = (t: number, ye: number) => Math.max(ye, 3500 * (363 / 3500) ** ((t - c('只')) / (hit('报') - c('只'))));
    this.worldAt = (t, e, ye) => {
      const k = smooth(tClimb, tClimb + 0.8, t);
      let vanish = k > 0 ? Math.exp((1 - k) * Math.log(1e7) + k * Math.log(reach(t, e))) : 1e7, vanishSoft = k > 0 ? NEAR_SOFT : undefined;
      let vanishFrom: V3 | undefined;
      if (t >= tPull) {
        if (!from) {
          const q = this.cam(tPull);
          [reach0, from] = [reach(tPull, q), [q.x, q.y, q.z]];
        }
        const r = Math.max(reach0 + OPEN_R * ((OPEN_TO / OPEN_R) ** ease.inSine(clamp01((t - tPull) / OPEN_S)) - 1), OPEN_CAM * Math.hypot(e.x - px, e.y - py, e.z - TOP_Z));
        [vanish, vanishSoft, vanishFrom] = [r, NEAR_SOFT + OPEN_SOFT * (r - reach0), from];
      }
      const u = clamp01((t - tPull) / (tMega - tPull)), w = clamp01((t - tLan) / WAVE);
      return {
        vanish, vanishSoft, vanishFrom, shadowTop: shadowTop(t, ye), marks: [4.5 + 1.5 * ease.inOutSine(u), 1, 1, 1],
        // (the haze deepening as the range opens: the near rings' ink heavier, the rings told apart by it)
        haze: u > 0 ? HAZE[0] + (HAZE[1] - HAZE[0]) * ease.inOutSine(u) : undefined,
        red: t >= tLan ? [ROOT[0], ROOT[1], RED_R * w ** 1.6, 1] : undefined,
        redClimb: ease.outSine(clamp01((t - tLan) / RED_UP)),
        horizon: [smooth(tPull, tPull + 0.6, t), HORIZON],
        // (the range painted as seen over the sea from the pull-back on: till then it is gone into the night)
        yuan: t >= tPull ? 1 : 0,
        // (她: the sea of cloud rising, swallowing the red range, the camera diving into it: white once it is over the eye)
        // (its billows heaped higher as the range opens out: from END, at 110 m, the sea was a white plane)
        sea: [SEA_TOP[0] + (SEA_TOP[1] - SEA_TOP[0]) * ease.outQuad(clamp01((t - tDive) / SEA_UP)), 0, 110 + (SEA_BILLOW - 110) * smooth(tPull, tMega, t), 1],
      };
    };
    // (how much of the cliff shows as the camera passes it (MIST); on the pull-back from the plum to the whole cliff,
    // which crosses MIST in a few frames, it comes out of the mist over PULL_IN s from the moment it begins to)
    let tOut = NaN;
    // (its body, hiding what is behind it, comes in `body` times faster than its ink: so on the pull-back it comes out
    // of the mist over the range, not seen through, the range's snow and its rock one over the other)
    const cliffMist = (t: number, e: Eye, body = 1) => {
      const k = 1 - smooth(MIST[0], MIST[1], cliff.mag(e));
      if (t < c('待', -PULL) || t > tMega) return k;
      if (Number.isNaN(tOut)) {
        tOut = tMega;
        for (let u = c('待', -PULL); u < tMega; u += 1 / 240) if (cliff.mag(this.cam(u)) < MIST[1]) { tOut = u; break; }
      }
      return Math.min(k > 0 ? 1 : 0, smooth(tOut - 0.05, tOut + PULL_IN / body, t));
    };
    // (a card the camera is passing fades)
    const near = (cd: Card, e: Eye) => smooth(40, 110, e.z - cd.z);
    // 暴: the near banks' ink laid over what is behind them (积墨: they hide nothing, the camera's rise parting them),
    // the far one hiding all of the cliff — until the storm breaks (迎 → 到): then they crack down the 百丈冰 (the
    // axis of its sheet, x 160), a long thin line at once, and tear open out to either side, their thin parts before
    // their cores, their ink going with them (bao.ts). Where the crack is is reckoned as the camera sees it on 迎, so
    // the three banks' cracks lie over one another (the near ones hide nothing, but their ink over the far one's crack
    // would dim the ice in it); by 到, when they are open, they have slid apart
    const storm = (t: number) => film.p('storm', t);
    const eC = eyeOf(CRACK);
    const rift = (card: Card) => (x: number, y: number) => {
      const [X, Y] = card.world([x, y]), r = eC.z / (eC.z - card.z);
      const cx = (eC.x + (X - eC.x) * r) / K + 160, cy = (eC.y + (Y - eC.y) * r) / K + 15;
      // (a crack, not ruled: wandering a little, jagged; on the ice the whole way — off it, it would show the dark rock)
      // (straighter, and all but the frame's height at once — on 迎 a blade of light down the ice, not a short
      // crooked thread in the middle opening toward its ends: a white worm. But torn, not ruled: dead straight and of
      // one width the frame's height, held by nothing, it read as the screen tearing — so jagged, narrower toward its
      // ends, and the cloud holding across it here and there a moment longer)
      const wx = 9 * (fbm(cy / 40, 0.5, 871, 3) - 0.5) + 4 * (fbm(cx / 10, cy / 10, 872, 3) - 0.5) + 2.5 * (fbm(cy / 3.5, cx / 6, 873, 2) - 0.5);
      const hold = 0.025 * smooth(0.56, 0.7, fbm(cy / 11, 1.7, 875, 2));
      return clamp01(Math.abs(cx + wx - 160) / 110 + (0.02 * Math.abs(cy - 112)) / 70 + hold);
    };
    // (the rift's edge a few mm of thinning cloud, hardly any grain in it: wet cloud pulled apart, not a hole cut out
    // nor a dry brush's broken edge). The near banks hold until 迎's line has darted open in the far one (storm 0.06):
    // their order runs the whole height along the crack's axis, and opening with the far one's thin line they left a
    // pale column the frame's height round it. (held only to 0.02 — the line straight and thin now, it cuts through
    // the near banks' ink with the far one's on 迎, a blade the frame's height; held longer, their ink over it left a
    // short stub of it showing)
    const NEAR_HOLD = 0.02;
    // (and the far one's opening hard-edged while 迎's line is thin, softening as it tears (春): its soft band (BAO_BAND)
    // half opened the cloud for 20 mm either side of the axis the frame's whole height — the ice behind showed through
    // as a pale column round the line)
    const farBand = (t: number) => 0.02 + (BAO_BAND - 0.02) * smooth(0.05, 0.25, storm(t));
    const held = (id: BaoId, q: number) => (id === 'baoF' ? q : Math.max(0, q - NEAR_HOLD) / (1 - NEAR_HOLD));
    const bank = (id: BaoId, card: Card, res: number): CardDef['body'] => ({ box: BAO[id].box, res, f: baoField(id, rift(card)), th: (t) => baoAt(held(id, storm(t)), baoBand(id)), grain: 0.15, band: id === 'baoF' ? farBand : baoBand(id), inkGoes: true, occludes: id === 'baoF' });
    const sheet: Box = { x0: 0, y0: 0, w: 320, h: 180 };
    // (the bridge's sheet, which the dive nears, kept out from the pull-back until it is down in the sea — it comes
    // out of the white as the camera comes down)
    const tD0 = tDive;
    // (云开: once the foot's mist has the whole frame (footCovers — nothing behind it shows), the cloud base and the
    // bridge's sheet behind it are there; the cloud base opens from the frame's foot, the old plum coming up through
    // it; the sheet's top a mist over the crown till late (dqTopAt))
    this.footCovers = (t, e, mx = 0, my = 0) => {
      const dome = ((FOOT_BOX.w / 2 - FOOT_SIDE) / FOOT_DOME) ** 2;
      const line = footC.onScreen(e, { x0: FOOT_BOX.x0 + FOOT_SIDE, y0: FOOT[0] - FOOT[1] - FOOT_BILLOW - 4 - dome + footUp(t), w: FOOT_BOX.w - 2 * FOOT_SIDE, h: 1e-3 });
      return !!line && line.y0 >= SCREEN.h + my + 1 && line.x0 <= -mx && line.x0 + line.w >= SCREEN.w + mx;
    };
    let tArm = NaN;
    const armed = () => {
      if (Number.isNaN(tArm)) {
        tArm = tDive + 1.5;
        for (let u = tDive; u < tDive + 1.5; u += 1 / 240) if (this.footCovers(u, this.cam(u))) { tArm = u; break; }
      }
      return tArm;
    };
    // (held over the old plum's crown until the sheet's top is over the frame's, then let go)
    // (the range: from the pull-back until the cliff and the sky behind the bridge's sheet are let go; a card the camera
    // passes fades; out of focus while it is much larger than it was painted; the sun's edge where its level in the world
    // is at the card's depth — down to the sea's top; then on down the card's sea, faster (SEA_SWEEP: the sea under a
    // mountain on its card is the sea's top nearer us), so the light crosses the sea toward us)
    const gone = c('中', 1.6);
    const sunAt = (t: number, e: Eye, z: number) => {
      const ye = K * 136 * (1 - film.p('light', t)), y = ye > SEA_Y ? ye : SEA_Y - SEA_SWEEP * (SEA_Y - ye);
      return 90 + (90 / Math.tan(e.fov / 2)) * ((y - e.y) / (e.z - z) - e.ay);
    };
    const firstLight = (e: Eye, z: number, h = FIRST_LIGHT_H) => (h * 90) / Math.tan(e.fov / 2) / Math.max(1, e.z - z);
    const rangeCard = (R: (typeof RANGES)[number], card: Card): CardDef => ({
      id: R.id, card, opacity: (t, e) => (t > c('待', -PULL) && t < gone ? 1 : 0) * near(card, e) * (1 - smooth(RANGE_MAG[0], RANGE_MAG[1], card.scale(e))),
      body: { box: R.box, res: R.z > 0 ? 0.3 : 0.35, f: qianshanBody(R) },
      lod: (e) => Math.max(0, Math.log2(card.scale(e) / 1.5)),
      edge: (t, e) => sunAt(t, e, card.z), glow: (e) => firstLight(e, card.z, R.z < 0 ? FIRST_LIGHT_PEAKS : FIRST_LIGHT_H),
    });
    const dqTopAt = (t: number) => DQ_LINE[0] + (DQ_LINE[1] - DQ_LINE[0]) * ease.inOutSine(clamp01((t - (tEnd - 0.55)) / 0.45));
    // the bridge's sheet's three cards, each laid into what is behind it as the one sheet was: the near one's bank
    // hiding the water behind it, the far one's whole sheet hiding the world (the 题画 is on it). Out of focus behind
    // the petal as it comes close, like a macro lens, the farther the more: the focus pulled to it as it falls (it is
    // at the near card's depth), snapped back on 风
    // (pulled at once as the operator goes for the petal; on 风 half way back as we are blown back to the tree — the
    // tree in focus, the bridge behind it still soft — and gone as we rise)
    const macro = (t: number) => DQ_MACRO * smooth(c('梅', 0.9), c('梅', 1.9), t) * (1 - 0.6 * smooth(hit('风'), hit('风') + 0.3, t)) * (1 - smooth(c('送', -0.2), c('送', 0.4), t));
    // (gone under the storm as the cliff breaks through: from below the cliff its rectangle would sit at the cliff's
    // foot, the dusk's pale sky and the title on it, in the night)
    const dqCards: CardDef[] = ([['dqN', dqN, 0], ['dq', dq, 1], ['dqF', dqF, 1.4]] as const).map(([id, card, blur]) => ({
      id, card, opacity: (t: number) => (t <= tD0 ? 1 - smooth(c('迎'), c('迎春[到]'), t) : t < armed() ? 0 : 1),
      body: id === 'dqN' ? { box: WASHES.an, res: 0.25, f: bankBody() } : id === 'dqF' ? { box: sheet, res: 4, f: () => [1, 0] as V2 } : undefined,
      // (its edge mist as we rise off it: it goes out at the frame's foot as a painting in the storm, not a framed
      // rectangle. Not before: held on the tree, the frame reaches into the mist's margin — the storm behind the far
      // sheet would show through it in soft pale blots)
      inset: {
        sheet, fade: [0.22, 0.4],
        // (gone to mist fast as the rise sets out, its rectangle's own edge feathered wide meanwhile: half way to the
        // mist its straight top and left edges stood in the frame's upper left, a pale panel over the storm)
        mist: (t) => (t < tD0 ? smooth(c('送', -0.15), c('送', 0.2), t) : 1 - smooth(tEnd - 0.5, tEnd, t)),
        feather: (t) => (t < tD0 ? 1 + 10 * smooth(c('送', -0.15), c('送', 0.05), t) : 1),
        // (the box's mist is half at 0.775 of its half height up: sheetShape, R 0.95)
        box: (t) => (t > tD0 && t < tEnd ? { x0: -240, y0: -60, w: 800, h: 60 + Math.max(0, (dqTopAt(t) + 6.75) / 0.8875) } : null),
      },
      lod: blur ? (_: Eye, t: number) => blur * macro(t) : undefined,
      // (the near sheet's tree before what lies behind it: in the dusk's rain the most of the rain behind its wood; in
      // the morning the thickets at its foot behind its trunk and rock, not painted over them — 3: as its ink is dark,
      // steeply (painting.wgsl HIDE_K), so the thickets' red stays out of its wet, paler wood)
      ...(id === 'dqN' ? {
        hides: (t: number, l: string) => (t > tD0 && l === 'shu' ? 3 : 0),
        overRain: (t: number, l: string) => (t < c('梅') && (l === 'shu' || l === 'hua') ? 0.85 : 0),
      } : {}),
    }));
    const kaiQ = (t: number) => ease.outQuad(clamp01((t - Math.max(armed(), tDive + DIVE_AT[1] - KAI[0])) / KAI[1]));
    this.cards = [
      ...ranges.filter(({ R }) => R.z > FOG_Z[0]).map(({ R, card }) => rangeCard(R, card)),
      { id: 'fogA', card: fogA, opacity: (t, e) => clouds(t) * near(fogA, e), body: bank('baoN', fogA, 0.4), lit: 0.15 },
      {
        id: 'kai', card: kaiC, opacity: () => 0,
        body: { box: KAI_BOX, res: 2, f: kaiField, k: (t) => (t > tDive && t >= armed() && kaiQ(t) < 1 ? 1 : 0), th: (t) => kaiAt(kaiQ(t)), grain: 0, shift: (t) => [0, KAI_UP * Math.max(0, t - armed())] },
      },
      ...dqCards.slice(0, 2),
      { id: 'fogB', card: fogB, opacity: (t, e) => clouds(t) * near(fogB, e), body: bank('baoM', fogB, 0.6), lit: 0.55 },
      dqCards[2],
      // the storm's far bank, at the cliff: the camera climbs beside it in the dark; it breaks on 迎 → 到, the moonlit
      // cliff coming through its rifts
      { id: 'gaps', card: gapsC, opacity: (t) => clouds(t), body: bank('baoF', gapsC, 1), nearer: 200, lit: 0.9 },
      // (over the world its painted part hides what is behind it: the snow's 蛤粉 there would be on the face, over its
      // ink — but for its flowers' white, which would hide their dye laid after them, and the dye itself: its rim, run
      // past the white, hid the night sky and showed the bare paper — a pink glow round each dark red flower; the
      // dye is laid over all the white anyway)
      {
        id: 'top', card: top, opacity: () => 1, hides: (t, l) => (world(t) && l !== 'hua' && l !== 'ran' ? 1 : 0), body: { box: sheet, res: 0.3, f: yameiBody() },
        // (from the climb till 只 not by its size: under the blown snow over the top)
        inset: { sheet, fade: [0.07, 0.2], over: 'cliff', gate: (t, k) => (t < tClimb || t >= c('只') ? k : smooth(tCut - 0.02, tCut + 0.02, t)) },
        // (报: the sun comes to her flowers one after another, from the trunk out; lit through from then on)
        edge: (t, e) => (t < hit('报') - BAO_SUN[0] ? undefined : this.baoSun(t, e)?.[2] ?? -1e4),
      },
      { id: 'wrap', card: wrapC, opacity: () => 0, body: { box: WRAP_BOX, res: 1, f: wrapField, k: (t) => (t > c('待') && t < gone ? 1 : 0), shift: (t) => [0, wrapUp(t)] }, edge: (t, e) => sunAt(t, e, WRAP_Z), glow: (e) => firstLight(e, WRAP_Z) },
      // the morning's mist at the cliff's foot, from the pull-back on (the cliff stands in the sea of cloud): heaps over
      // the painted band; welling up over the cliff as the camera goes down into it
      { id: 'foot', card: footC, opacity: () => 0, body: { box: FOOT_BOX, res: 1, f: footField, k: (t) => (t > c('待', -PULL) && t < gone ? 1 : 0), shift: (t) => [0, footUp(t)] }, edge: (t, e) => sunAt(t, e, FOOT_Z), glow: (e) => firstLight(e, FOOT_Z) },
      {
        id: 'cliff', card: cliff, opacity: (t, e) => (world(t) ? 0 : cliffMist(t, e) * (1 - cliffVeil(t))), lod: (e) => Math.max(0, Math.log2(cliff.mag(e) / SOFT)), glow: (e) => firstLight(e, 0),
        // (and as it gives way, what is behind it — the night sky — shows: not a white fog)
        body: { box: sheet, res: 0.25, f: bodyOf('night'), k: (t, e) => (world(t) ? 0 : (1 - cliffVeil(t)) * cliffMist(t, e, 3)), rim: () => 1 },
      },
      ...ranges.filter(({ R }) => R.z < 0).map(({ R, card }) => rangeCard(R, card)),
      // (the moon is the sky's: a crescent a tenth of the frame's height, painted on it — the moon seen close (moon.ts),
      // laid into the sky as the dolly zoom swelled it, is no longer wanted: the zoom is gone)
      { id: 'sky', card: sky, slide: skySlide, opacity: (t, e) => (1 - smooth(MIST_SKY[0], MIST_SKY[1], sky.mag(e))) * (1 - veil(t)) * (1 - 0.9 * snowed(t)) },
    ];
    for (const cd of this.cards) if (cd.body) this.bodies.set(cd.id, this.atlas.add(cd.body.box, cd.body.res, cd.body.f));

    // ---- the sheets and their clocks
    const done = () => ({ t0: -1e4, rate: 1 });
    const onSky = (l: string) => (l === 'tian' || l === 'qing-sky' ? 'sky' : 'cliff');
    // the bridge's sheet is done before the film starts. The last of the sun on the peak goes out (up its flank to
    // the summit) as the petal comes down to the water; the afterglow sinks out of the sky by 送 (gone before the
    // rise: under the storm, what was left of it showed as pale blots), the rain stops on it; 风 tears the flowers
    // off the tree along the wind. In the morning they come back in her red, from the trunk out, as the camera comes
    // down to the bridge
    const t风 = hit('风');
    const dqPlan = () => duanqiaoPlan('wet', { film: true });
    const huaBox = dqPlan().levels.find((l) => l.id === 'hua')!.box;
    const windSpan = span(huaBox, WIND);
    const windD = growOldPlum().blooms.filter((b) => b.spec.open > 0.3).map((b) => dot([b.at[0], b.at[1]], WIND));
    const tWind = t风 + WIND_AT - (Math.min(...windD) - windSpan[0] + 2 + 0.5 * WIND_ZONE) / WIND_V;
    const windAt = (t: number) => windSpan[0] - 2 + WIND_V * Math.max(0, t - tWind);
    const windGone = tWind + (windSpan[1] - windSpan[0] + WIND_ZONE + 4) / WIND_V;
    const dqSweeps = (l: string, t: number) =>
      l === 'hua' ? (t < tWind ? null : { fronts: [{ dir: WIND, at: windAt(t), zone: WIND_ZONE }], rag: 6 })
      : l === 'bian' ? { fronts: [{ dir: [0, 1] as V2, at: 84 + 80 * ease.inOutSine(clamp01((t - c('咏')) / (c('风', -HANG_S) - c('咏')))), zone: 10 }], dry: true, rag: 3 }
      : l === 'xia' ? { fronts: [{ dir: [-0.35 / 1.06, -1 / 1.06] as V2, at: -280 + 245 * ease.inOutSine(clamp01((t - c('梅')) / (c('送') - c('梅')))), zone: 40 }], dry: true, rag: 8 }
      : null;
    // (the bridge, while the petal falls before it and hangs: far off in the rain, a ghost of itself — not the
    // shot's subject; most of it back as we are blown back to the tree, all of it as we rise)
    const dqAlpha = (l: string, t: number) =>
      l === 'qiao' ? 1 - 0.72 * macro(t) / DQ_MACRO
      : l === 'yu' ? 1 - smooth(c('飞', -0.6), c('飞', 0.4), t)
      : l === 'bian' ? (t < c('风') ? 1 : 0)
      : l === 'xia' ? (t < c('飞', 0.5) ? 1 : 0)
      : l === 'hua' ? (t < windGone + 0.3 ? 1 : 0)
      : 1;
    // the morning (她在丛中笑): as we come down out of the white the old plum flowers again from the trunk out, in her
    // red (the white and its 胭脂 put on together: by 她 it is she), the bank green from the trunk out with it and the
    // thickets' leaves; their flowers opening round her on 丛 (the level's own clock); the sun coming down the far peaks'
    // 花青, the dusk's ink on them lifted to a breath under it; the dusk's grey gone from the sky but round her crown
    // ('chen' for 'zhong')
    const bloom = (t: number) => develop(huaBox, BLOOM, c('她', -0.75), c('在', 0.05), 24, t);
    const dq2Sweeps = (l: string, t: number) =>
      l === 'hua' || l === 'ran' ? { fronts: [bloom(t)], rag: 5 }
      : l === 'chun' || l === 'cong' ? { fronts: [develop(SPRING.chun, BLOOM, c('她', -0.6), c('丛'), 24, t)], rag: 6 }
      : l === 'qingmo' ? { fronts: [develop(SPRING.qingmo, [0, -1], c('她', -1), c('丛', 0.2), 24, t)], rag: 6 }
      : null;
    // (as it comes up under the cliff, its far things — the far cliff, the far peaks — wait in the mist until it has
    // come up: the near ground first)
    const far2 = (t: number) => (t < tEnd ? smooth(tEnd - DQ_FAR, tEnd - 0.2, t) : 1);
    this.writK = (t) => (t > tD0 ? far2(t) : 1);
    const dq2Alpha = (l: string, t: number) => (l === 'yuan' ? 0.4 * far2(t) : l === 'qingmo' ? far2(t) : 1);
    // the cliff's plum: its rock and tree painted as the push comes in; its flowers (and the snow on its wood) opening
    // along the branch on 俏; a petal dyed each night — the solstice's once the flowers are out
    const solstice = c('枝[俏]', 1.6);
    const dayT = (k: number) => (k <= 1 ? solstice : when((t) => film.p('days', t), k, solstice, hit('报') + 0.05));
    const topPlan = () => yameiPlan({ dyeAt: (k) => 0.3 + dayT(k) - solstice });
    const topHua = topPlan().levels.find((l) => l.id === 'hua')!.box;
    // the light's edge reaching a height on the 百丈冰 sheet (its top at 151, the foot at 15 mm: cliff heights 0 … 1)
    const caiT0 = c('待', -0.3);
    const lightT = (y: number) => when((t) => film.p('light', t), (151 - y) / 136, caiT0, c('时', 1.3));
    // the sky (and the moon's, laid into it): the night's paling into the dawn's as the dolly zoom runs, the rose band
    // coming after; the moon's maria as it swells past a third of the frame (plain while small, as the 百丈冰 leaves
    // it; close, over the rose, they tell it from the sun); by day the paper, as the light comes down the cliff
    const dawn = (t: number) => clamp01(film.p('sky', t) - 1);
    const day = (t: number) => smooth(c('她', -0.2), c('她', 0.7), t);
    // the red petals off her flowers come down the cliff behind the light's edge, the higher ones first, each into
    // the paper where its bloom of red comes (choreo.ts flies them; pocai.ts blooms them)
    const tRed = c('待', 0.45);
    const red = redLandings().map((p) => ({ x: p.x, y: p.y, t: Math.max(lightT(p.y), tRed + 0.8 + (2.2 * (150 - p.y)) / 126) }));
    // her red on the range (qianshan.ts): from her — where the range's view sees the plum — out over the mountains in
    // a wave, each fleck as it reaches it, never before the light has come down to it (the sun brings the spring down
    // them)
    const FV = 90 / Math.tan(VIEW.fov / 2), tWave = c('烂');
    const her: V2 = [160 + FV * ((px - VIEW.x) / (VIEW.z - TOP_Z) - VIEW.ax), 90 + FV * ((py - VIEW.y) / (VIEW.z - TOP_Z) - VIEW.ay)];
    const lightAtY = (Y: number) => when((t) => film.p('light', t), 1 - Y / (K * 136), caiT0 - 1, c('时', 3));
    // (a place on the view's screen (mm) at a height in the world (m): when the red comes there, on the levels' clock)
    const waveAt = (x: number, y: number, Y: number) => {
      const d = Math.hypot(x - her[0], 1.3 * (y - her[1]));
      const tw = tWave + WAVE * (d / WAVE_R) ** 0.8 + 0.12 * (fbm(x / 16, y / 16, 870, 2) - 0.5);
      return Math.max(0.02, Math.max(tw, lightAtY(Y) + 0.1) - tWave);
    };
    const bloomAt = (R: (typeof RANGES)[number]) => (x: number, y: number) => waveAt(x, y, VIEW.y + (VIEW.ay + (y - 90) / FV) * (VIEW.z - R.z));
    // (on the cliff's sheet: where the view sees it)
    const cliffBloom = (x: number, y: number) => {
      const X = K * (x - 160), Y = K * (y - 15);
      return waveAt(160 + FV * ((X - VIEW.x) / VIEW.z - VIEW.ax), 90 + FV * ((Y - VIEW.y) / VIEW.z - VIEW.ay), Y);
    };
    // (the moon sets into the morning as the poster frame holds: gone before the pull-back sets out — it stayed on
    // as the camera began to move, and the sky's card and the plum's slid apart)
    // (晓月: the crescent paling into the dawn from 只, the sky's wash coming over it — by 报 a breath of it left in
    // the poster frame — and gone before the pull-back)
    const set = (t: number) => Math.max(MOON_FADE * smooth(c('只', 0.5), c('报', 0.3), t), smooth(c('待', -1.3), c('待', -0.75), t));
    const skyAlpha = (l: string, t: number) =>
      (l === 'tian' || l === 'qing-sky' ? 1 - dawn(t)
      : l === 'xiao' ? dawn(t) * (1 - set(t))
      : l === 'xiao-luo' ? dawn(t) * set(t)
      : l === 'xiao-xia' ? dawn(t - 0.4) * (1 - set(t))
      : l === 'xiao-xia-luo' ? dawn(t - 0.4) * set(t)
      : 1) * (1 - day(t));
    // (the cliff and its sky behind the bridge's sheet once we are down at it — gone: it covers the screen from 中 + 1
    // s, and what lies behind it would only fill the compositor's levels)
    // (the bridge's sheet's levels on its three cards: the near bank and its tree, the water and the bridge, the rest)
    const NEAR = new Set(['hua', 'ran', 'shu', 'an', 'chun', 'shanhua', 'cong', 'chen-an']), MID = new Set(['qiao', 'shui', 'chen-shui', 'shanhua-an', 'chun-an']);
    const dqCard = (l: string) => (NEAR.has(l) ? 'dqN' : MID.has(l) ? 'dq' : 'dqF');
    this.defs = [
      // (not 'bian', the last sun on the far peak: its 赭石 along the flank's skyline read as a brown dirty rim)
      { id: 'dq', make: dqPlan, card: dqCard, clock: done, sweeps: dqSweeps, alpha: dqAlpha, levels: ['hua', 'shu', 'qiao', 'tian', 'an', 'shui', 'yu', 'yuan', 'xia'], live: [0, c('百', 0.4)] },
      {
        id: 'dq2', make: dqPlan, levels: ['hua', 'ran', 'shanhua', 'cong', 'shanhua-an', 'chun-an', 'shanhua-yuan', 'shu', 'qiao', 'chun', 'chen-tian', 'chen-an', 'chen-shui', 'qingmo', 'yuan'], card: dqCard,
        clock: (l) => (l.startsWith('shanhua') || l === 'chun-an' ? { t0: c('丛', -0.5), rate: 1 } : done()),
        sweeps: dq2Sweeps, alpha: dq2Alpha, live: [tDive - 0.5, end + 1],
        // (笑: the flowers — their white and their red together — trembling against the still wood as the gust goes
        // through, a few tenths of a mm on the sheet, dying away)
        shake: (l, t) => {
          const u = t - hit('笑') + 0.1;
          if ((l !== 'hua' && l !== 'ran') || u <= 0 || u > 2.2) return null;
          const k = SHAKE * smooth(0, 0.15, u) * Math.exp(-u / 0.7);
          return [k * (0.6 * Math.sin(37 * u) + 0.4 * Math.sin(53 * u + 1.3)), k * 0.7 * (0.55 * Math.sin(43 * u + 0.6) + 0.45 * Math.sin(61 * u + 2.2))];
        },
      },
      { id: 'bao', make: baoPlan, card: (l) => (l === 'baoN' ? 'fogA' : l === 'baoM' ? 'fogB' : 'gaps'), clock: done, live: [c('风', 0.5), c('百', 0.6)] },
      {
        id: 'night', make: () => bingyaPlan('night', { film: true }), card: onSky, clock: done, alpha: (l, t) => (onSky(l) === 'sky' ? skyAlpha(l, t) : 1), live: [c('归>', 0.4), gone],
        // (the night's 花青 lifts behind the light's edge as it comes down the cliff)
        sweeps: (l, t) => (l === 'qing' && t > caiT0 ? { fronts: [{ dir: [0, -1] as V2, at: -(151 - 136 * film.p('light', t)), zone: 30 }], dry: true, rag: 8 } : null),
      },
      {
        id: 'dawn', card: () => 'sky', clock: done, alpha: skyAlpha, live: [c('只', -1), c('她', 1.2)],
        make: () => ({ id: 'dawn-sky', label: '曙', caption: '曙:月落时的西天(同 moon.ts 的曙,百丈冰的尺度)', sheet: SCREEN, dur: 12, levels: dawnSkyLevels(FILM_SKY, true) }),
      },
      {
        id: 'top', make: topPlan, levels: ['hua', 'ran', 'shu', 'shi'], card: () => 'top',
        clock: (l) =>
          l === 'shi' ? { t0: c('已'), rate: 2 }
          : l === 'shu' ? { t0: c('犹!', -0.3), rate: 5 }
          : l === 'ran' ? { t0: solstice - 0.3, rate: 1 }
          : done(),
        sweeps: (l, t) => (l === 'hua' ? { fronts: [develop(topHua, ALONG, c('枝[俏]', QIAO[0]), c('枝[俏]', QIAO[1]), 40, t, ease.linear)], rag: 4 } : null),
        live: [c('丈'), c('烂', 1)],
      },
      ...ranges.map(({ R }): SheetDef => ({
        id: `qs-${R.id}`, make: () => qianshanPlan(R, bloomAt(R)), card: () => R.id,
        clock: (l) => (l.endsWith('-hua') ? { t0: tWave, rate: 1 } : done()), live: [c('待', -0.9), gone],
      })),
      {
        id: 'cliffhua', card: () => 'cliff', clock: () => ({ t0: tWave, rate: 1 }), live: [c('待', -0.9), gone],
        make: () => ({ id: 'cliff-hua', label: '万山红·崖', caption: '万山红:崖上她的红,群山的尺度', sheet: SCREEN, dur: 6, levels: [cliffHuaLevel(kindAt, cliffBloom)] }),
      },
      {
        id: 'cai', card: () => 'cliff', clock: () => ({ t0: caiT0, rate: 1 }), live: [caiT0 - 0.2, gone], levels: ['cai-hua', 'cai-zhe'],
        make: () => ({ id: 'pocai', label: '泼彩', caption: '泼彩', sheet: SCREEN, dur: 10, levels: pocaiLevels((y) => lightT(y) - caiT0, (i) => red[i].t - caiT0, c('烂') - caiT0) }),
      },
    ];

    // ---- the petal (choreo.ts heroFall): flown before the camera is laid, since the camera follows it. Off the tip's
    // flower on 梅 (the near sheet's, its size), down to H — over the water by the bridge's left foot, the arch and its
    // reflection behind it to the right — as near the camera at 悬 as puts it HANG_PX on the screen (the near sheet's
    // depth, about), on the line of sight through HANG on the bridge's sheet; there it sinks toward its own reflection
    // until 风
    const t梅 = c('梅'), tHang = c('风', -HANG_S);
    const HANG0 = dq.aim(HANG[0] - HANG_AT[0] * HANG_H[0], HANG[1] - HANG_AT[1] * HANG_H[0], HANG_H[0]);
    const size = DQ_PETAL * dqN.m, [fx, fy] = dqN.world(PETAL_FROM);
    const eH = eyeOf(HANG0), zH = eH.z - (size * 540) / (HANG_PX * 2 * Math.tan(FOV0 / 2)), [hx, hy] = dq.world(HANG), kH = (eH.z - zH) / (eH.z - dq.z);
    const H: [number, number, number] = [eH.x + (hx - eH.x) * kH, eH.y + (hy - eH.y) * kH, zH];
    const hero = heroFall({ F: [fx, fy, dqN.z], H, size, t梅, tHang, t风, sink: 1.35 * size, tEnd: c('迎春[到]', 1) });
    // 悬's end: the same eye, the lens zoomed in to HANG_H[1] mm of the sheet, framing the petal and its reflection as
    // they close (the petal where the operator held it across, a little above the middle)
    const pEnd = hero.pos(t风), toSheet = (p: number, eye: number, z: number) => eye + (p - eye) * ((eH.z - dq.z) / (eH.z - z));
    const h1 = HANG_H[1] * dq.m, D1 = eH.z - dq.z;
    const xMid = toSheet(pEnd[0], eH.x, pEnd[2]) - HANG_AT[0] * h1, yMid = toSheet(pEnd[1], eH.y, pEnd[2]) - 0.06 * h1;
    const HANG1: Aim = { x: xMid, y: yMid, h: h1, z: dq.z, fov: 2 * Math.atan(h1 / (2 * D1)), ox: eH.x - xMid, oy: eH.y - yMid };

    // ---- the camera
    // in the old plum's crown (CROWN); the bridge's sheet a little larger than the screen (OPEN), pushing in on the
    // long limb's tip, the title still in the frame (TIP); the tree as the wind tears it (TREE); the whole cliff (WIDE:
    // off its axis, the camera gone right with the frame — the fall left of the middle, her peak right of it, the moon
    // over the ridge falling away to the right); then down and in to the fall's foot (LOW: 230 m off and 60 m up, the
    // lens shifted up — the fall up the middle of the frame and out at its top, the lit pillars either side of it: 百丈
    // by how the ice towers over us. From 400 m off, the whole cliff still in the frame, the move from WIDE was a push
    // of a quarter: the whole of it from far off, a wall six seconds long)
    const START = dqN.aim(...CROWN), OPEN = dq.aim(161, 88, 166), TIP = dqN.aim(176, 95, 110), TREE = dqN.aim(106, 104, 118);
    const WIDE = cliff.aim(186, 92, 178);
    const LOW: Aim = { x: 15, y: 150, h: 460 * Math.tan(Math.PI / 8), z: cliff.z, fov: Math.PI / 4, ox: -15, oy: -90 };
    // the moon's line: from the moon on the sky through the plum's nine flowers; a framing of them (h high on their
    // plane) from a camera d m from them along it, moved off it by (dx, dy) m (the plum kept in the frame's centre)
    const [mx, my] = sky.world(MOON);
    const sx = (px - mx) / (TOP_Z - SKY_Z), sy = (py - my) / (TOP_Z - SKY_Z);
    const onLine = (d: number, dx = 0, dy = 0, h = C_H): Aim => {
      const dz = d / Math.hypot(sx, sy, 1);
      return { x: px, y: py, h, z: TOP_Z, fov: 2 * Math.atan(h / (2 * dz)), ox: sx * dz + dx, oy: sy * dz + dy };
    };
    // (... moved off the line so that the moon is at C_MOON in the frame — a camera dx m off the line sees the far moon
    // dx / h frame heights off the plum — and further by (dx, dy))
    const offLine = (d: number, h: number, dx = 0, dy = 0): Aim => onLine(d, C_MOON[0] * h + dx, C_MOON[1] * h + dy, h);
    // (the push up the cliff: the eye on a monotone cubic through CLIMB's keys over the log of its distance from the
    // plum, at a speed in it that rises and falls smoothly (CLIMB_EASE: tabulated))
    const climb = (t0: number, t1: number, a: Eye, b: Eye): Move => {
      const keys = [{ ...a, fov: (a.fov * 180) / Math.PI }, ...CLIMB, { ...b, fov: (b.fov * 180) / Math.PI }];
      const ls = keys.map((q) => -Math.log(Math.hypot(q.x - px, q.y - py, q.z - TOP_Z)));
      const f = (['x', 'y', 'z', 'ax', 'ay'] as const).map((k) => pchip(keys.map((q, i): [number, number] => [ls[i], q[k]])));
      const fv = pchip(keys.map((q, i): [number, number] => [ls[i], Math.log(Math.tan((q.fov * Math.PI) / 360))]));
      const N = 400, way = new Float64Array(N + 1), [A, B] = CLIMB_EASE;
      for (let i = 1; i <= N; i++) way[i] = way[i - 1] + smooth(0, A, (i - 0.5) / N) * (1 - smooth(1 - B, 1, (i - 0.5) / N));
      const custom = (t: number): Eye => {
        const q = clamp01((t - t0) / (t1 - t0)) * N, i = Math.min(Math.floor(q), N - 1), u = (way[i] + (way[i + 1] - way[i]) * (q - i)) / way[N];
        if (u >= 1) return { ...b };
        const l = ls[0] + (ls[ls.length - 1] - ls[0]) * u, [x, y, z, ax, ay] = f.map((g) => g(l));
        return { x, y, z, ax, ay, fov: 2 * Math.atan(Math.exp(fv(l))) };
      };
      return { t0, t1, to: aimOn(b, TOP_Z), ease: ease.linear, custom };
    };
    // 万山: the range's view, and where it is held as the red goes out over it — trucking right and a little down, the
    // near mountains sliding over the far; the bridge, which the dive goes down to (on the bridge's sheet)
    // (v8: the range is the world's — its end END, held drifting back from her)
    const HELD = aimOn({ ...END, x: px + (END.x - px) * (1 + HELD_BACK) + HELD_RIGHT, y: py + (END.y - py) * (1 + HELD_BACK) + HELD_UP, z: TOP_Z + (END.z - TOP_Z) * (1 + HELD_BACK) }, TOP_Z);
    // (the pull-back: gathering, then fast, then a long settling onto the range)
    const reveal: Ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x ** 1.8) ** 3);
    // (the pull-back from the poster frame to END: she held where she is on the screen at first — the world opening out
    // behind her and round her — then gliding down to where END sees her; the field of view in log tan, one ease. The
    // camera goes back from the poster's place and down a little, until the cliff stands before it face on, towering
    // (FACE: its fall, its edge against the range), then back and up to END — never over the cliff's top, never into the range (the
    // valley before the cliff is empty out to the first ring); on a monotone cubic through the three over the log of
    // the distance from her)
    const pullBack = (t0: number, t1: number, a: Eye): Move => {
      const P = [px, py, TOP_Z], b = END;
      const far = (q: number[]) => Math.log(Math.hypot(q[0] - P[0], q[1] - P[1], q[2] - P[2]));
      const keys = [[a.x, a.y, a.z], FACE, [b.x, b.y, b.z]], ls = keys.map(far);
      const at = [0, 1, 2].map((i) => pchip(keys.map((q, k): [number, number] => [ls[k], q[i]])));
      const on = (e: Eye): V2 => [((P[0] - e.x) / (e.z - P[2]) - e.ax) / Math.tan(e.fov / 2), ((P[1] - e.y) / (e.z - P[2]) - e.ay) / Math.tan(e.fov / 2)];
      const s0 = on(a), s1 = on(b);
      const f0 = Math.log(Math.tan(a.fov / 2)), f1 = Math.log(Math.tan(b.fov / 2));
      const custom = (t: number): Eye => {
        const u = reveal(clamp01((t - t0) / (t1 - t0)));
        if (u >= 1) return { ...b };
        const ld = ls[0] + (ls[2] - ls[0]) * u, [x, y, z] = at.map((g) => g(ld));
        const fov = 2 * Math.atan(Math.exp(f0 + (f1 - f0) * u)), k = Math.tan(fov / 2), g = u * u;
        const sx = s0[0] + (s1[0] - s0[0]) * g, sy = s0[1] + (s1[1] - s0[1]) * g;
        return { x, y, z, fov, ax: (P[0] - x) / (z - P[2]) - sx * k, ay: (P[1] - y) / (z - P[2]) - sy * k };
      };
      return { t0, t1, to: aimOn(b, TOP_Z), ease: ease.linear, custom };
    };

    // 开: out of black in the old plum's crown in the rain, craning back and down through the tree — its limbs sliding
    // off the frame, the bridge and the far cliff coming out behind it (the three cards parting) — through OPEN as the
    // title starts, and on into the long limb's tip as it is written
    // 沉: once the title is written the operator goes for the petal — pouncing (the petal grows on the screen fast,
    // then less fast: CHASE, its size in px at 540 lines), then riding down with it. The camera is put in front of
    // the petal along a line of sight that turns from the opening's to the hang's (the sheet behind the petal slides
    // by: the limb's tip, the far bank, the bridge's foot, the water), the lens shifted to hold it at HANG_AT
    // (the title is read a second in: the crane comes to OPEN as 卜算子 is written, not before it)
    const tC = c('梅', 0.8), crane = flight([{ t: 0, aim: START }, { t: c('卜', 0.9), aim: OPEN }, { t: tC, aim: TIP }], DQN_Z, { v0: CRANE_V0 }), open = crane.custom!;
    const E0 = open(tC), P0 = hero.calm(tC), k0 = 2 * Math.tan(FOV0 / 2);
    const u0: V2 = [(E0.x - P0[0]) / (E0.z - P0[2]), (E0.y - P0[1]) / (E0.z - P0[2])];
    const u1: V2 = [(eH.x - H[0]) / (eH.z - H[2]), (eH.y - H[1]) / (eH.z - H[2])];
    const hp = pchip([[tC, Math.log((E0.z - P0[2]) * k0)], [tC + 0.3, Math.log(0.85 * (E0.z - P0[2]) * k0)], ...CHASE.map(([q, px]): [number, number] => [t梅 + q * (tHang - t梅), Math.log((size * 540) / px)]), [tHang, Math.log((eH.z - H[2]) * k0)]]);
    const chase = (t: number): Eye => {
      const p = hero.calm(t), v = ease.inOutSine(clamp01((t - tC) / (tHang - tC))), w = smooth(tC, tC + 0.8, t);
      const ux = u0[0] + (u1[0] - u0[0]) * v, uy = u0[1] + (u1[1] - u0[1]) * v, D = Math.exp(hp(t)) / k0;
      const ax = -ux - HANG_AT[0] * k0, ay = -uy - HANG_AT[1] * k0, o = open(Math.min(t, tC));
      return { x: p[0] + ux * D, y: p[1] + uy * D, z: p[2] + D, fov: FOV0, ax: o.ax + (ax - o.ax) * w, ay: o.ay + (ay - o.ay) * w };
    };
    const head: Move[] = [
      crane,
      { t0: tC, t1: tHang, to: aimOn(chase(tHang), DQ_Z), ease: ease.linear, custom: chase },
      // 悬: closing in, faster and faster, on the petal over its reflection
      { t0: tHang, t1: t风, to: HANG1, ease: ease.inSine },
    ];
    const e风 = eyePath(OPEN, head)(t风), t送 = c('送');
    // 风: blown back — the frame grows from the hang's to the tree's about a point off its lower right on the tree's
    // card (so nothing of the tree slides across it, all of it shrinks away toward that corner; the water and the bridge
    // behind it slide), fast at once and slowing (≈ 20 % of the frame's height in the first frame), a little past the
    // tree and back; then held on the tree, breathing, as the wind tears it
    const blow = (() => {
      const a0 = aimOn(e风, DQN_Z), eT = eyeOf(TREE), a1 = aimOn(eT, DQN_Z), r = a1.h / a0.h;
      const Px = (a1.x - r * a0.x) / (1 - r), Py = (a1.y - r * a0.y) / (1 - r);
      const f0 = Math.log(Math.tan(a0.fov / 2)), f1 = Math.log(Math.tan(a1.fov / 2)), T = 1.0;
      return (t: number): Eye => {
        const u = Math.max(0, t - t风), q = Math.min(u / T, 1);
        const x = 1 - (1 - q) ** 2 + 0.035 * Math.sin(Math.PI * clamp01((u - 0.45) / 0.75));
        const h = a0.h * r ** x, k = h / a0.h;
        const sway = smooth(0.5, 0.8, u) * (1 - smooth(t送 - 0.3, t送, t)) * h;
        const cx = Px + (a0.x - Px) * k + sway * (0.006 * Math.sin(2 * Math.PI * 0.6 * u) + 0.003 * Math.sin(2 * Math.PI * 1.3 * u + 1));
        const cy = Py + (a0.y - Py) * k + sway * (0.005 * Math.sin(2 * Math.PI * 0.8 * u + 2) + 0.003 * Math.sin(2 * Math.PI * 1.7 * u));
        const fov = 2 * Math.atan(Math.exp(f0 + (f1 - f0) * Math.min(x, 1))), ax = e风.ax + (eT.ax - e风.ax) * Math.min(x, 1), ay = e风.ay + (eT.ay - e风.ay) * Math.min(x, 1);
        const D = h / (2 * Math.tan(fov / 2));
        return { x: cx - ax * D, y: cy - ay * D, z: DQN_Z + D, fov, ax, ay };
      };
    })();
    // (the truck across the morning: the eye's own drift, added to its flight from the landing on)
    const morning = (m: Move): Move => {
      const f = m.custom!, k = dq.m;
      return { ...m, custom: (t) => {
        const e = f(t), u = Math.max(0, t - tEnd);
        return { ...e, x: e.x + k * A_DRIFT[0] * u, y: e.y + k * A_DRIFT[1] * u };
      } };
    };
    const moves: Move[] = [
      ...head,
      { t0: t风, t1: t送, to: TREE, ease: ease.linear, custom: blow },
      // 送 → 冰: up through the storm in one flight, gathering speed, the bridge's sheet going out at the frame's foot,
      // the cliff coming down through the gaps in the cloud, opening out to the whole cliff, stopped dead on 冰
      flight([
        { t: t送, aim: TREE },
        { t: c('归>', 0.02), aim: cliff.aim(188.6, 76, 98) },
        { t: c('飞'), aim: cliff.aim(176, 97, 94) },
        { t: c('迎'), aim: CRACK },
        { t: c('迎春[到]'), aim: BREAK },
        // (opening out and drifting right to the whole cliff under the moon, held still as the line begins; then down
        // and in to the fall's foot, the cliff rising over us, stopped dead on 冰. Drifting on from the storm's break
        // into the push, it was one push six seconds long into a wall)
        { t: c('已', -WIDE_HOLD), aim: WIDE },
        { t: c('已'), aim: WIDE },
        { t: hit('冰'), aim: LOW },
      ], DQ_Z, { v0: 0.25 }),
      // 冰: the stillest frame (0.6 s); then up the fall through the snow that hangs in the air to the top's lip
      // (CLIMB), into the snow blown up over it; under it the plum's frame, back on the moon's line, and a long landing
      // on C as the snow clears
      climb(tClimb, tCut, eyeOf(LOW), { ...CREST, fov: (CREST.fov * Math.PI) / 180 }),
      { t0: tCut, t1: tCut + 1e-3, to: offLine(C_D[0] * C0[0], C_H * C0[1], -1.4, 0.9), on: TOP_Z, ease: ease.linear },
      { t0: tCut + 1e-3, t1: c('枝', CLIMB_LAND), to: offLine(C_D[0], C_H, -1.4, 0.9), on: TOP_Z, ease: ease.outSine },
      // C: drifting onto the line as the nights go by (the moon sliding behind the plum), closing in
      { t0: c('枝', CLIMB_LAND), t1: c('只'), to: offLine(C_D[0], C_H1), on: TOP_Z, ease: ease.inOutSine },
      // 只把春来报: pushing in slowly on the flowers as the dawn comes, the waning moon fading where it is
      { t0: c('只'), t1: hit('报'), to: offLine(C_D[0] * PUSH[0], C_H1 * PUSH[0]), on: TOP_Z, shift: true, ease: ease.inOutSine },
      // 停: the poster frame
      { t0: hit('报'), t1: c('待', -PULL), to: offLine(C_D[0] * PUSH[1], C_H1 * PUSH[1]), on: TOP_Z, shift: true, ease: ease.inOutSine },
      // 拉回: out past the whole cliff by day to the range (万山), the light coming down it — the look turning from the
      // moon's line to the range's view as the frame widens (the lens's shift, not the offset: in the long lens a few
      // metres off the line would throw the moon out of the frame in a frame)
      pullBack(c('待', -PULL), tMega, eyeOf(offLine(C_D[0] * PUSH[1], C_H1 * PUSH[1]))),
      // 山花烂漫: held on it as her red goes out over it, drifting back a little and up
      { t0: tMega, t1: tDive, to: HELD, ease: ease.inOutSine },
      // 她: the dive — down, the sea of cloud rising over the red mountains, into it, and on through the white for the
      // bridge, its sheet rising from the frame's foot out of the white
      flight([
        { t: tDive, aim: HELD },
        // (v8: first down her line of sight from END — which the range leaves clear — as the sea comes up over it)
        { t: tDive + DIVE_AT[0] * 0.6, aim: aimOn({ ...DIVE_EYE, x: px * 0.7, y: py + 0.3 * (END.y - py), z: 3000 }, DQ_Z) },
        { t: tDive + DIVE_AT[0], aim: aimOn(DIVE_EYE, DQ_Z) },
        { t: tDive + DIVE_AT[1], aim: aimOn({ ...eyeOf(A), x: eyeOf(A).x + DIVE_BACK[0], y: eyeOf(A).y + DIVE_BACK[1], z: eyeOf(A).z + DIVE_BACK[2] }, DQ_Z) },
        { t: tEnd, aim: A },
      ], DQ_Z, { v0: 0.3 }),
      // A': the morning, never still to the last frame — a breath out on 丛 as the thickets open round her, in to her
      // on 笑 (nearest), then back out and across as the poem is written and sealed and the light goes, still moving
      // as it goes; all the while trucking a little to the right (the three cards part). (Drawn in 7 % and out again,
      // eased to rest at 43.8 s, it read as a still frame for eleven seconds)
      morning(flight([
        { t: tEnd, aim: A },
        { t: c('丛', A_BREATH), aim: dq.aim(...A_KEYS[0]) },
        { t: hit('笑'), aim: dq.aim(...A_KEYS[1]) },
        { t: end + 0.1, aim: dq.aim(...A_KEYS[2]) },
      ], DQ_Z, { v0: 0, stop: false })),
    ];
    const path = eyePath(OPEN, moves), t报 = hit('报');
    const t到 = c('迎春[到]'), t飞 = c('飞'), t雪 = c('雪');
    this.cam = (t: number): Eye => {
      const e = { ...path(t) };
      // 风: the blow — the frame shaken (lens shift, ~1.2 % of the frame's height, dying over 0.35 s)
      const s = t - t风;
      if (s > 0 && s < 0.35) {
        const k = 0.012 * 2 * Math.tan(e.fov / 2) * (1 - s / 0.35) ** 2, w = 2 * Math.PI * s;
        e.ay += k * (0.65 * Math.sin(11 * w) + 0.35 * Math.sin(17 * w + 1.3));
        e.ax += k * 0.6 * (0.55 * Math.sin(13 * w + 0.7) + 0.45 * Math.sin(17 * w + 2.1));
      }
      // ... and knocked askew (the roll); then the rise through the storm swaying in the wind, most in 飞雪's gust,
      // level again as the cloud parts at 到
      const gust = smooth(t飞 - 0.2, t雪, t) * (1 - smooth(t雪 + 0.2, t雪 + 1.2, t));
      const sw = smooth(t送, t送 + 1.0, t) * (1 - smooth(t到 - 1.2, t到 + 0.4, t)) * (1 + 0.8 * gust), u = t - t送;
      e.roll = KNOCK * knock(s) + SWAY * sw * (0.62 * Math.sin(2.6 * u) + 0.38 * Math.sin(4.3 * u + 1.1));
      // 报: the lens draws a breath (the field 2 % narrower, in over 0.25 s, out over 0.9 s)
      const b = t - t报;
      if (b > 0 && b < 1.15) {
        const w = b < 0.25 ? ease.inOutSine(b / 0.25) : 1 - ease.inOutSine((b - 0.25) / 0.9);
        e.fov = 2 * Math.atan(Math.tan(e.fov / 2) * (1 - 0.02 * w));
      }
      return e;
    };

    // ---- 报: the light along the plum from its trunk out, a flower at a time: the edge's line across the frame (the
    // trunk is on the right; the nine lie farther apart across the frame than up it — pointed at the trunk from their
    // middle, three went at once), its place stepping past each flower in turn — a frame and a half to cross it, then
    // on to the next — and then past the tip
    {
      const t0 = hit('报'), e0 = this.cam(t0), at = (q: V2): V2 => {
        const r = top.onScreen(e0, { x0: q[0], y0: q[1], w: 0, h: 0 })!;
        return [r.x0, r.y0];
      };
      const nine = yameiNine().map(at), dir: V2 = [1, 0];
      const rho = 4.5 * top.scale(e0), w = 1.2, a = nine.map((q) => dot(q, dir)).sort((x, y) => y - x);
      const knots: V2[] = [[t0 - BAO_SUN[0], a[0] + rho + 3 * w]];
      a.forEach((v, k) => {
        const tk = t0 + BAO_SUN[1] * k;
        knots.push([tk, Math.min(knots[knots.length - 1][1], v + rho + w)], [tk + 0.06, Math.min(knots[knots.length - 1][1], v - rho - w)]);
      });
      knots.push([knots[knots.length - 1][0] + 0.3, a[8] - 60]);
      const tEnd = knots[knots.length - 1][0];
      this.baoSun = (t) => {
        if (t < knots[0][0] || t > tEnd) return null;
        let i = 1;
        while (i < knots.length - 1 && knots[i][0] < t) i++;
        const [ta, va] = knots[i - 1], [tb, vb] = knots[i];
        return [dir[0], dir[1], va + (vb - va) * clamp01((t - ta) / Math.max(tb - ta, 1e-6)), w];
      };
    }

    // ---- what flies (choreo.ts): the petal, 陆游's petals torn off with their flowers, the nine flakes that land as
    // her flowers open, the red; the snow
    const [ha, hb] = span(topHua, ALONG), tq0 = c('枝[俏]', QIAO[0]), tq1 = c('枝[俏]', QIAO[1]);
    const luFlowers = growOldPlum().blooms.map((b) => ({ at: [b.at[0], b.at[1]] as V2, open: b.spec.open }));
    // (笑: three dozen petals off the old plum's open and half-open flowers — red now, as she is — the open ones giving
    // more; each a little off its flower's heart)
    const giving = luFlowers.filter((f) => f.open > 0.3).flatMap((f) => (f.open >= 0.99 ? [f, f] : [f]));
    const smile = Array.from({ length: SMILE_N }, (_, i) => {
      const f = giving[Math.floor(((i + 0.5) * giving.length) / SMILE_N)], a = 2.4 * i;
      return { at: [f.at[0] + 1.2 * Math.cos(a), f.at[1] + 1.2 * Math.sin(a)] as V2, red: true };
    });
    // (the buds that open on 笑: each the bud nearest its place, and the size of an open flower near it)
    const lu = growOldPlum().blooms, full = lu.filter((b) => b.spec.open >= 0.99);
    const opening = OPENING.map((q) => {
      const b = lu.filter((x) => x.spec.open < 0.15).sort((x, y) => Math.hypot(x.at[0] - q[0], x.at[1] - q[1]) - Math.hypot(y.at[0] - q[0], y.at[1] - q[1]))[0];
      const n = full.sort((x, y) => Math.hypot(x.at[0] - b.at[0], x.at[1] - b.at[1]) - Math.hypot(y.at[0] - b.at[0], y.at[1] - b.at[1]))[0];
      return { at: [b.at[0], b.at[1]] as V2, size: Math.min(n.spec.size, 11) };
    });
    this.choreo = new Choreo({
      film, cam: this.cam, dq, near: dqN, luFlowers,
      // (taken off the paper half-way through the wind's zone behind its front)
      tornAt: (at) => tWind + (dot(at, WIND) - windSpan[0] + 2 + 0.5 * WIND_ZONE) / WIND_V,
      hero,
      top, nine: yameiNine(),
      // (a flower begins to come as the front along the branch reaches it: develop())
      opensAt: (at) => tq0 + ((dot(at, ALONG) - ha) / (hb - ha + 40)) * (tq1 - tq0),
      plum: [px, py, TOP_Z],
      red, smile, opening,
      // (the title's paper on the far sheet — its ink's box and the dozen mm round it that the dusk's grey and rain
      // keep off: duanqiao.ts titleClear — where the screen has it)
      title: (_t, e) => {
        const B = TITLE_INK, P = TITLE_PAD, b = dqF.onScreen(e, { x0: B.x0 - P, y0: B.y0 - P, w: B.w + 2 * P, h: B.h + 2 * P });
        return b && { x: b.x0 + b.w / 2, y: b.y0 + b.h / 2, rx: 0.525 * b.w, ry: 0.525 * b.h };
      },
    });
  }

  /** the sheets live at t, built as their windows open, freed as they close */
  private sheetsAt(t: number) {
    for (const d of this.defs!) {
      const on = t >= d.live[0] && t < d.live[1];
      const s = this.live.get(d.id);
      if (on && !s) {
        const plan = d.make();
        const plans = d.levels ? plan.levels.filter((l) => d.levels!.includes(l.id)) : plan.levels;
        const sheet: LiveSheet = { def: d, plan, plans, levels: plans.map((l) => (this.baked(d, l) ? null : new LiveLevel(this.kit, l))) };
        this.live.set(d.id, sheet);
        if (sheet.levels.includes(null)) sheet.loading = this.load(sheet);
      } else if (!on && s) {
        for (const l of s.levels) l?.free();
        this.live.delete(d.id);
      }
    }
  }

  /** (&bake) is a level played back from its bake */
  private baked(d: SheetDef, l: LevelPlan) {
    return BAKE && !LIVE.has(d.id) && !LIVE.has(`${d.id}.${l.id}`);
  }

  /** (&bake) a sheet's levels from their bakes, after the bakes already asked for */
  private load(s: LiveSheet) {
    this.queue = this.queue.then(async () => {
      for (let i = 0; i < s.levels.length; i++) {
        if (s.levels[i] || this.live.get(s.def.id) !== s) continue;
        const l = await bakedLevel(this.kit, s.plans[i]);
        if (this.live.get(s.def.id) === s) s.levels[i] = l;
        else l?.free();
      }
    });
    return this.queue;
  }

  /** a level's painting's time at film time t */
  private static levelT(s: LiveSheet, level: string, t: number) {
    const k = s.def.clock(level);
    return Math.max(0, (t - k.t0) * k.rate);
  }

  /** what sweeps a baked level off the paper (or onto it) at t, as fronts on its clock */
  private static rewind(s: LiveSheet, l: BakedLevel, t: number): Rewind | null {
    const sw = s.def.sweeps?.(l.plan.id, t);
    if (!sw) return null;
    return { fronts: sw.fronts.map((f) => ({ dir: f.dir, at: f.at, k: l.end / f.zone })), rag: sw.rag ?? 18, ragScale: 35, dry: sw.dry };
  }

  update(enc: GPUCommandEncoder, f: FrameInfo) {
    this.setup(f.film);
    this.sheetsAt(f.frameTime);
    for (const s of this.live.values())
      for (const l of s.levels) {
        if (l instanceof BakedLevel) l.update(enc, YongmeiPainted.levelT(s, l.plan.id, f.frameTime), YongmeiPainted.rewind(s, l, f.frameTime));
        else l?.update(enc, YongmeiPainted.levelT(s, l.plan.id, f.frameTime));
      }
  }

  async settle(f: FrameInfo) {
    this.setup(f.film);
    this.sheetsAt(f.t);
    for (const s of this.live.values()) await s.loading;
    const list: [LiveLevel, number][] = [];
    for (const s of this.live.values()) for (const l of s.levels) if (l instanceof LiveLevel) list.push([l, YongmeiPainted.levelT(s, l.plan.id, f.t)]);
    const t0 = performance.now(), before = list.map(([l]) => l.ink.steps);
    await settleLevels(this.gpu, list);
    if (Q.has('cost')) this.logCost(f.t, performance.now() - t0, list.reduce((n, [l], i) => n + Math.max(0, l.ink.steps - before[i]) * l.ink.W * l.ink.H, 0));
  }

  /** the sims' cost, summed over each second of film: GPU ms a frame, cell-steps a frame, which levels are live */
  private logCost(t: number, ms: number, cells: number) {
    const c = this.cost, sec = Math.floor(t);
    if (sec !== c.sec && c.frames) {
      const lv = [...this.live.values()].map((s) => `${s.def.id}:${s.levels.length}`).join(' ');
      console.log(`cost ${c.sec}s: ${(c.ms / c.frames).toFixed(0)} ms/frame, ${(c.cells / c.frames / 1e6).toFixed(1)} M cell-steps/frame (${c.frames} frames) [${lv}]`);
    }
    if (sec !== c.sec) Object.assign(c, { sec, ms: 0, frames: 0, cells: 0 });
    c.ms += ms;
    c.frames++;
    c.cells += cells;
  }

  /** the levels laid on the screen at t, nearest first, and which of them the 题画 rides with (its card's first) */
  place(t: number, e: Eye) {
    // (the frame turned by the roll reaches past the screen's sheet by mx, my (mm); its corners on the sheet)
    const rc = Math.cos(e.roll ?? 0), rs = Math.sin(e.roll ?? 0);
    const mx = (SCREEN.w * (rc - 1) + SCREEN.h * Math.abs(rs)) / 2, my = (SCREEN.w * Math.abs(rs) + SCREEN.h * (rc - 1)) / 2;
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => {
      const x = (i * SCREEN.w) / 2, y = (j * SCREEN.h) / 2;
      return [SCREEN.w / 2 + rc * x + rs * y, SCREEN.h / 2 + rc * y - rs * x];
    });
    const seen = (r: Box | null): r is Box => !!r && r.x0 < SCREEN.w + mx && r.y0 < SCREEN.h + my && r.x0 + r.w > -mx && r.y0 + r.h > -my;
    // the sheets laid in (the bridge's, the plum's): their rectangles on the screen, how much each shows by its size
    // there, its shape
    const insets = new Map<string, { rect: Box; k: number; shape: number; feather: number }>();
    for (const cd of this.cards) {
      const rect = cd.inset && cd.card.onScreen(e, cd.inset.box?.(t) ?? cd.inset.sheet);
      if (!cd.inset || !rect) continue;
      // (its weight by the sheet's own size on the screen, though its shape be another box's)
      const full = cd.inset.box ? cd.card.onScreen(e, cd.inset.sheet) : rect;
      const size = (full ?? rect).h / SCREEN.h, [s0, s1] = cd.inset.shape ?? [0.98, 1.1];
      insets.set(cd.id, {
        rect, k: (cd.inset.gate ?? ((_: number, k: number) => k))(t, smooth(cd.inset.fade[0], cd.inset.fade[1], size)), feather: FEATHER * rect.h * (cd.inset.feather?.(t) ?? 1),
        shape: SHAPE[0] + (SHAPE[1] - SHAPE[0]) * smooth(s0, s1, size) * (1 - (cd.inset.mist?.(t) ?? 0)),
      });
    }
    // (the plum's sheet hides the cliff's levels where it shows; the bridge's hides all behind
    // it with its body)
    const over = new Map(this.cards.filter((cd) => cd.inset?.over).map((cd) => [cd.inset!.over!, insets.get(cd.id)]));
    const placed: Placed[] = [];
    // (the 题画 rides with the bridge's far sheet: its card's first entry and weight)
    let writ: { level: number; k: number; card: CardDef } | null = null;
    for (const cd of this.cards) {
      const ins = insets.get(cd.id);
      if (HIDE.has(cd.id) || (this.world(t) && WORLD_OFF.has(cd.id) && !(cd.id === 'foot' && t > this.tDive)) || (cd.inset && (!ins || ins.k <= 0.002))) continue;
      const opacity = cd.opacity(t, e) * (ins ? ins.k : 1);
      const bodyK = cd.body ? (cd.body.k ? cd.body.k(t, e) * (ins ? ins.k : 1) : opacity) : 0;
      if (opacity <= 0.002 && bodyK <= 0.002) continue;
      const shaped = ins ? { sheet: ins.rect, shape: ins.shape, feather: ins.feather } : {};
      // (a sheet whose inset is another box — the bridge's coming up under its mist: the height on the sheet over
      // which nothing of it shows; none of it while that is under the frame, none of a level wholly over it)
      const ib = ins && cd.inset?.box?.(t);
      const topS = ib ? ib.y0 + 0.5 * ib.h * (1 + (ins.shape < 2 ? ins.shape + 0.12 : 1)) : Infinity;
      if (ib) {
        const ts = cd.card.onScreen(e, { x0: 0, y0: topS, w: 1, h: 1e-3 });
        if (ts && ts.y0 < -ins.feather - my) continue;
      }
      const inner = over.get(cd.id), sunEdge = cd.edge?.(t, e), sunGlow = cd.glow?.(e);
      // (its depth along the view, for the world laid in among the cards: the sky's card (the moon painted on it) always
      // behind it — the range goes on far past their plane)
      const depth = cd.card.z <= SKY_Z ? undefined : cd.nearer ? Math.max(1, e.z - cd.card.z - cd.nearer) : e.z - cd.card.z;
      const behind = inner && inner.k > 0.002 ? { inset: { rect: inner.rect, k: inner.k, shape: inner.shape }, feather: inner.feather } : {};
      const own: Placed[] = [];
      for (const s of this.live.values())
        s.levels.forEach((l, i) => {
          const id = s.plans[i].id;
          if (!l || opacity <= 0.002 || s.def.card(id) !== cd.id) return;
          const alpha = s.def.alpha?.(id, t) ?? 1;
          if (alpha <= 0.002 || l.plan.box.y0 >= topS) return;
          const sk = s.def.shake?.(id, t), sl = cd.slide?.(t);
          const r = cd.card.onScreen(e, { x0: l.plan.box.x0 + (sk?.[0] ?? 0) + (sl?.[0] ?? 0), y0: l.plan.box.y0 + (sk?.[1] ?? 0) + (sl?.[1] ?? 0), w: l.size[0], h: l.size[1] });
          if (!seen(r)) return;
          // (a live level that should be swept shows at half: only a baked one is swept)
          const fade = l instanceof LiveLevel && s.def.sweeps?.(id, t) ? 0.5 : 1;
          own.push({ level: l, rect: r, opacity: opacity * alpha * fade, hides: cd.hides?.(t, id) ?? 0, overRain: cd.overRain?.(t, id) ?? 0, lit: cd.lit, lod: cd.lod?.(e, t), sun: SUNLIT[cd.id], sunEdge, sunGlow, depth, ...behind, ...shaped });
        });
      const b = cd.body && this.bodies.get(cd.id);
      const sh = cd.body?.shift?.(t);
      const rect = b ? cd.card.onScreen(e, sh ? { ...b.box, x0: b.box.x0 + sh[0], y0: b.box.y0 + sh[1] } : b.box) : null;
      if (b && seen(rect) && bodyK > 0.002) {
        // (a body that hides nothing, its mask only taking its level's ink with it as it opens)
        const k = cd.body!.occludes === false ? 0 : bodyK;
        const body = { rect, uv: b.uv, k, rim: cd.body!.rim?.(t) ?? 0, th: cd.body!.th?.(t), grain: cd.body!.grain, band: typeof cd.body!.band === 'function' ? cd.body!.band(t) : cd.body!.band, inkGoes: cd.body!.inkGoes };
        if (own.length) own[own.length - 1].body = body;
        else own.push({ level: null, rect, body, sun: SUNLIT[cd.id], sunEdge, sunGlow, depth, ...behind, ...shaped });
      }
      if (cd.id === 'dqF' && own.length) writ = { level: placed.length, k: opacity * this.writK(t), card: cd };
      placed.push(...own);
      // (the foot's mist over the whole frame: nothing behind it shows — where it is whole, inside its sides, under its
      // dome at its sides)
      if (cd.id === 'foot' && rect && bodyK >= 0.999 && this.footCovers(t, e, mx, my)) break;
      // (the bridge's (far) sheet filling the screen, all of it shown: nothing behind it shows — the sheet itself and
      // its inset covering the screen, and, while the inset's edge is a mist, the screen's corners inside its clear core)
      if (cd.id === 'dqF' && ins && ins.k >= 0.999 && opacity >= 0.999) {
        const m = ins.feather, sr = cd.card.onScreen(e, cd.inset!.sheet);
        const covers = (r: Box | null) => !!r && r.x0 <= -m - mx && r.y0 <= -m - my && r.x0 + r.w >= SCREEN.w + m + mx && r.y0 + r.h >= SCREEN.h + m + my;
        const r = ins.rect, cx = r.x0 + r.w / 2, cy = r.y0 + r.h / 2;
        const core = ins.shape >= 2 || corners.every(([x, y]) => ((2 * (x - cx)) / r.w) ** 4 + ((2 * (y - cy)) / r.h) ** 4 < (ins.shape - 0.5) ** 4);
        if (covers(r) && covers(sr) && core) break;
      }
    }
    return { placed, writ };
  }

  render(enc: GPUCommandEncoder, f: FrameInfo, target: GPUTextureView) {
    const film = f.film, t = f.t, e = DEBUG_EYE ?? this.cam(t);
    const { placed, writ } = this.place(t, e);
    if (placed.length > MAX_LEVELS) throw new Error(`painted: ${placed.length} levels to draw at ${t.toFixed(2)} s (painting.wgsl draws ${MAX_LEVELS})`);
    // the night: falling as we rise; the colour back at dawn
    const sky = film.p('sky', t);
    const night = sky <= 1 ? sky : Math.max(0, 2 - sky);
    // out of black onto the paper at the start, slowly (the crane already moving; the title, read from 1.0 s, out of
    // the dark by then — in 0.6 s the film began with a jump); at the end, a beat after the seal, the light let go
    // into black (painting.wgsl: Look.dim), the last frame black
    const fade = smooth(0, 1.4, t), dim = smooth(this.ti.sealAt + DIM[0], film.duration - DIM[1], t);
    const view = { cx: SCREEN.w / 2, cy: SCREEN.h / 2, field: SCREEN.w, roll: e.roll ?? 0 };
    // what flies, on the frame's own time (its sub-frames add only anti-aliasing: the motion is the streak); what rides
    // with the camera laid before this sub-frame's eye, so that it rides with it through the shutter
    const ch = this.choreo, ft = f.frameTime;
    const flights = this.flights.draw(enc, f, view, e, { focus: ch.focus(ft, e), snow: ch.snow(ft, e), rain: ch.rain(ft), marks: ch.marks(ft, e), bloom: ch.bloom(ft, e) });
    const w = writ && !HIDE.has('ti') && this.ti.draw(enc, t, (b) => writ!.card.card.onScreen(e, b));
    // (the writing only while the frame holds it whole, or nearly: cut by the frame's edge, its last stroke is a stray
    // mark — the title's foot at the top of the frame as the camera follows the petal down to the water)
    const ib = writ && writ.card.card.onScreen(e, this.ti.inkBox(t));
    const inside = (a: number, n: number, S: number) => clamp01((Math.min(a + n, S) - Math.max(a, 0)) / Math.max(n, 1e-6));
    // (and the title under the storm's ink as the wind brings it over: gone as the blow-back ends — held on in the dark
    // over the torn tree it read as a layer left on the screen, not ink on the far sheet; a half block of it cut at
    // the frame's foot as the rise takes it out read as a stray mark)
    // (gone by 风 + 0.5: the title written larger, its tail of a few per cent still read in the torn tree at 8 s)
    const under = t < film.cues.t('迎春[到]', 1) ? 1 - smooth(film.cues.t('风', 0.15), film.cues.t('风', 0.5), t) : 1;
    const whole = ib ? smooth(0.85, 0.97, inside(ib.y0, ib.h, SCREEN.h) * inside(ib.x0, ib.w, SCREEN.w)) * under : 0;
    // the grade, and the sun's edge on the screen: the light's line on the cliff (its height on the 百丈冰 sheet 151 −
    // 136 × light), above it lit
    const ye = K * (151 - 136 * film.p('light', t) - 15), F = 90 / Math.tan(e.fov / 2);
    const edge = 90 + F * ((ye - e.y) / e.z - e.ay), edge2 = 90 + F * ((ye - e.y) / (e.z - TOP_Z) - e.ay);
    const look = {
      night, exposure: 1.3 * (1 - 0.1 * night) * fade, dim,
      tone: [film.p('expo', t), film.p('contrast', t), film.p('tuo', t), film.p('flash', t)] as [number, number, number, number],
      front: this.baoSun(t, e) ?? ([0, 1, edge, 3 + 0.02 * F] as [number, number, number, number]), front2: edge2, warm: film.p('warm', t), glow: film.p('glow', t),
      sun: [1.06, 1, film.p('shadeNight', t), film.p('shadeGain', t)] as [number, number, number, number],
      grain: Q.has('grain') ? Number(Q.get('grain')) : GRAIN * this.grainK(t), bolt: film.p('bolt', t), drift: [this.driftAt(t), t] as [number, number], veil: this.veilAt(t, e),
    };
    // the world in three dimensions, while it is in the film: the night (the moon's light as the 百丈冰 paints it, the
    // valley's mist drifting), its sky left to the cards
    const world = this.drawn(t) && !HIDE.has('world') ? this.shan.draw(enc, f, e, this.worldLook(t, e, night, clamp01(sky - 1), ye)) : null;
    this.painting.draw(enc, target, f, view, placed, look, this.atlas.texture, flights, w && writ ? { ...w, level: writ.level, k: writ.k * whole } : null, world);
    if (!Q.has('nosub')) this.subs.draw(enc, target, f, t, this.subFen(t), night, look.tone[0]);
    if (Q.has('clean')) return;
    this.layer.resize(f.width, f.height);
    const shot = film.shotAt(t) ?? film.shots[film.shots.length - 1];
    this.layer.draw(`${shot.id}|${t.toFixed(3)}|${f.width}`, (g, W, H) => this.captions(g as OffscreenCanvasRenderingContext2D, W, H, film, t, e, placed.length));
    this.painting.drawLayer(enc, target, this.layer);
  }

  /** how the world is seen at t: the night's, turning to the dawn's (d: 0 … 1) as the sky pales — the moon's light
   *  dying and the sun's coming up (its direction changed while the light is lowest: it never sweeps across the land),
   *  the first light on the snow, the range coming out of the night tier by tier behind the cliff, the cloud sea; the
   *  earth's shadow sinking from the highest peaks (日照金山) */
  private worldLook(t: number, e: Eye, night: number, d: number, ye: number): ShanLook {
    const at = this.worldAt(t, e, ye), vanish = Math.min(1300 * 46 ** d, at.vanish!);
    if (d <= 0) return { ...NIGHT, night, fog: [FOG[0], FOG[1], FOG[2], FOG[3] * t], snowLine: SNOW_LINE, vanish, vanishSoft: at.vanishSoft, vanishFrom: at.vanishFrom, glint: this.glintAt(t), skip: SKIP };
    const w = smooth(0.45, 0.55, d), sun = dirOf(-135, 8), m = NIGHT.key;
    const k = [0, 1, 2].map((i) => m[i] + (sun[i] - m[i]) * w), n = Math.hypot(...k);
    const lerp = (a: number, b: number) => a + (b - a) * d;
    return {
      ...NIGHT, night, fog: [FOG[0], FOG[1], FOG[2], FOG[3] * t],
      key: [k[0] / n, k[1] / n, k[2] / n], keyI: 0.9 * (1 - d) + d - 0.6 * Math.sin(Math.PI * d),
      dawn: d, firstLight: d, snowLine: SNOW_LINE, haze: at.haze ?? lerp(9000, HAZE[0]), vanish, vanishSoft: at.vanishSoft, vanishFrom: at.vanishFrom,
      // (the sea coming up out of the night as the light comes: not at once)
      sea: at.sea && t > this.tDive ? at.sea : [SEA_TOP[0], 0, at.sea?.[2] ?? 110, smooth(0, 0.2, d)],
      shadowTop: at.shadowTop, shadowSoft: 140, marks: at.marks, red: at.red, redClimb: at.redClimb, horizon: at.horizon, yuan: at.yuan, skip: SKIP,
    };
  }

  /** what of the world's look goes with the cut, as e sees it at t (ye: the height in the world over which the cards
   *  are lit, m): how far off the land goes into the night and over how far, the earth's shadow, the brush, her red */
  /** the paper's grain at t (× GRAIN): less in the storm, where on the dark ink at its exposure it read as a sensor's
   *  noise */
  private grainK: (t: number) => number = () => 1;
  /** the dive's start (film s) */
  private tDive = Infinity;
  /** the snow blown over the top: its course at t (Look.drift) */
  private driftAt: (t: number) => number = () => 0;
  /** the snow held over the moon after the climb's cut (Look.veil), while it is */
  private veilAt: (t: number, e: Eye) => [number, number, number, number] | undefined = () => undefined;
  /** 冰's cold light down the fall at t (shan.ts ShanLook.glint), while it runs */
  private glintAt: (t: number) => [number, number, number, number] | undefined = () => undefined;
  private worldAt: (t: number, e: Eye, ye: number) => Pick<ShanLook, 'vanish' | 'vanishSoft' | 'vanishFrom' | 'shadowTop' | 'marks' | 'red' | 'redClimb' | 'horizon' | 'haze' | 'sea' | 'yuan'> = () => ({});

  /** the rough cut's notes: the shot and the line being read, small, in a band at the foot */
  private captions(g: OffscreenCanvasRenderingContext2D, W: number, H: number, film: Film, t: number, e: Eye, n: number) {
    const s = H / 1080, shot = film.shotAt(t) ?? film.shots[film.shots.length - 1];
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(0, H - 44 * s, W, 44 * s);
    g.fillStyle = 'rgba(240,236,226,0.92)';
    g.font = `${19 * s}px "PingFang SC", sans-serif`;
    g.textBaseline = 'middle';
    const last = film.cues.lastOnset(t);
    const lc = last >= 0 ? film.cues.chars[last] : null;
    const line = lc && t < film.cues.lines[lc.line].end + 1.2 ? film.cues.lines[lc.line].text.slice(0, lc.col + 1) : '';
    g.fillText(`${t.toFixed(2)}s  ${shot.label}  ${line ? '「' + line + '」' : ''}`, 18 * s, H - 22 * s);
    g.textAlign = 'right';
    const m = this.cards.find((cd) => cd.id === 'cliff')!.card.mag(e);
    g.fillText(`×${m.toFixed(m > 10 ? 0 : 1)}  z ${e.z.toFixed(0)} m  ${n} 层  九九 ${Math.floor(film.p('days', t))}/81`, W - 18 * s, H - 22 * s);
    g.textAlign = 'left';
  }
}
