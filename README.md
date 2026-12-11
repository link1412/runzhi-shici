# 润之诗词 · runzhi-shici

<p>
  <a href="films/busuanzi-yongmei"><img src="films/busuanzi-yongmei/cover.jpg" width="49%" alt="卜算子·咏梅"></a>
  <a href="films/shiliuziling-sanshou"><img src="films/shiliuziling-sanshou/cover.jpg" width="49%" alt="十六字令三首"></a>
</p>

毛泽东诗词的动画，**每首诗词一部片**，主席手迹按朗诵逐字写出。

水墨的各片共用仓库里的**一套水墨引擎**，画面全部在浏览器里用 WebGPU 实时算出来：宣纸、墨的洇散、毛笔的笔肚与笔锋、矿物颜料的光学、人眼在夜里的适应。《十六字令三首》是另一种画法：套色木刻，用独立的 Swift + Metal 渲染器，只能在 macOS 上跑。

*Animations of Mao Zedong's poems, one film per poem, with the poet's own calligraphy written stroke by stroke in time with the recitation. The ink-wash films share one engine and render in real time with WebGPU: simulated xuan paper and ink, a physical brush, spectral pigments, night vision. 《十六字令三首》 is a colour woodcut instead, made with a standalone Swift + Metal renderer (macOS only).*

## 片目

| 作品 | 目录 | 画法 | 在哪儿跑 | 状态 |
| --- | --- | --- | --- | --- |
| 卜算子·咏梅（1961） | [`films/busuanzi-yongmei`](films/busuanzi-yongmei) | 水墨 | 浏览器（WebGPU），用本仓库的引擎和片场 | 完成：43.8 s，1920×1080，24 fps |
| 十六字令三首（1934–1935） | [`films/shiliuziling-sanshou`](films/shiliuziling-sanshou) | 套色木刻 | 仅 macOS（Swift + Metal），独立工程 | 完成：40.8 s，1920×1080，30 fps |

下面「引擎」「运行」「加一首新的」几节讲的都是水墨各片。《十六字令三首》不走引擎和片场，怎么编译、出片见[它自己的 README](films/shiliuziling-sanshou)。

计划中的各首见 [`films/README.md`](films/README.md)。

## 引擎里有什么

- **纸与墨**：程序生成的宣纸纤维；墨在纸里的流动是格子玻尔兹曼（D2Q9）模拟，浓淡、洇、飞白都是算出来的。
- **毛笔**：笔毫的力学与吸墨，按笔画意图编译成笔触；中锋、侧锋、起收笔。
- **颜料与颜色**：光谱 Kubelka–Munk 混色，矿物颜料（蛤粉、胭脂、石青……）的实测数据；人眼从明视到暗视的适应。
- **书法**：从手稿提取字形与笔顺，按朗诵的逐字对齐一笔一笔写出。
- **时间**：一切按朗诵的字来卡点（`'迎春[到]'`、`'枝[俏]'`），换一版录音只需换对齐文件。
- **出片**：无头 Chrome 逐帧渲染，FFmpeg 编码；多子帧采样的运动模糊。

## 结构

```text
packages/engine/          @runzhi/engine：各片共用的引擎
  src/                    core render export debug film media paint brush pigments vision unmix
  src/shaders/            共用 WGSL
  assets/brush/           笔的标定、飞白浮雕、预编译笔触
films/<词牌>-<题目>/       每首一部片（@runzhi/<目录名>）
  src/                    影片、镜头、运镜、字幕、题画；paintings/ 各幅画；labs/ 实验室
  src/shaders/            本片 WGSL，注册为 '<id>/<文件>'
  assets/                 本片资源，浏览器里是 /assets/<id>/…
  docs/                   设计、分镜、调研
films/shiliuziling-sanshou/  例外：独立的 Swift + Metal 工程（套色木刻），不依赖引擎，没有 package.json
apps/studio/              片场：?film=<id> 播放、调试、导出任何一部片
tools/                    无头渲染、开发服务器插件、书法、对齐、音频、笔、颜色
```

依赖只有一个方向：`apps/studio → films/* → packages/engine`。片与片互不引用，引擎不认识任何一部片。

## 运行

需要 Node.js ≥ 22.12、pnpm 10，以及支持 WebGPU 的桌面 Chrome。

```sh
pnpm install
pnpm dev            # http://localhost:5180/
```

| 地址 | 内容 |
| --- | --- |
| `/?film=yongmei&animatic=painted&bake&clean` | 《咏梅》成片画面（点击开始） |
| `/?film=yongmei&animatic=painted&bake&debug` | 同上，带时间线与调试快捷键 |
| `/?film=yongmei` | 三维灰模分镜；`&animatic=2d` 为二维分镜 |
| `/?lab=plum` | 实验室：`brush` `brushink` `plum` `petal` `frame` `flights` `shan` `vision` |

`bake` 第一次会模拟烘焙各层画，较慢（M1 Pro 上约 14 分钟），结果缓存在 `out/cache/`，之后启动只要几秒。

```sh
pnpm typecheck
pnpm build                       # → dist/（需通过 HTTP 访问）
pnpm render probe                # 查看 WebGPU 适配器
pnpm render still --t 5 --w 960 --h 540 --params "film=yongmei&animatic=painted&bake&clean" --name preview
pnpm render video --w 1920 --h 1080 --sub auto --audio false --params "film=yongmei&animatic=painted&bake&clean" --name yongmei
```

输出在 `out/stills/`、`out/renders/`。视频导出需要 PATH 里有 `ffmpeg`。`tools/render.mjs` 默认用 macOS 的 Chrome 路径，别处用 `CHROME=/path/to/chrome` 指定；它会连 `$PORT`（默认 5180）上已开着的开发服务器，没有就自己起一个。

### 声音

朗诵录音与配乐不随仓库分发。没有录音时片子照样按对齐时间线播放，只是无声。补回声音的方法见各片的 README。

## 加一首新的

1. 新建 `films/<词牌>-<题目>/`（拼音小写、连字符，如 `qinyuanchun-xue`），`package.json` 里写 `"runzhi": { "id": "xue" }`，依赖 `@runzhi/engine`。
2. `src/index.ts` 导出一个 `FilmDef`（`packages/engine/src/film/film.ts`）；`src/shaders.ts` 用 `registerShaders('<id>/', …)` 注册本片着色器。
3. 资源放本片 `assets/`，浏览器里是 `/assets/<id>/…`。
4. 在 `apps/studio/package.json` 加依赖，在 `apps/studio/src/main.ts` 的 `FILMS` 加一行。

改引擎时，已完成的片画面必须逐像素不变：改前改后各渲几帧，比较 PNG 解码后的像素。

## 已知问题

- 《咏梅》`shu` 这一层的烘焙在 GPU 上不是逐位确定的（两次烘焙的缓存文件不同），其余各层与成片画面是确定的。多台机器分段出片时，应共用同一份 `out/cache/`。
- 两个渲染同时占用 GPU 时，大层的烘焙可能触发 Metal 内部错误、设备丢失。烘焙时别同时跑别的 GPU 任务。
- 引擎里还有几处写着具体某部片的东西，以后应改由片传入：`media/calligraphy.ts` 的图集地址；`assets/brush/` 里《咏梅》各幅画预编译的笔触（`strokes-frame.json`、`strokes-plum.json`、`plum-y02-p5.json`）及 `paint/plum/` 里的实验室画稿；`shaders/scenes/paper_lab.wgsl` 里给其他片预留的绑定。
- Python 工具（书法、对齐、颜色拟合）需另装依赖：`requirements-tools.txt`、`tools/align/requirements.txt`。

## 许可

代码与文档以 [MIT](LICENSE) 许可发布。诗词原文、手迹、参考画作与测量数据等第三方材料不在此列，以其各自的状态为准，出处见各片的 `SOURCES.md`。
