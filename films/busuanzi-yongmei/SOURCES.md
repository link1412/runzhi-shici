# 来源记录

本片用到的材料与出处。各来源的许可以其自身为准;本仓库的开源许可(见根目录 `LICENSE`)只涵盖本仓库自己的代码与文档。

- 词：《卜算子·咏梅》，毛泽东。
- 书法：中央档案馆藏手稿，落款一九六二年一月；原工程从中新网发布的四页影像提取字形、密度和笔顺数据。仓库保留处理后的 T01/T09 数据（`assets/calligraphy/`），原始扫描图不进 Git。出处、手稿与通行本的区别见 `docs/research/R01-manuscript.md`、`docs/calligraphy.md`。
- 画笔纹理：`packages/engine/assets/brush/relief.json` 记录邹复雷《春消息图》的飞白测量和程序合成方法；梅枝测量来自《芥子园画传·二集·梅谱》。见 `docs/research/R06-brush.md`、`R07-plum.md`。
- 颜料与颜色：来源包括 CHSOS FORS、Reichert 等人的颜料数据、CIE/CVRL 标准数据、ASTM G173 和相关光照研究。保留生成的参数和查找表，研究原始数据（`assets/refs/`）不进 Git；详细出处和既有许可记录见 `docs/vision/DESIGN.md` 第 6 节及 `docs/research/R04-pigments.md`。
- JavaScript 依赖版本和完整性校验保留在 `pnpm-lock.yaml`；各依赖以自身附带的许可证为准。
- 原片的方明朗诵录音、《牵丝戏》笛子音轨不进 Git（`assets/audio/*.wav`）；相关工具保留文件接口及混音方法。

`docs/` 里的研究文档还列出了用于学习和比较、并未直接进入画面的参考文献，不能将其全部视为本片使用的素材。
