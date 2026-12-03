# 卜算子·咏梅 · Mao's calligraphy, written stroke by stroke

The film writes Mao's own manuscript of the poem in time with 方明's reading, as it does for 《浪淘沙·北戴河》 (the
题画诗 approach). The same method and the
same tools are used, generalized to a second poem (`CALLI_POEM=yongmei`). 浪淘沙's outputs are unchanged, byte for byte.

| What | Where |
|---|---|
| sources (gitignored) | `films/busuanzi-yongmei/assets/calligraphy/raw/` |
| cleaning, segmentation (T01) | `films/busuanzi-yongmei/assets/calligraphy/t01/` (`clean.py`, `segment.py`, `clean/`, `glyphs/`, `density/`, `index.json`) |
| writing order (T09) | `tools/calligraphy/strokes_yongmei.txt` → `films/busuanzi-yongmei/assets/calligraphy/t09/` (`arrival/`, `paths/`, `index.json`, `atlas.json`, `atlas.bin.gz`) |
| recitation | `films/busuanzi-yongmei/assets/audio/alignment.voice.noxu.json` (the wav is not in the repository) |
| review sheets, preview | `out/calli-yongmei/` (`review/`, `author1/`, `poem.mp4`, `atlas_density.png`) |

Rebuild:

```
python3 films/busuanzi-yongmei/assets/calligraphy/t01/clean.py
python3 films/busuanzi-yongmei/assets/calligraphy/t01/segment.py
CALLI_POEM=yongmei python3 tools/calligraphy/write.py          # T09 + review sheets + atlas
CALLI_POEM=yongmei python3 tools/calligraphy/preview.py poem   # CPU preview with the voice
CALLI_POEM=yongmei python3 tools/calligraphy/author_sheet.py --single   # the gridded sheets used to author the strokes
```

## 1 · Source and provenance

There is only one brush manuscript: **M1**. It has four pages, is in cursive (狂草), and is dated 「一九六二年一月作」. It is
held by the 中央档案馆 (Central Archives). Mao sent it to 康生 with a letter of 1962-01-12: 「近作咏梅词一首…并请送沫若一阅…外附陆游咏梅词一首」.
According to 李奕明 (sohu, 2021), there are also three hard-pen drafts, two dated 1961-12-27 and one dated 1962-12. None of them
is a brush work. The 刘思齐 wedding 中堂 (1962) is known from text only, and no image of it was found.

**Credit:** 毛泽东手书《卜算子·咏梅》(1962年1月), 中央档案馆藏. The images were first published by 国家档案局「档案天天看·毛泽东系列」
on 2013-12-05 and re-published by 中新网 on 2013-12-16. Copyright: Mao died in 1976. Under PRC law his calligraphy enters
the public domain in China on 2027-01-01; the scans are not public domain before that date.

### Candidates found

All candidates were viewed in the browser only.

| # | Source | Pixels | Watermark | Quality | What |
|---|---|---|---|---|---|
| A | 中新网 2013-12-16, `chinanews.com.cn/cul/2013/12-16/5624288*.shtml` (R01) | 450×636 / 631 / 630 / 629 | 「中央档案馆」, large, across every page | JPEG at 63 / 53 / 54 / 66 kB | M1, p1–p4. **This is the one used** (raw/). |
| B | 国家档案局 2013-12-05, `saac.gov.cn/zt/2013-12/05/content_30724.htm` (and `_2`, `_3`, `_4`), files `attachement/jpg/site2/20131129/00256493774d14028a3710.jpg`, `…3711`, `…3712`, `…3813` | the same 450 px | the same | better JPEG on p1–p3 (104 / 90 / 90 kB); p4 is identical to A (66 kB) | M1, the official first publication. **Worth downloading** (permission needed): the same pixels with less compression. |
| C | sohu 2021-08-05 (李奕明), `sohu.com/a/481499278_120386063`: phone photos of a book plate (pp. 290, 292) | 1920×1245 (p1+p2), 1920×1459 (p3+p4 and the 陆游 page) | **none** | about 1.9× the resolution, but with show-through, an uneven light and perspective | M1, from a printed book. **The best reference.** I used it to read the doubtful glyphs and the writing order. To use it as a source, it would need a homography and flat-fielding per page (permission needed to download). |
| D | yidianzixun article `0LKWHtAe` (now redirects) | 553×782 | none | p1 only | M1, p1 |
| E | 163.com / liumenghao horizontal composites (raw/) | 640×288, 640×276 | none | lower per glyph | M1, cut out and laid out in a row (R01) |
| F | dswxyjy, signed with seals | 400×185 | none | a commercial 集字 | do not use |
| — | 163 KHNFKRNP (640×1553), sohu 798672721 (720×1280) | | | | modern calligraphers, not Mao |
| — | cnr.cn | 450×636 | yes | | a copy of A |

The p4 JPEG's EXIF records a 5676×7888 original. A scan about 12× larger exists at the archive or the agency. Asking them
for it is the way to final-quality edges.

## 2 · Cleaning (T01, `clean.py`)

The watermark is a white layer over a black shadow, and its position is the same on every page apart from a vertical
offset (0, −3.25, −4.0, −4.75 rows). It is fitted per pixel by least squares on the paper of all four pages:
`out = in·(1 − αw − αb) + 255·αw`.

The fit is then inverted wherever ink runs under the watermark (1868 / 1616 / 1508 / … px per page). Four steps follow:

1. Residue below 0.14 density is dropped.
2. Components that lie wholly in the watermark and never reach 0.55 are dropped.
3. One-to-two-pixel seams through strokes are filled.
4. A 3×3 median raises dark ink inside the letters.

I checked every glyph under the watermark against the sohu book photo (C). No ink was invented or lost. Faint hatching
remains inside 崖 and 花. The four pages are laid right to left as one sheet, 1800×636 (`clean/clean.json`).

## 3 · Segmentation (`segment.py`)

The glyphs are separated with reviewed rectangles. Each core component goes to the rectangle that holds most of it.

| Item | Count / detail |
|---|---|
| Polyline cuts, where a stroke runs on into the next character | 5: 算→子, 风→雨, 送→春, 百→丈, 待→到 |
| Forced owner | 1: the hairline from 漫 to 时 goes to 漫 |
| Specks dropped | 8 |
| Unclaimed ink | none |
| Excluded | the page numbers, the preface 「仿陆游，反其意而用之。」 and on p4 「附陆游卜算子咏梅词一首」 |

**65 items: 57 glyphs and 8 punctuation marks.**

| n | Glyphs | Column(s) |
|---|---|---|
| 1–5 | the title 卜算子 咏梅 | 1–2 |
| 6–49 | the eight lines, with Mao's ，。，。，。，。 | 3–12 |
| 50–57 | the date 一九六二年一月作 | 13 |

The punctuation stems are `NN_p1`, where NN is the glyph that comes before the mark.

The index has, per item, its column, page, bbox, centroid and crop. T09's index adds the column axes, each glyph's
`axisDx` and its `advance` down the column. These describe Mao's layout: 3 to 8 glyphs per column, sizes varying about 4×,
and 待到山花 small at the foot of p3's first column.

### Readings to flag

- **崖 or 岩** (glyph 19, `19_崖`). Under the 450 px watermark it is ambiguous. On the book photo it reads as 山 over 石,
  with a closed 口 loop. That is **悬岩**, not the standard 悬崖. It is kept as `char: 崖` so it matches the recitation.
  The director should decide whether to show it, and whether to say in the credits that this is the manuscript's reading.
- **丛** is written in its traditional form **叢** (`47_丛`, 11 strokes, the densest glyph).
- **The date reads 一九六二年一月作**, confirmed on the book photo. 方明 reads the standard 「一九六一年十二月」. Both have
  eight characters, so the written date is matched to the voice **glyph for glyph** (一→一, 九→九, 六→六, 二→一, 年→年,
  一→十, 月→二, 作→月). The writing follows the voice's rhythm but shows other words. **The director must decide** among:
  (a) write Mao's date in time with the reading, as now; (b) write it after the poem, unrecited, as on his page
  (Mao wrote it last); (c) leave it out.
- **The preface** on the manuscript is 「仿陆游，反其意而用之。」. The standard text is 「读陆游咏梅词，反其意而用之」. The
  recording has had its preface cut, so the preface is not segmented. It is on p1, columns 2–3, if it is ever wanted.

## 4 · Writing order (T09, `tools/calligraphy/strokes_yongmei.txt`)

The order was authored from the gridded author sheets (`out/calli-yongmei/author1/`). Where the 450 px scan leaves the
order open, I read it from the thickness of the strokes (the pressed 起笔, the hairline 收笔/牵丝) and from the book photo.
I checked it on the review sheets (`out/calli-yongmei/review/sheet_*.png`): numbered strokes over the ink on the left,
and the arrival colour on the right. Every inked pixel is reached.

General rules, as for 浪淘沙: 横 left to right, 竖 down, 撇 down-left, 捺 down-right. Where a hairline joins two
strokes, they are one movement (牵丝). Punctuation: a comma is pressed and flicked down-left; a 。 is drawn round
anticlockwise from the top.

Glyph decisions worth knowing:

| Glyph | Decision |
|---|---|
| 算 | 竹 as a 'v' dot, then its right half sweeping back into 目. 目's foot runs out left to the far end and comes back right as 廾's long 横. The two lines lie 6 % apart, so the route is pinned with `!` points. |
| 子, 已, 在, 飞 | One movement each. |
| 咏 | 口 as two dots. 永: the dot, the 横折钩, the 撇, then the right side, whose thread runs down-left toward 梅. |
| 梅 | 木's 横 as a loop that runs on down the 竖. 每's 撇 begins as a hairline from the left. |
| 风 | The left 撇 first. Then 几 and the inside as one movement: round the hook, back left along the inner 横, through a small loop, down the long 撇. |
| 雨 | The top 横, the short left 竖, then 冂 rising from the 竖's foot as one long hairline, the middle 竖, then the dots (the left ones as a loop). |
| 春 (×4) | The 横s first (a zigzag or a loop). The centre comes down as 人's 撇, back up-right as the 捺, and round 日 at the foot. |
| 归 | 刂: the dot into the long 竖, which ends in its hook. 彐: the top tick, then the long 横折 from a hairline that crosses the 竖, then the inner 横s. |
| 到 (×2) | 至 down to its 提, which runs round into 刂's big hook. 刂's short 竖 (the separate dot) comes last. |
| 是 | 日 as one loop. 疋 out of its last stroke as a 'Z', ending in the long flat 捺. |
| 悬 | 县's top loop, then 目 and 厶 as one long movement. The thin 撇. The dot. 心 last as a single long stroke. |
| 崖/岩 | 山 as a zigzag, the left hairline, then 厂's 横 as a hairline running into its heavy 撇, then 口 as a loop, then the little foot. |
| 丈 | The 横 as a small knot, then the 撇 round a loop and out as the 捺. The dot at the top right comes last. |
| 冰 | 冫's two dots. Then 水: 竖钩, left 撇, the crossing 撇, the 捺. |
| 犹 | 犭's 撇 into the 弯钩, then its last 撇. 尤: 横, the long hairline 撇, the inner 撇, then the 竖弯钩. |
| 枝 | 木's 撇 runs back up as the thread into 支, which is written as one movement. 木's dot comes last. |
| 俏 (×2) | 亻. Then 肖: 小's 竖 and dots (as a 横), then 月. |
| 不 | 横 and 撇 as a 'v', the arc, its 竖 hook, then the dot. |
| 把 | 扌's 横, the 竖钩, then the 提 running up into 巴's frame. 巴's 竖弯钩 comes last. |
| 来 | The top 横, the dots as a zigzag running out along the second 横, then the 竖 last. |
| 报 | 扌 as 横折竖钩, the 提, then 𠬝: the two top strokes, the 卩, 又's 撇, and the 捺 as a loop. |
| 待 | 彳, then 寺 in one movement from the 提. |
| 烂 | Written 爛-like. 火 (four strokes), then the right part (the dots, 横, 竖, and the closing 横折). |
| 漫 | 氵 in three. 曼: two loops for 日/罒, then 又, whose 捺 is the long tail down toward 时. |
| 时 | 日 as one loop, whose last 横 rises into 寸's 横. Then 寸's 竖钩, which returns as the hook. Then the dot. |
| 她 | 女's 撇点 and 撇, then its 提 running on into 也's 横折. Then 也's 竖 and 竖弯钩. |
| 叢 | 11 strokes: the 横s and 竖s of 丵 from the top, the long centre 竖, then the 撇 and 又. |
| The date | Plain 行书: 一, 九, 六, 二, 年, 一, 月, 作 in standard order. |

**Durations:** 0.30–0.75 s per glyph (paceScale 0.49), and 0.10 s per punctuation mark. Thirteen dense glyphs reach
the 0.75 s cap: 算, 归, 悬, 崖, 犹, 俏 (the second), 把, 报, 烂, 漫, 时, 她, 叢. In the recitation's own timing, the voice
squeezes many of them further.

Glyphs that the review sheets show as only approximate (the order is right; the path shortcuts a loop): **崖** (the
left hairline), **报** (卩's heavy left side is filled rather than traced) and **春** at 32 and 35 (the knot in the
centre). This is invisible at the size the film writes.

## 5 · Timing

`timing.py` and `common.POEMS["yongmei"]` set the timing. The recitation has 11 lines:

| Recited line | Glyphs |
|---|---|
| 0: 卜算子 | n 1–3 |
| 1: 咏梅 | n 4–5 |
| 2: the date | n 50–57, glyph for glyph (see §3) |
| 3–10: the eight lines | n 6–49 in order, each line followed by its punctuation |

That gives 57 characters in the alignment and 57 glyphs written. The hand lands 0.12 s before each onset (LEAD).
Fast speech squeezes a glyph to 0.55 of its natural duration at most. A line's last glyph keeps its own pace, and its
punctuation follows 0.06 s later.

Unlike 浪淘沙, **the title is recited**, so there is no pre-roll. The writing runs from 0.88 s (卜, alignment time) to
40.7 s (the last 。).

**In the film:** the voice's t = 0 is film time 2.0 s (PRE). Pass `offset: 2.0` to `writeTimes`, so 卜 lands at
2.88 s film time. `preview.py` uses 0.6 s of silence before the voice, because there is no pre-roll.

## 6 · What the runtime needs for a second atlas (`packages/engine/src/media/calligraphy.ts`, untouched)

The data format is unchanged: `index.json`, `atlas.json`, `atlas.bin.gz`, `paths/`. A `Calligraphy` initialised with
`init(gpu, '/assets/yongmei/calligraphy/t09/')` reads it. Vite serves the repository root (`publicDir: false`), so
`/assets/yongmei/…` is served in the same way as `/assets/calligraphy/…`. A stage sync must include the new folder.

Five changes, all backward compatible:

1. **The shared cache is keyed per device only.** `const shared = new WeakMap<GPUDevice, Promise<Shared>>()`. A second
   `init` with another `base` on the same device gets 浪淘沙's atlas. Key it per device *and* base, for example
   `WeakMap<GPUDevice, Map<string, Promise<Shared>>>`.
2. **`LINES` and `poemLines` are 浪淘沙's.** `poemLines` takes `n >= 7` and the ten hard-coded lines. Make the poem a
   parameter: `{ lines: (string | [recited, written])[], firstN, lineN?: Record<number, number[]> }`, the twin of
   `common.POEMS`. 浪淘沙 is the default. For 咏梅:
   - `lines = ['卜算子', '咏梅', ['一九六一年十二月', '一九六二年一月作'], '风雨送春归', …, '她在丛中笑']`
   - `firstN = 1`
   - `lineN = { 2: [50, 51, 52, 53, 54, 55, 56, 57] }`

   The `char` check compares the written text.
3. **`TITLE_IDS`** (1–6) is 浪淘沙's unrecited pre-roll. 咏梅 has none, because its title is recited lines 0–1. Make
   it per poem as well (`preroll: []`).
4. **`writeTimes`** only needs `poemLines(index, poem)`. The rest is generic. Use `offset: 2.0` for the film.
5. **Placement:** 咏梅 has 13 columns over four pages, a single-glyph column (笑) and a two-glyph column (咏梅). For
   columns with one or two glyphs, `columnAxis` falls back to a vertical line through the centroids' mean. Any layout
   that follows Mao's columns should treat the page breaks (between columns 4|5, 8|9 and 11|12) as it likes. The
   index carries `page` in T01's index if needed.

Atlas: 2048×1840 (rg8 ink + r16f arrival, 15 MB raw), 2.9 MB gzipped, against 浪淘沙's 3.5 MB.

## 7 · Open questions for the director

1. **The date.** Write 一九六二年一月作 in time with the spoken 「一九六一年十二月」, write it unrecited after the poem,
   or leave it out? (§3)
2. **崖 or 岩.** The manuscript reads 悬岩. Show it as written (it is Mao's hand), and note it?
3. **The source.** Should I download B (the official, less-compressed 450 px pages) and C (the book plate photos,
   1.9× and without the watermark) to redo the cleaning? Both need your permission. A real high-resolution scan
   (5676×7888 exists) would have to come from the 中央档案馆.
4. **The preface** 「仿陆游，反其意而用之。」 differs from the standard text and is not used. Confirm.
