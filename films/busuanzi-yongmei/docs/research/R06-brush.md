# R06 — The brush (画笔): models, code, data, stroke recovery

Status: written 2026-10-19. Every claim has a link. **Unverified** means I could not open the primary source and am relying on an abstract, a citing paper or a search snippet. Licences were read from the GitHub API (`gh api repos/<r>`) and the README/COPYING on 2026-10-19. "Last push" means the date of the last push, which is not the same as maintenance status.

Licence policy (from the brief): MIT/BSD/Apache/ISC/CC0/CC-BY can be used. GPL/LGPL/AGPL and other copyleft licences such as the Arphic PL are reference only. Anything NC is skipped. No licence means all rights reserved, so it is reference only.

---

## 0. What this means for our pipeline (read this first)

Our ink side is `packages/engine/src/shaders/media/ink_sim.wgsl`. It is a D2Q9 LBM at **1024×576 cells of 23 µm each**, so the field is about **23.6 × 13.2 mm**, with dt = 1/2880 s. Ink and water currently enter through `drops: array<Drop>` (rain). The ink layer takes them as a source of water, ink and solutes, in mm units.

- **Scale.** One plum branch stroke is 50–300 mm long. At 23 µm per cell, that is 2,000–13,000 cells. A painting shot needs a second, coarser grid for painting, at about 0.1–0.25 mm per cell. The alternative is to run the 23 µm grid only in a window that follows the camera. At 0.1–0.25 mm per cell, individual bristles (tens of µm, not measured here) fall below the grid, and modelling each bristle buys nothing on the ink side.
- **Interface.** The brush should write a *footprint* into the ink sim each sim step. The footprint is a 2D field of contact (0–1), water flux and pigment flux, plus a "dryness" mask. Writing the footprint should be a new source term next to `drops`. This is exactly how Chu & Tai coupled their brush to MoXi (a footprint image fed to the ink layer; §A.6). Speed is not a constraint: dt = 1/2880 s means a brush moving at 300 mm/s advances about 0.1 mm per step, under one coarse cell.
- **Recommended model** (the reasons are in §A and §E):
  - The tuft is **one spine plus lateral nodes**, solved by constrained energy minimisation or PBD, with the Chu & Tai *split map* and *dry map* textures for streaks and 飞白.
  - It is **not** a bundle of hundreds of simulated bristles.
  - Expresii, the most convincing commercial ink brush, also says it does **not** simulate individual bristles (§A.11).

---

## A. Brush models

| # | Model | Exact citation | Core idea | Speed (as reported) | Link |
|---|---|---|---|---|---|
| A.1 | Strassmann "Hairy brushes" | S. Strassmann, SIGGRAPH 86, Computer Graphics 20(4):225–232 | Four objects: *brush* (a 1D array of bristles with ink amounts), *stroke* (a spline path with pressure), *dip* and *paper*. The footprint is a 1D texture swept along the path. Ink in each bristle runs out along the stroke, which produces 飞白-like streaks. | n/a | https://history.siggraph.org/?p=116042 |
| A.2 | Saito & Nakajima | S. Saito, M. Nakajima, "3D physics-based brush model for painting", SIGGRAPH 99 Conference Abstracts, p. 226, DOI 10.1145/311625.312110 | The tuft is a bent spine (Bézier) plus discs. The bend comes from energy minimisation. This is the direct ancestor of Chu & Tai, as described in Chu & Tai 2002, §2. | — | https://doi.org/10.1145/311625.312110 |
| A.3 | Wong & Ip "Virtual brush" | H. T. F. Wong, H. H. S. Ip, "Virtual brush: a model-based synthesis of Chinese calligraphy", Computers & Graphics 24(1):99–113, 2000 | The brush is an inverted cone. The footprint is a function of pressure, and ink and water vary along the trajectory. The model is geometric, with no dynamics. | — | (cited in Chu & Tai 2002 refs; DOI not verified) |
| A.4 | dAb | W. Baxter, V. Scheib, M. Lin, D. Manocha, "DAB: Interactive Haptic Painting with 3D Virtual Brushes", SIGGRAPH 2001, pp. 461–468 | The brush is a spring–mass skeleton plus a subdivision surface, driven with haptic input. Paint transfers both ways between brush and canvas. | interactive | https://gamma.cs.unc.edu/DAB/ |
| A.5 | Baxter & Lin | W. Baxter, M. Lin, "A Versatile Interactive 3D Brush Model", Pacific Graphics 2004, pp. 319–328 | Several spines, each solved by optimisation. The head is "a combination of subdivision surfaces and hundreds of individual bristles represented by thin polygonal strips". Only "a fraction of the bristles" are simulated and the rest are interpolated. Paint is deposited by rendering the textured brush orthographically onto the canvas. | "30-60Hz simulation"; the haptic loop runs at 1 kHz | https://gamma.cs.unc.edu/BRUSH/Baxter-Lin-PG04-Submission.pdf |
| **A.6** | **Chu & Tai 2002** | N. S.-H. Chu, C.-L. Tai, "An Efficient Brush Model for Physically-Based 3D Painting", Pacific Graphics 2002, pp. 413–421 | **Spine plus lateral nodes**, with an elliptic swept surface for the tuft. The deformation is a **constrained energy minimisation solved by SQP**. Footprint = the orthographic projection of the part of the tuft below the paper plane. | "25 frames per second on a 1GHz Pentium-III"; "SQP iterations … typically below 10; 98% of frames < 20" | https://cse.hkust.edu.hk/VCB/PG02.pdf |
| **A.7** | **Chu & Tai 2004** | N. S.-H. Chu, C.-L. Tai, "Real-Time Painting with an Expressive Virtual Chinese Brush", IEEE CG&A 24(5):76–85, 2004 | Adds four things. **Plasticity**: the brush tends to stay in its last skeleton shape, more so when wet. **Pore resistance**: paper pores "act like a fence" when the brush is pushed tip-first, which gives the rough texture of pushed strokes. **Anisotropic friction**. **Hierarchical tuft splitting**. Footprint textures: a **split map** (an alpha texture that opens gaps when the tuft splits) and a **dry map**, made "by thresholding a predefined gray-scale image … prepared … from real dry-brush prints". "The threshold varies across the entire map, reflecting the moisture level and the pressure at the brush nodes." Ink is held per node. | "as high as 60 frames per second"; the Hessian is warm-started from the previous step, which cuts iterations by up to 50% | https://cse.hkust.edu.hk/VCB/CGA%20Brush%202004.pdf |
| A.8 | Xu et al. (hairy brush) | S. Xu, F. Tang, F. C. M. Lau, Y. Pan, "A Solid Model Based Virtual Hairy Brush", CGF 21(3):299–308 (Eurographics 2002); journal version "Virtual hairy brush for painterly rendering of Chinese calligraphy", Science in China F, 2005 | The tuft is a set of **"writing primitives"**: NURBS hair bundles that split as the brush dries. They report **1 primitive for 楷/隶/most 行, up to 50 for 狂草**. Dry-brush comes from a paper-drying factor plus a texture filter. | — | https://i.cs.hku.hk/~fcmlau/papers/brush-sic.pdf |
| A.9 | Xu et al. 2006 | S. Xu, Y. Xu, S. B. Kang, D. H. Salesin, Y. Pan, H.-Y. Shum, "Animating Chinese paintings through stroke-based decomposition", ACM TOG 25(2):239–267 | Decomposes a scanned painting into a library of parametrised brush strokes, then re-renders and animates them. This is the closest precedent for "a painting as a list of strokes". | — | https://i.cs.hku.hk/~songhua/animation/ |
| A.10 | Wetbrush | Z. Chen, B. Kim, D. Ito, H. Wang, "Wetbrush: GPU-based 3D Painting Simulation at the Bristle Level", ACM TOG 34(6), SIGGRAPH Asia 2015 | Every bristle is simulated with **position-based dynamics**. Clumping comes from a minimum-density constraint ("position-based density constraints … [Macklin and Müller 2013]"). Liquid is a hybrid of particles and a grid, in non-inertial frames, on CUDA. This targets oil paint, not ink on absorbent paper. | "30 to 110 FPS on an Nvidia GeForce GTX TITAN X"; 46 FPS with 210 K particles | http://www.zhilichen.com/research/wet_brush/2015-WB.pdf |
| A.11 | **Expresii (Yibi engine)** | Nelson S.-H. Chu (the MoXi author), commercial | The product page says the brush engine is "not individual bristles". No paper describes it. The stroke file format is public (§B, Amami): one node per sample, `s x y z pitch roll turn pressure`, plus per-stroke brush size, wetness, "scratchiness" and a 9-node colour gradient along the tuft. The app also takes strokes over an **HTTP API on port 9000**. | real-time | https://www.expresii.com/yibi-brush-engine.html ; https://github.com/expresii-paint/Amami |
| A.12 | RealBrush | J. Lu, C. Barnes, S. DiVerdi, A. Finkelstein, "RealBrush: Painting with Examples of Physical Media", ACM TOG 32(4):117, SIGGRAPH 2013 | **Example-based.** Stroke footprints scanned from real media are cut into pieces and re-synthesised along new paths, with smudging. There is no physics. | interactive | https://pixl.cs.princeton.edu/pubs/Lu_2013_RPW/index.php |
| A.13 | DecoBrush | J. Lu, C. Barnes, C. Wan, P. Asente, R. Měch, A. Finkelstein, "DecoBrush: Drawing Structured Decorative Patterns by Example", ACM TOG 33(4), SIGGRAPH 2014 | Example-based synthesis of structured patterns (decorative borders) along a path. It does not carry over to ink brushwork. Mentioned only for completeness; the citation is from memory and **not re-opened**. | — | https://gfx.cs.princeton.edu/pubs/Lu_2014_DDS/ (**unverified URL**) |
| A.14 | DiVerdi et al. | S. DiVerdi, A. Krishnaswamy, S. Hadap, "Industrial-strength painting with a virtual bristle brush", VRST 2010; and S. DiVerdi, A. Krishnaswamy, R. Měch, D. Ito, "Painting with Polygons: A Procedural Watercolor Engine", IEEE TVCG 19(5):723–735, 2013 | The 2010 paper describes the Photoshop CS5 bristle brush: per-bristle springs, rendered as stamped lines. The 2013 paper models watercolour as deforming polygons, with no fluid grid. | real-time on CPU (2010) | citations from Baxter/Wetbrush reference lists; DOIs **not verified** |
| A.15 | Fluid Paint (code) | David Li, 2015, MIT | A WebGL brush of PBD bristles stored in textures. Each bristle is a chain of vertices with distance, bending and plane constraints, solved with about 20 Gauss–Seidel iterations. Splats go along each bristle into a 2D grid fluid. Colour mixing is an RYB trilinear approximation, **not** Kubelka–Munk. | 60 fps in a browser | https://github.com/dli/paint ; demo http://david.li/paint |
| A.16 | Robot-calligraphy footprint models | Wang et al., arXiv 2003.01565 (**withdrawn by the authors**) | The brush state is 7-D: (x, y, z, width w, drag d, offset o, orientation θ). The *offset* is the lateral bend of the contact patch away from the handle axis. The robot **re-dips after every stroke** so that each stroke starts from a known state. | — | https://arxiv.org/abs/2003.01565 |
| | CCD-BSM | Code for a "brush stroke model" in robot calligraphy, **GPL-3** | Reference only. The paper behind it is not identified in the repo. | — | https://github.com/LeafThink/CCD-BSM |
| | CalliRewrite | "CalliRewrite: Recovering Handwriting Behaviors from Calligraphy Images without Supervision", ICRA 2024, arXiv 2405.15776, **MIT** | Learns stroke order and trajectory without supervision, then refines them with RL against a **simple brush model**: an ellipse per sample of (x, y, r), where r is set by press depth. Tested on **cursive script, including 草书**. | — | https://arxiv.org/abs/2405.15776 ; https://github.com/LoYuXr/CalliRewrite |
| A.17 | Learned / differentiable | Park et al., ECCV 2026, arXiv 2608.03198 (**paper licence CC BY-NC-SA**; code status not checked) | A differentiable stroke renderer with θ = {w_base, k_spread, ρ_ink, σ_sharp, p_min, p_max}. Pressure is a proxy derived from velocity. The authors say they **omit 3D bristle dynamics and wetness**. | — | https://arxiv.org/abs/2608.03198 |
| | Spline-FRIDA | arXiv 2412.00597 (robot painting with learned spline strokes); FRIDA code is **GPL-3** | Learns a stroke model from robot-painted examples. | — | https://arxiv.org/abs/2412.00597 ; https://github.com/cmubig/Frida |
| | InkDiffuser | arXiv 2605.05865 | Diffusion model for ink-wash images. It is not a brush model. | — | https://arxiv.org/abs/2605.05865 |
| | Neural Brushstroke Engine | M. Shugrina et al., NVIDIA, ACM TOG (SIGGRAPH Asia 2022) | Learns a latent style space of interactive brushes from images. | — | https://nv-tlabs.github.io/brushstroke_engine/ (**URL not re-opened**) |
| | Stylized Neural Painting / LearningToPaint | Zou et al. CVPR 2021 (**CC0** code); Huang et al. ICCV 2019 (**MIT** code) | Learn to decompose an image into parametric strokes with differentiable stroke renderers. Useful only as the *painter* half, i.e. image → strokes. | — | https://github.com/jiupinjia/stylized-neural-painting ; https://github.com/hzwer/ICCV2019-LearningToPaint |

### Ideas to adopt (ranked)

1. **Tuft = spine + lateral nodes (Chu & Tai A.6/A.7).**
   - Formulate it as energy minimisation with constraints: the tuft cannot pass through the paper, and nodes resist bending.
   - On a GPU we can replace SQP with a few PBD/XPBD iterations per sim step. Fluid Paint's PBD-in-textures shows this runs in a browser (A.15).
   - Keep **plasticity scaled by wetness**: a wet brush keeps its shape after a press and needs to be "reshaped" by the painter, which is what 理笔/舔笔 does.
2. **Footprint = the part of the tuft below the paper, projected orthographically (A.5, A.6),** multiplied by a **split map** and a **dry map** (A.7).
   - The dry map is a grey texture thresholded by the per-node moisture and pressure.
   - This one trick produces 飞白. We can make the grey image from our own CC0 scans: the trunk of 邹复雷《春消息图》 (R07 §G, `films/busuanzi-yongmei/assets/refs/plum/zou_fulei_*`) is full of 飞白.
3. **Pore resistance and anisotropic friction (A.7).** Pushing the tip forward (逆锋) should feel rough and give ragged edges, while pulling (顺锋) gives clean ones. Our paper already has a fibre-direction field, which can supply the anisotropy.
4. **Ink and water held per node, draining along the stroke (Strassmann A.1, Chu & Tai A.7).** One dip (蘸墨) sets per-node water and pigment. Tip-dipping (笔尖蘸浓墨) means high pigment at the tip nodes and low at the root nodes, which gives the classic gradient of a single 点 petal.
5. **The painter→brush interface should be Expresii-like (A.11):** a stream of `{t, x, y, z (press depth), pitch, roll, turn (twist), }` plus a per-stroke dip state `{water, pigment profile along the tuft}`.
   - It is richer than the robot 7-D state (A.16) because it includes twist, which is how 侧锋→中锋 transitions happen.
   - It is compatible with recording strokes from a stylus later.
   - The robot practice of **re-dipping to reset state** (A.16) is the right default for repeatable shots.
6. **Optional bristle layer.** If close-ups need individual hairs at the stroke tail, add a few dozen PBD bristles (Wetbrush A.10 / Fluid Paint A.15) that ride on the spine and only produce the split-map alpha. They must not carry the ink budget.

### What to avoid

- **Hundreds of fully simulated bristles plus a particle liquid (Wetbrush).** It is built for oil paint on canvas. The cost goes into liquid on the bristles, which our LBM paper already does better for absorbent paper. And at painting-grid resolution the bristles fall below one cell.
- **Purely example-based footprints (RealBrush A.12)** as the main mechanism. They cannot respond to our paper sim, and the dataset has no licence (§C).
- **Learned stroke renderers (A.17)** as the brush. They bypass the physics we already have. They are useful only for fitting stroke parameters to a reference image.

---

## B. Open-source code

All licences are from the GitHub API on 2026-10-19. "none" = the repo has no licence file, so all rights are reserved.

| Repo | Lang | Licence | Last push | Stars | What is reusable |
|---|---|---|---|---|---|
| https://github.com/dli/paint (Fluid Paint) | JS / WebGL | **MIT** | 2023-07-06 | 2986 | PBD bristles in textures; splatting along bristles into a 2D fluid. **The best code template for the bristle/spine solver on the GPU.** |
| https://github.com/komietty/unity-moxi-ink | C# / HLSL | **MIT** | 2022-04-28 | 84 | A MoXi LBM implementation in Unity, with a simple disc brush. Useful to compare against our `ink_sim.wgsl` for how the brush is injected. |
| https://github.com/mattatz/unity-lbm-ink-simulation | GLSL | none | 2015-06-16 | 34 | Reference only. |
| https://github.com/Cyril-Meyer/VirtualBrush | Python | GPL-3.0 | 2022-07-25 | 6 | Reference only. |
| https://github.com/inchkev/watercolor | C++ | **MIT** | 2024-12-24 | 9 | A Curtis et al. 1997 watercolour implementation (shallow water, pigment deposition). |
| https://github.com/rvanwijnen/spectral.js | JS | **MIT** | 2026-01-01 | 1277 | Kubelka–Munk spectral mixing for coloured ink (胭脂, 石绿). See R04. |
| https://github.com/scrtwpns/mixbox | C# etc. | NOASSERTION; the README says **CC BY-NC** | 2024-01-30 | 3510 | **Skip (NC).** |
| https://github.com/mypaint/libmypaint | C | **ISC** (COPYING; the API says NOASSERTION) | 2026-04-14 | 386 | Dab-based brush engine. Its pressure, speed and tilt "dynamics" are a good reference for parameter design. |
| https://github.com/KDE/krita | C++ | GPL-3.0 | 2026-10-18 | 10584 | The Hairy Brush (a bristle-based engine). Reference only. |
| https://github.com/ShenCiao/Ciallo | C# | AGPL-3.0 | 2026-10-17 | 146 | Vector brush strokes for anime line art. Reference only. |
| https://github.com/LingDong-/shan-shui-inf | JS | **MIT** | 2018-12-11 | 6370 | Procedural ink-landscape strokes (noise-widened polylines). |
| https://github.com/LingDong-/nonflowers | JS | **MIT** | 2021-12-22 | 637 | **Procedural flowers and branches in a Chinese painting style.** Includes a branch generator and a stroke renderer (see R07 §F). |
| https://github.com/kizzhang/inkify | JS | **MIT** | 2026-09-28 | 1 | Small ink-effect toy. Low value. |
| https://github.com/evoluteur/enso-maker | JS | **MIT** | 2026-10-18 | 1 | Ensō circles with dry-brush streaks. A cheap visual check for the dry map. |
| https://github.com/AndrewWayne/ink_paint | Python / Taichi | none | 2022-05-18 | 6 | Reference only. |
| https://github.com/PKU-IMRE/ChipGAN | Python | none | 2020-04-17 | 66 | GAN that converts photos into ink-wash style. Reference only, and not relevant. |
| https://github.com/expresii-paint/Amami | HTML | none | 2026-08-21 | 2 | Contains `ExpresiiStrokeFileFormatDescription.txt`, which documents the XST stroke format. Read it for the data layout; do not copy the code. |
| https://github.com/expresii-paint/XSTeditor | HTML | **MIT** | 2026-09-21 | 0 | An XST stroke-file editor. Could be the basis for an import/export path, e.g. if strokes are ever authored in Expresii. |
| https://github.com/LoYuXr/CalliRewrite | Python | **MIT** | 2025-12-04 | 51 | Trajectory and stroke-order recovery from a calligraphy image, plus a simple brush model (§D). |
| https://github.com/LeafThink/CCD-BSM | — | GPL-3.0 | 2023-09-28 | 1 | Reference only. |
| https://github.com/jiupinjia/stylized-neural-painting | Python | **CC0-1.0** | 2021-08-26 | 1606 | Image → parametric strokes, via a differentiable renderer. |
| https://github.com/hzwer/ICCV2019-LearningToPaint | Python | **MIT** | 2025-05-07 | 2315 | Same purpose, using an RL painter. |
| https://github.com/cmubig/Frida | Python | GPL-3.0 | 2026-10-16 | 126 | Reference only. |

No open-source implementation of Chu & Tai's brush was found. Expresii's engine is closed source.

---

## C. Stroke and motion datasets

| Dataset | Content | Licence | Status | Link |
|---|---|---|---|---|
| RealBrush | Scanned stroke exemplars from real media, `Dataset.zip`, 224 MB | **No licence stated** on the page, so treat it as reference only | Downloadable | https://pixl.cs.princeton.edu/pubs/Lu_2013_RPW/index.php |
| CASIA-OLHWDB 1.0–2.2 | Online (pen-trajectory) Chinese handwriting from a ballpoint-like pen | Stated as for **non-commercial research**, so per the policy it is **skipped**. Terms not re-read. | Available on request | http://www.nlpr.ia.ac.cn/databases/handwriting/Home.html (**terms unverified**) |
| CalliSense | Brush IMU, pressure and video, recorded while writing calligraphy | — | arXiv 2502.15883; **release not confirmed** | https://arxiv.org/abs/2502.15883 |
| BCSS | Brush calligraphy stroke sequences | Repo is MIT, but data is "to be published". A Hugging Face mirror `Rvosuke/BCSS` exists; its licence was not checked. | Unclear | https://huggingface.co/datasets/Rvosuke/BCSS |
| HCSU | Calligraphy stroke dataset | Licence unclear | On Hugging Face | https://huggingface.co/datasets/Tongji209/HCSU |
| NeuBE (Neural Brushstroke Engine) | Stroke images | — | "coming soon" | see A.17 |

**Gap:** I found **no public dataset of brush motion capture** with the 6-DoF pose of the handle, press depth and twist for 毛笔. If we need real motion, we must record it ourselves: a phone IMU on the handle plus an overhead camera, as CalliSense does. Alternatively, we fit motion to the static strokes in the CC0 scans with an inverse renderer (the A.17 idea, using our own brush).

---

## D. Stroke order and trajectory recovery from static calligraphy

### Data with stroke order (all are standard 楷 forms)

| Source | Licence | Note |
|---|---|---|
| Make Me a Hanzi: https://github.com/skishore/makemeahanzi | `graphics.txt` and `svgs` are under the **Arphic Public License** (derived from Arphic PL KaitiM fonts). `dictionary.txt` is under **LGPL**. The README says the files have different licences "because the sources that the files are derived from have different licenses". | Copyleft → **reference only** under our policy. Stroke medians come from a 楷 font, not from handwriting. |
| hanzi-writer: https://github.com/chanind/hanzi-writer | Code: **MIT** | Usable. |
| hanzi-writer-data: https://github.com/chanind/hanzi-writer-data | **Arphic PL**: "You can redistribute and/or modify this data under the terms of the Arphic Public License" | Copyleft → reference only. |
| animCJK: https://github.com/parsimonhi/animCJK | Arphic PL for Chinese glyph SVGs, **LGPL** for the rest (per README; the API shows none) | Reference only. |
| KanjiVG: https://github.com/KanjiVG/kanjivg | **CC BY-SA 3.0** | Share-alike, and Japanese forms. Not useful here. |

Mao's 《咏梅》 is **行草/草书**, written in his own hand. Standard 楷 stroke order, as encoded in all of these, does **not** describe his strokes: his connected strokes merge several 楷 strokes and change their order. So these datasets are of little use for the calligraphy shots, whatever their licence.

### Methods

| Work | What | Handles 草书? | Code / licence |
|---|---|---|---|
| Kato & Yasuhara 2000, "Recovery of drawing order from single-stroke handwriting images", IEEE TPAMI 22(9):938–949 | Graph-based recovery for single-stroke handwriting | Single strokes only | — |
| Zhejiang Univ. 2010 statistical-structural model (cited in later surveys) | Order recovery for brush strokes. They report **91% on 15 radicals vs 42% for minimum curvature** | No; tested on regular script | — (**primary source not re-opened**) |
| "Crawler" (爬虫法) trajectory extraction, 计算机辅助设计与图形学学报 | Skeleton crawling for brush strokes | They test 篆/隶/楷 and leave **行草 as future work** | — |
| CCSE: arXiv 2210.13826 | Chinese character stroke extraction, as segmentation | Trained on regular forms | https://github.com/lizhaoliu-Lec/CCSE (none) |
| StrokeExtraction (AAAI 2023) | Stroke extraction using a reference character | Regular forms | https://github.com/MengLi-l1/StrokeExtraction (none) |
| FINet 2024; ACCV 2022 stroke-extraction papers | Same family | Regular forms | — |
| Diffusion-based trajectory recovery, arXiv 2607.03422 | Generates trajectories from images | Not shown on 草书 (**abstract only**) | — |
| Wang et al., arXiv 2609.02251 (2026) | Stroke trajectory recovery for calligraphy | Abstract claims some 行书; 草书 **unverified** | — |
| **CalliRewrite** (ICRA 2024) | Unsupervised order and trajectory recovery, then RL refinement with a brush model | **Yes. It is the only method found that is demonstrated on 草书.** It is qualitative, with no 草书 accuracy figure. | https://github.com/LoYuXr/CalliRewrite (**MIT**) |

**Conclusion for 草书:** no method recovers order reliably from 草书.
- **Recommendation:** have a human trace Mao's strokes once from the M1 manuscript (R01): about 50 characters, with order and approximate pressure.
- Then use an inverse fit only for width and pressure along each traced path.
- CalliRewrite (MIT) can provide a first guess to correct.

---

## E. Summary: what to build

- **Brush state**
  - Spine of N≈8–12 nodes, each with a lateral half-width (two lateral nodes per spine node).
  - Per-node water W_i, pigment P_i and plastic rest-shape.
  - Handle pose (x, y, z, pitch, roll, twist).
- **Per step**
  1. Integrate the handle pose from the stroke stream.
  2. Run XPBD on spine and lateral nodes. Constraints:
     - the paper plane (contact);
     - bending stiffness toward the plastic rest shape, with stiffness ∝ (1 − wetness·k);
     - lateral spread, which grows with press depth;
     - an anisotropic friction impulse at contact, stronger when the motion points toward the tip (pore resistance).
  3. Rasterise the contact region into the coarse painting grid as coverage C(x).
  4. Multiply by `splitMap(u along tuft, v across tuft)` and by `dryMap > threshold(W_i, pressure_i)`.
  5. Transfer to the LBM a water source ∝ C·W and pigment ∝ C·P.
  6. Deplete W_i and P_i, and also wick water back from wet paper into a dry brush. Chu & Tai and Baxter both model two-way transfer; this matters for 破墨.
- **Rendering**
  - The tuft itself is visible only in close-ups.
  - A tapered swept surface along the spine with a hair texture is enough; that is the Chu & Tai/Baxter surface.
