# 十六字令三首

![十六字令三首](cover.jpg)

> 山，快马加鞭未下鞍。惊回首，离天三尺三。
> 山，倒海翻江卷巨澜。奔腾急，万马战犹酣。
> 山，刺破青天锷未残。天欲堕，赖以拄其间。
>
> ——毛泽东，一九三四年到一九三五年

40.8 秒（序幕 4.0 秒 + 朗诵与尾声），1920×1080，30 fps。套色木刻动画：**山就是字，字就是山。** 三次念「山」，手迹里的三个「山」依次从纸上隆起成真山；片尾从高空俯瞰，群山原来就是全词手迹。

**本片不用仓库的 WebGPU 水墨引擎。** 它是一个独立的原生工程：Swift 写的离线渲染器加 Metal 着色器，把真三维地形刻成木刻。只在 macOS 上跑；不在 pnpm 工作区里，`apps/studio` 里也没有它。

## 文档

| 文档 | 内容 |
| --- | --- |
| [`docs/DESIGN.md`](docs/DESIGN.md) | 设计：构思、创作背景、木刻形式、逐段时间表 |
| [`SOURCES.md`](SOURCES.md) | 材料出处与署名，以及对手迹图库的订正 |

## 代码

| 路径 | 内容 |
| --- | --- |
| `src/main.swift` | 命令行入口与 Metal 渲染器：管线、渲染目标、地形纹理、逐帧渲染、输出 |
| `src/scenes.swift` | 分段表 `CUTS`（按朗诵时间卡点）、各段配色、`Director`：每一段的镜头与画面 |
| `src/meshes.swift` | 三维噪声、剑峰、巨浪、天穹碎片的网格 |
| `src/assets.swift` | 读 `assets/gen` 与逐字对齐；地形高度查询 |
| `src/util.swift` | 数学、缓动、关键帧轨道、相机 |
| `src/common.metal` | 帧常量、噪声、刻线 |
| `src/terrain.metal` | 地形与顺坡刻线、山成海的浪 |
| `src/sky.metal` | 天空与星 |
| `src/sprites.metal` | 人马、红旗、火把与光晕 |
| `src/special.metal` | 剑峰、巨浪、裂开的天 |
| `src/post.metal` | 后期、题字与手迹叠加 |
| `tools/` | 素材、声音、编译、出片（见下） |

着色器在运行时编译，渲染器从 `--root` 下的 `src/*.metal` 读它们。

## 运行

需要 macOS（Metal）、Xcode 命令行工具（`swiftc`）和 `ffmpeg`；Python 工具另需 numpy、scipy、Pillow、numba（素材），soundfile、librosa、matplotlib（`music.py`），torch、torchaudio、transformers（`align.py`）。命令都在本目录下执行。

```sh
sh tools/build.sh                                         # 编译渲染器 → build/render
build/render --root . --stills 2.2,12.8 --size 1280x720   # 单帧检查 → out/stills/
tools/film.sh                                             # 成片 → out/shiliuziling_1080p.mp4（1920×1080，2 倍超采样；需要 out/mix.wav）
```

`--stills` 的时间是朗诵音频的秒数，成片时间 = 它 + 4。`tools/film.sh <宽x高> <超采样> <输出.mp4> [crf]` 把帧经管道直接送进编码器，不落盘。

渲染前要先有 `assets/gen/` 里的二进制素材，见下一节。

## 素材与声音：哪些不在仓库里

仓库里只有源码、文档和小的 JSON。下面这些不进 Git，要在本地生成或自备：

| 内容 | 怎么来 |
| --- | --- |
| `assets/gen/` 的二进制（`*.h` `*.aux` `*.strk` `*.ink`、`glyphs.rgba`、`text.rgba`、`horses.rgba`） | 下面的 `prep_*.py` 生成；同时生成的 JSON 在仓库里 |
| 手迹图库（逐字墨密度、笔顺） | 不在本仓库。`prep_glyphs.py`、`prep_terrain.py` 默认到仓库同级目录找 `mao-poetry-delivery/library`，可用环境变量 `MAO_POETRY_LIBRARY` 指到别处 |
| 奔马素材 | 不在本仓库。`prep_horses.py` 默认到仓库同级目录找 `shici-dlh-material/assets/gallop/t03`，可用 `GALLOP_SRC` 指到别处 |
| 朗诵录音（`assets/audio/*.wav`、`*.m4a`）、混音 `out/mix.wav`、成片 | 录音属第三方权利，不分发，出处见 `SOURCES.md` |

```sh
# 在工程目录外运行 python，避免当前目录污染
python3 tools/prep_glyphs.py      # 手迹图集
python3 tools/prep_horses.py      # 奔马图集
python3 tools/prep_text.py        # 宋体题字（macOS 系统字体 Songti SC）
python3 tools/prep_terrain.py     # 地形与刻线：night sea pillar g1 g17 g33 page，可只给其中几个名字
python3 tools/align.py            # 逐字对齐 → assets/audio/alignment.json（输入 assets/audio/vocals.wav）
python3 tools/voice.py            # 朗诵人声 → assets/audio/voice.wav（输入 assets/audio/vocals.wav）
python3 tools/mix.py              # 人声 + 程序合成的音效 → out/mix.wav
```

`tools/music.py` 只是分析原曲伴奏的响度与节拍（→ `assets/audio/music.json`），供设计时参考，渲染器不读它。

## 封面

```sh
build/render --root . --size 3200x2400 --ss 2 --clean --cam 1.6,4.2,36.2,5.8,15.2,0,47.5 --stills 23.4 --out out/cover/bg43
build/render --root . --size 2400x3200 --ss 2 --clean --cam 1.6,4.2,36.2,2.6,15.6,0,47.5 --stills 23.4 --out out/cover/bg34
python3 tools/cover.py            # 排题字 → out/cover/shiliuziling_cover_{3x4,4x3}.{jpg,png}
```
