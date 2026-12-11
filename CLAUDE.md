# runzhi-shici（润之诗词）

毛泽东诗词水墨动画的单仓库：共用引擎 `packages/engine`，每首一部片 `films/<词牌>-<题目>`，片场页面 `apps/studio`。总览见 `README.md`，片目见 `films/README.md`。

- 依赖只能 `apps/studio → films/* → packages/engine`。片之间不互相 import；引擎不 import 任何片，也不写死某一部片的东西（现存的例外见 README「已知问题」）。
- 片引用引擎用 `@runzhi/engine/<路径>`（不带扩展名）；片内、引擎内用相对路径。
- 每部片的 id（`package.json` 的 `runzhi.id`）同时是 `?film=<id>`、资源 URL `/assets/<id>/…`、着色器名前缀 `<id>/…`。
- **改引擎不许改变已完成片子的画面。** 动了引擎之后，对已完成的片挑几帧重渲，和改前逐像素比对。
- 开发服务器默认 5180（`PORT` 可改）。`tools/render.mjs` 会连上端口上已有的服务器，别和别的项目共用端口。
- 烘焙时别同时跑别的 GPU 任务（大层会让 Metal 设备丢失）。
- 进某一部片干活，先读它的 `README.md` 和 `docs/DESIGN.md`。
- 卡点：念了不止一次的字写上下文，如 `迎春[到]`（`packages/engine/src/film/cues.ts`）。
- 录音、配乐、研究用的扫描不进 Git（`.gitignore`）。
- `films/shiliuziling-sanshou` 是例外：独立的 Swift + Metal 工程（套色木刻），不依赖引擎、没有 `package.json`、不在片场里；上面关于引擎和 id 的规则不适用于它。
