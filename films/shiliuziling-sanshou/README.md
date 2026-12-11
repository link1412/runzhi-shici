# 十六字令三首

![十六字令三首](cover.jpg)

> 山，快马加鞭未下鞍。惊回首，离天三尺三。
> 山，倒海翻江卷巨澜。奔腾急，万马战犹酣。
> 山，刺破青天锷未残。天欲堕，赖以拄其间。
>
> ——毛泽东，一九三四年到一九三五年

套色木刻动画，40.8 秒（序幕 4.0 秒 + 朗诵与尾声），1920×1080，30 fps。

**山就是字，字就是山。** 三次念「山」，手迹里的三个「山」依次从纸上隆起成真山；片尾从高空俯瞰，群山原来就是全词手迹。墨黑、纸白为底，每首加一版色：夜、晓、青天。

| 其一 · 夜 | 其二 · 晓 |
| --- | --- |
| ![快马加鞭未下鞍](docs/img/ride.jpg) | ![倒海翻江卷巨澜](docs/img/wave.jpg) |
| **其三 · 青天** | **尾 · 全词手迹** |
| ![刺破青天锷未残](docs/img/pierce.jpg) | ![全词手迹](docs/img/page.jpg) |

## 平台：只能在 macOS 上跑

本片**不用**仓库的 WebGPU 水墨引擎。它是独立的原生工程：Swift 写的离线渲染器，加 Metal 着色器，把真三维地形刻成木刻。

- **macOS**：能跑。下面的步骤在 M1 Pro（16 GB，macOS 14，Swift 6.0，Python 3.13）上逐条验证过。
- **Windows、Linux**：跑不了。Swift 有这两个平台的版本，但渲染器用到的 Metal、simd、ImageIO、CoreGraphics 只有苹果系统有。要在别的平台上跑，得把它移植到 WebGPU（着色器改写成 WGSL，场景代码改写成 TypeScript），目前没有做。
- 它不在 pnpm 工作区里，`apps/studio`（片场）里也没有它，`pnpm dev` 看不到这部片。

## 从克隆到一帧画面

命令都在本目录（`films/shiliuziling-sanshou`）下执行。括号里是 M1 Pro 上的实测时间。

**0. 准备**

- Xcode 命令行工具（提供 `swiftc`）。
- Python 3，装 numpy、scipy、Pillow、numba。
- 两份不在仓库里的素材：手迹图库和奔马素材，见[不在仓库里的东西](#不在仓库里的东西)。没有它们，第 1 步做不了。

**1. 生成素材**（共约 2 分 10 秒，写出 1.2 GB 到 `assets/gen/`）

```sh
python3 tools/prep_text.py       # 宋体题字，用 macOS 系统字体 Songti SC（不到 1 秒）
python3 tools/prep_glyphs.py     # 手迹图集（约 17 秒）
python3 tools/prep_horses.py     # 奔马图集（约 4 秒）
python3 tools/prep_terrain.py    # 七块地形与刻线：night sea pillar g1 g17 g33 page（约 1 分 50 秒）
```

`prep_terrain.py` 后面可以只跟其中几个名字。四个脚本的结果是确定的：重新生成的 JSON 与仓库里的逐字节相同。

**2. 编译渲染器**（约 20 秒）

```sh
sh tools/build.sh                # → build/render
```

着色器不在这一步编译：渲染器启动时从 `--root` 下的 `src/*.metal` 读源码现编。

**3. 渲染单帧**（1280×720 三帧约 2 秒）

```sh
build/render --root . --stills 2.2,12.8,21.2 --size 1280x720
# → out/stills/t012.20.png  t022.80.png  t031.20.png
```

上面「其一、其二、其三」三张剧照就是这条命令的结果。

### 时间怎么算

全片的时间一律用**朗诵录音的秒数**：0 是录音开头，序幕在 −4 到 0 之间，尾声到 36.8。成片时间 = 录音时间 + 4。单帧的文件名是录音时间加 10（`--stills 2.2` → `t012.20.png`）。各段的起止见 [`docs/DESIGN.md`](docs/DESIGN.md) 的时间表。

## 出成片

成片要带声音，所以除了上面三步，还要有朗诵录音。录音不随仓库分发（出处见 [`SOURCES.md`](SOURCES.md)），自备后放到 `assets/audio/`：

| 文件 | 来历 | 谁用它 |
| --- | --- | --- |
| `vocals.wav` | 用 demucs（`htdemucs_ft`）从原录音分离出的人声轨 | `voice.py`、`align.py` |
| `voice.wav` | `voice.py` 从 `vocals.wav` 里只留朗诵 | `mix.py` |
| `music.wav` | demucs 同时分离出的伴奏轨 | 只有 `music.py` |

```sh
python3 tools/voice.py           # vocals.wav → assets/audio/voice.wav（约 4 秒）
python3 tools/mix.py             # 朗诵 + 程序合成的音效 → out/mix.wav（约 11 秒）
tools/film.sh                    # 全片 → out/shiliuziling_1080p.mp4（1920×1080，2 倍超采样，30 fps）
```

- `voice.py`、`mix.py` 另需 matplotlib 和 `ffmpeg`；`film.sh` 需要 `ffmpeg`。
- `tools/film.sh <宽x高> <超采样> <输出.mp4> [crf]` 可以改尺寸，帧经管道直接进编码器，不落盘。先出一版小的检查节奏很快：`tools/film.sh 640x360 1 out/test.mp4 28` 全片 1224 帧约 35 秒。
- 没有 `out/mix.wav` 时 `film.sh` 会失败；单帧不受影响。
- 逐字对齐 `assets/audio/alignment.json` 已在仓库里，换录音才需要重做：`python3 tools/align.py`（要 soundfile、torch、torchaudio、transformers，会下载 wav2vec2 中文模型）。
- `tools/music.py` 只是分析原曲伴奏的响度与节拍（→ `assets/audio/music.json`，要 soundfile、librosa、matplotlib），供设计时参考，渲染器不读它。

## 不在仓库里的东西

仓库里只有源码、文档、剧照和几个小的 JSON。

| 内容 | 怎么来 |
| --- | --- |
| `assets/gen/` 的二进制：`*.h` `*.aux` `*.strk` `*.ink`、`glyphs.rgba`、`text.rgba`、`horses.rgba`（共 1.2 GB） | 第 1 步生成。同时生成的 JSON 在仓库里 |
| 手迹图库：逐字墨密度、笔顺 | `prep_glyphs.py`、`prep_terrain.py` 默认到**仓库的同级目录**找 `mao-poetry-delivery/library`；用环境变量 `MAO_POETRY_LIBRARY` 可指到别处 |
| 奔马素材 | `prep_horses.py` 默认到仓库的同级目录找 `shici-dlh-material/assets/gallop/t03`；用 `GALLOP_SRC` 可指到别处 |
| 朗诵录音、混音、成片 | 录音属第三方权利，不分发 |
| `build/`、`out/` | 编译和渲染的产物 |

## 渲染器参数

```text
build/render [--root <目录>] [--size <宽x高>] [--ss <倍数>] [--stills <t1,t2,…>] [--out <目录>]
             [--fps <帧率>] [--from <秒>] [--to <秒>] [--clean] [--cam ex,ey,ez,tx,ty,tz,fov[,roll]]
```

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `--root` | 当前目录 | 工程目录，从这里读 `src/*.metal` 和 `assets/` |
| `--size` | `960x540` | 输出尺寸 |
| `--ss` | `1.5` | 超采样倍数 |
| `--stills` | 无 | 给了就只出这几个时刻的 PNG；不给就把 RGBA 原始帧连续写到标准输出（`film.sh` 的用法） |
| `--out` | `<root>/out/stills` | 单帧的输出目录 |
| `--fps` `--from` `--to` | `30` `-4` `36.8` | 连续输出时的帧率与起止时间 |
| `--clean` | 关 | 封面底图用：去掉题字、侧边压暗与闪白 |
| `--cam` | 无 | 手动指定相机：眼睛位置、目标点、视角，可加滚转 |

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
| `tools/prep_*.py` | 素材：题字、手迹、奔马、地形 |
| `tools/align.py` `voice.py` `mix.py` `music.py` | 声音：对齐、人声、混音、原曲分析 |
| `tools/build.sh` `film.sh` `cover.py` | 编译、出片、封面排字 |

## 封面

```sh
build/render --root . --size 3200x2400 --ss 2 --clean --cam 1.6,4.2,36.2,5.8,15.2,0,47.5 --stills 23.4 --out out/cover/bg43
build/render --root . --size 2400x3200 --ss 2 --clean --cam 1.6,4.2,36.2,2.6,15.6,0,47.5 --stills 23.4 --out out/cover/bg34
python3 tools/cover.py           # 排题字 → out/cover/shiliuziling_cover_{3x4,4x3}.{jpg,png}
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [`docs/DESIGN.md`](docs/DESIGN.md) | 设计：构思、创作背景、木刻形式、逐段时间表 |
| [`SOURCES.md`](SOURCES.md) | 材料出处与署名，以及对手迹图库的订正 |
