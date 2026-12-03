# 卜算子·咏梅

![卜算子·咏梅](cover.jpg)

> 风雨送春归，飞雪迎春到。已是悬崖百丈冰，犹有花枝俏。
> 俏也不争春，只把春来报。待到山花烂漫时，她在丛中笑。
>
> ——毛泽东，一九六一年十二月

43.8 秒，1920×1080，24 fps，方明朗诵。黄昏的断桥孤梅，一片落瓣被风托起，上崖成雪；夜里的冰崖上一枝梅开，月在枝后长大；天亮，红从她身边漫过万山。题目和全诗用主席手迹在画中写出。

id `yongmei`：`/?film=yongmei`，资源 `/assets/yongmei/…`，着色器 `yongmei/…`。

```sh
pnpm dev
# http://localhost:5180/?film=yongmei&animatic=painted&bake&clean
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [`docs/DESIGN.md`](docs/DESIGN.md) | 总设计：构思、画法、颜色、声音 |
| [`docs/shots/`](docs/shots) | 分镜，v4 → v8（v8 为现行版）；`00-timing.md` 是朗诵的逐字时间与节拍表 |
| [`docs/calligraphy.md`](docs/calligraphy.md) | 手迹的字形提取、笔顺与书写时间 |
| [`docs/brush/`](docs/brush) | 毛笔与画梅 |
| [`docs/paint/`](docs/paint) | 定妆画、月、飞的东西（雪与花瓣） |
| [`docs/vision/`](docs/vision) | 颜料光学、人眼适应、反解颜料 |
| [`docs/research/`](docs/research) | 调研：手稿、先例、颜料、参考画作、笔、梅谱 |
| [`SOURCES.md`](SOURCES.md) | 材料出处 |

## 代码

| 路径 | 内容 |
| --- | --- |
| `src/index.ts` | `FilmDef`：选哪版朗诵与对齐、哪种画面 |
| `src/sequence.ts` | 镜头表，全部按朗诵的字卡点 |
| `src/painted.ts` | 成片：各幅画分层合成、运镜、光与季节 |
| `src/paintings/` | 各幅画（断桥、老梅、冰崖、泼彩、月……） |
| `src/shan.ts`、`src/shaders/shan*.wgsl` | 三维的山 |
| `src/flights.ts`、`src/flight.ts` | 雪与花瓣 |
| `src/inscription.ts`、`src/subtitles.ts` | 题画与字幕（手迹） |
| `src/labs/` | 实验室（`?lab=…`） |

## 声音

录音与配乐不随仓库分发。若自备，放到 `assets/audio/`：

| 文件 | 用途 |
| --- | --- |
| `fangming_yongmei_voice_nodate_48k.wav` | 成片用的朗诵，与 `alignment.voice.nodate.json` 对齐 |
| `fangming_yongmei_voice_noxu_48k.wav` | `&date`：保留日期、去小序 |
| `fangming_yongmei_voice_48k.wav` | 分镜版或 `&xu`：含日期与小序 |
| `qiansixi_flute.wav` | `scripts/mix_music.py` 混音用的笛子 |

换一版录音时，要重新做逐字对齐（`tools/align/`）并更新对应的对齐 JSON。混音：

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements-tools.txt
.venv/bin/python films/busuanzi-yongmei/scripts/mix_music.py out/renders/yongmei.mp4 out/renders/yongmei-mixed.mp4
```
