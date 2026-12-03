# R03 — Prior-art check (卜算子·咏梅)

Status: **partial**. Research stopped early on request (2026-10-19). Every claim has a link. Items marked **not researched** or **unverified** were not checked. "No precedent found" means only that the searches below found none; it does not prove none exists. CNKI/万方, Bilibili site search and WeChat mini-programs were **not searched directly**.

---

## a. Rendering through a model of human mesopic/scotopic vision, then decomposing into real pigments with Kubelka–Munk

### Standard references (citations verified)

| Ref | Exact citation | What it does | Link |
|---|---|---|---|
| Ferwerda, Pattanaik, Shirley, Greenberg 1996 | "A Model of Visual Adaptation for Realistic Image Synthesis", SIGGRAPH 96, pp. 249–258 | Threshold visibility, colour appearance, acuity and time-course of adaptation, from daylight down to starlight | https://en-cg-web.coecis.cornell.edu/pubs/1996/FPSG96.html |
| **Jensen et al. 2000** | "Night Rendering", Tech. Rep. **UUCS-00-016, Univ. of Utah, Aug 2000**. Authors: H. W. Jensen, S. Premože, P. Shirley, W. B. Thompson, J. A. Ferwerda, M. M. Stark | Moonlight, skylight and starlight. Tone reproduction removes detail scotopic viewers cannot see. Adds the blue shift as an artistic convention | https://cseweb.ucsd.edu/~henrik/papers/night/ · PDF https://users.cs.utah.edu/docs/techreports/2000/pdf/UUCS-00-016.pdf |
| Jensen, Durand, Stark, Premože, Dorsey, Shirley 2001 | "A Physically-Based Night Sky Model", SIGGRAPH 2001, pp. 399–408 | Spectral moon, stars, zodiacal light and airglow (the light source; not a vision model) | https://graphics.ucsd.edu/~henrik/papers/nightsky/ |
| Durand & Dorsey 2000 | "Interactive Tone Mapping", EG Workshop on Rendering 2000, pp. 219–230 | Real-time multi-pass Ferwerda-style operator with time-dependent adaptation. Whether it includes an explicit blue shift is **unverified** | https://people.csail.mit.edu/fredo/PUBLI/EGWR2000 |
| Thompson, Shirley, Ferwerda 2002 | "A Spatial Post-Processing Algorithm for Images of Night Scenes", J. Graphics Tools 7(1):1–12 | Post-process with loss of acuity and noise, on top of desaturation and blue shift | https://ftp.math.utah.edu/pub/tex/bib/idx/jgraphtools/7/1/1-12.html |
| **Khan & Pattanaik 2004** | "Modeling blue shift in moonlit scenes by rod cone interaction", **J. Vision 4(8):316a** (a VSS conference abstract, not a full paper) | Rod signals feed S-cone pathways, which produces the blue shift | full text copy: https://astroseti.org/papers/jov.pdf ; cited in https://link.springer.com/article/10.1007/s11760-016-0914-5 |
| Shin, Yaguchi, Shioiri 2004 | "Change of color appearance in photopic, mesopic and scotopic vision", Optical Review 11(4):272–278 | Psychophysical colour-appearance data across light levels | https://annex.jsap.or.jp/photonics/opticalreview/TOC-Lists/vol11/11d0272tx.htm |
| Krawczyk, Myszkowski, Seidel 2005 | "Perceptual Effects in Real-time Tone Mapping", SCCG 2005 (best paper) | **Real-time GPU**: scotopic colour loss, acuity loss, glare, temporal adaptation | https://resources.mpi-inf.mpg.de/hdr/peffects/ |
| **Cao, Pokorny, Smith, Zele 2008** | "Rod contributions to color perception: linear with rod contrast", Vision Research 48(26):2586–2592 | Rod input to the PC, MC and KC pathways is linear in rod contrast, via rod–cone gap junctions. This is the quantitative model to implement | https://pmc.ncbi.nlm.nih.gov/articles/PMC2630540 |
| CIE 191:2010 | "Recommended System for Mesopic Photometry Based on Visual Performance" | Luminance only: V_mes = mV + (1−m)V′. **No colour-appearance model**, so it cannot by itself produce a blue shift or hue change | https://www.cie.co.at/publications/recommended-system-mesopic-photometry-based-visual-performance |
| **Kirk & O'Brien 2011** | "Perceptually Based Tone Mapping for Low-Light Conditions", ACM TOG 30(4) (SIGGRAPH 2011), DOI 10.1145/2010324.1964937 | Spectral or HDR input → perceived mesopic colour using the Cao et al. rod model → display RGB. **The closest technical precedent for the vision half** | https://history.siggraph.org/?p=114629 · https://www2.eecs.berkeley.edu/Pubs/TechRpts/2011/EECS-2011-91.html |
| Wanat & Mantiuk 2014 | "Simulating and Compensating Changes in Appearance between Day and Night Vision", ACM TOG 33(4) (SIGGRAPH 2014) | Luminance retargeting: tone curve, spatial contrast, rod-driven hue and saturation shift. Can simulate night on a bright display | https://www.cl.cam.ac.uk/~rkm38/pdfs/wanat14lum_retargeting.pdf |
| Arpa, Ritschel, Myszkowski, Çapın, Seidel 2015 | "Purkinje Images: Conveying Different Content for Different Luminance Adaptations in a Single Image", CGF 34(1):116–126 | One image that reads differently in day and in night adaptation. Real-time GPU per-pixel solve | https://diglib.eg.org/handle/10.1111/cgf12463 |

Tools: the Autodesk mental ray "Night" lens shader (rod/cone desaturation, https://download.autodesk.com/global/docs/softimage2014/en_us/files/mentalray_Night.htm) and darktable "lowlight vision" (a blue-shift blend, https://docs.darktable.org/usermanual/4.4/de/module-reference/processing-modules/lowlight-vision/). Game "night vision" shaders are green goggle effects, not Purkinje effects.

### The pigment half (Kubelka–Munk decomposition of RGB)

| Ref | Link |
|---|---|
| Curtis et al. 1997, "Computer-Generated Watercolor", SIGGRAPH 97, pp. 421–430. Glazes composited with KM | https://grail.cs.washington.edu/projects/watercolor/ |
| Tan, DiVerdi, Lu, Gingold, "Pigmento: Pigment-Based Image Analysis and Editing", IEEE TVCG 25 (2019). Decomposes RGB into KM pigments (K, S) plus per-pixel mixing weights | https://cragl.cs.gmu.edu/pigmento/ |
| Sochorová & Jamriška 2021, "Practical Pigment Mixing for Digital Painting" (Mixbox), ACM TOG (SIGGRAPH Asia 2021). RGB → latent KM pigment space + residual. Licence CC BY-NC | https://dcgi.fel.cvut.cz/wp-content/wpallimport-dist/publications/pdf/publications-2021-sochorova-tog-pigments-paper.pdf |
| Aharoni-Mack, Shambik, Lischinski 2017, "Pigment-Based Recoloring of Watercolor Paintings", NPAR 2017 | https://www.cs.huji.ac.il/~danix/publications/Recoloring-NPAR17.pdf |

### Verdict for (a)
**No precedent found for the full chain.** That chain is a physically lit spectral scene → a rod–cone mesopic model (Cao/Kirk) → KM decomposition into real Chinese pigments → ink on paper, so that monochrome at night is an emergent result of vision and colour returns at dawn. Both halves are well established separately: vision models since 1996 and in real time since Krawczyk 2005; KM decomposition since Pigmento and Mixbox. Neither half has been combined with the other in any NPR or painterly work these searches found ([NPR search](https://dimap.ufrn.br/~motta/dim102/Projetos/NPR/Lume_PG01.pdf) returned only the separate threads). Jensen et al. 2000 point out that painters already use conventions for night, such as the blue shift, which is relevant framing.

**Correction to the brief:** Khan & Pattanaik 2004 is a one-page VSS/JOV abstract. Cite Kirk & O'Brien 2011, which implements a Cao-style model, as the main algorithmic source. CIE 191 gives only mesopic luminance, not colour.

---

## b. An animated 九九消寒图 (81 petals, one per day from 冬至)

| Precedent | Medium | How it differs | Link |
|---|---|---|---|
| 朱屺瞻艺术馆 "消寒" multimedia light show (red plum blossoms "bloom" on the building façade). Its online 小程序 lets viewers adopt a "梅花种子" and water it daily; after 81 days they receive a 数字消寒图 | Projection mapping + a WeChat mini-program | Gamified and user-driven. It is not a film or animation of the petal-by-petal colouring. Date and details are **unverified** (one newspaper sentence only) | 新民晚报 2025-12-21, p.? PDF: https://img1.xinmin.cn/xmwb/2025-12-21/51221.pdf |
| 哈尔滨冰雪大世界 (26th): "一冰雪一世界" AI digital art hall with an 81 m 数九长卷. Visitors enter through a 小程序; AIGC co-painting | Immersive installation | Collaborative AIGC scroll, not the plum-petal chart | https://www.stdaily.com/web/gdxw/2024-12/21/content_276939.html |
| 上海市海南中学 "九九消寒，绘心迎春": students colour one stroke a day | Classroom practice (on paper) | Not animated | same 新民晚报 PDF |
| 故宫 "宫里过大年" 2019 digital exhibition | Projection and interaction | **Does not include** a 消寒图 (checked) | https://www.digitaling.com/projects/126265.html |

Background: the 81-petal 素梅 is recorded in 《帝京景物略》 (Ming), cited in https://m.gmw.cn/baijia/2022-12/22/36249668.html. The oldest example is a 弘治-era rubbing (late 1400s), per https://www.sixthtone.com/news/1014390.

**Verdict:** **No film, animation or motion-graphics piece found** that animates the petal-by-petal colouring of the plum 消寒图, let alone one tied to a poem or to real 冬至 dates. Short-video platforms (Bilibili, Douyin, 央视频) were **not searchable** with these tools, and hand-made short clips very likely exist there. Treat novelty as "probably not new as a gimmick on social media; new as a physically painted, poem-synchronised film element".

---

## c. Flower blooming driven by differential growth of elastic petals

| Ref | Type | Notes | Link |
|---|---|---|---|
| **Liang & Mahadevan 2011**, "Growth, geometry, and mechanics of a blooming lily", PNAS 108(14):5516–5521, DOI 10.1073/pnas.1007808108 | Science | *Lilium casablanca*: **edge (margin) growth** with wrinkling drives opening. Midrib growth and inner/outer differential growth play only minor roles. Edges lengthen about 40% more than midribs | https://pmc.ncbi.nlm.nih.gov/articles/PMC3078366 |
| **Ijiri, Yokoo, Kawabata, Igarashi 2008**, "Surface-based growth simulation for opening flowers", Graphics Interface 2008, pp. 227–234 | Graphics | Elastic triangle mesh with per-triangle growth plus energy minimisation → keyframes. Lily and Eustoma. **Offline, about 11.5 min per animation** | https://graphicsinterface.org/proceedings/gi2008/gi2008-29 · PDF https://www-ui.is.s.u-tokyo.ac.jp/~takeo/papers/ijiri_GI2008_FlowerOpening.pdf |
| Zheng, Fan, Gong, Sharf, Deussen, Huang, "4D Reconstruction of Blooming Flowers", CGF 36(6):405–417 (2017) | Capture | Scanned blooming sequences. Notes that simulated blooms look "more regular" than real ones | https://graphics.uni-konstanz.de/publikationen/Zheng20164DReconstructionBlooming/index.html |
| Nervous System, *Floraform* (2014–15) and "anthesis pavilion" (2015) | Generative art / design tool | Discrete-shell (Grinspun) mesh with edge-preferential growth. Interactive, but **not documented as real-time GPU**, and used for ruffled forms, not a timed bloom | https://n-e-r-v-o-u-s.com/projects/sets/floraform/ · https://n-e-r-v-o-u-s.com/blog/?p=6521 |
| Chaudhry et al. 2019, "Modelling and Simulation of Lily flowers using PDE Surfaces", SKIMA 2019 | Graphics | PDE surfaces, interpolating between photo-derived open and closed shapes. Not growth-mechanical | https://eprints.bournemouth.ac.uk/33790/ |
| Luo, Ho, Helliker, Katifori 2022/23, "Flow network controlled shape transformation of a thin membrane…", PRE | Physics | Vein-network hydraulics drive non-uniform expansion and buckling, inspired by petal opening | https://arxiv.org/abs/2209.04575 |
| "Cabbage: A Differential Growth Framework for Open Surfaces" (arXiv 2504.18040, 2025) | Open-source sim | Edge-subdivision differential growth with collisions. Petal curling is cited as a target | https://arxiv.org/html/2504.18040v1 |

**Verdict:** the mechanics are established: Liang & Mahadevan for the science, Ijiri 2008 as the graphics precedent. **No real-time, growth-mechanics-driven bloom found.** Production work typically uses keyframed blendshapes. Houdini Vellum and other studio practice was **not researched**. Caveat: Liang & Mahadevan studied a lily, whose long, thin tepals open by margin growth. *Prunus mume* has small, nearly round, cupped petals with a short bud-to-open time, and no paper found studies the mume bloom mechanism specifically (**not researched further**).

---

## d. Physically based bristle brush driven by 3D geometry for animated Chinese ink painting

| Ref | What | Link |
|---|---|---|
| Chu & Tai 2004, "Real-time painting with an expressive virtual Chinese brush", IEEE CG&A 24(5):76–85 | Deformable 3D brush tuft, footprint from tuft–paper penetration | https://dblp.uni-trier.de/pid/73/3295 |
| Chu & Tai 2005, "MoXi: Real-Time Ink Dispersion in Absorbent Paper", ACM TOG 24(3):504–511 (SIGGRAPH 2005) | Lattice-Boltzmann ink flow on the GPU, brush on the CPU | https://history.siggraph.org/?p=99865 |
| Expresii (Nelson Chu, commercial; 1.0 in Aug 2016) | Successor to MoXi: 3D virtual brush, GPU CFD paint, tilt-to-flow, "vexel" output up to 32k. **An interactive painting app, not driven by 3D scene geometry** | https://www.cgchannel.com/?p=78548 · https://alum.hkust.edu.hk/nelson-chu |
| Chen, Kim, Ito, Wang 2015, "Wetbrush: GPU-based 3D painting simulation at the bristle level", ACM TOG 34(6) (SIGGRAPH Asia 2015) | Bristle-level brush with hybrid particle/grid paint, CUDA. **Oil paint** with a human-driven brush | https://history.siggraph.org/?p=210425 |
| Xu, Xu, Kang, Salesin, Pan, Shum 2006, "Animating Chinese Paintings through Stroke-Based Decomposition", ACM TOG 25(2):239–267 | Decomposes a 2D painting into a library of strokes and animates those strokes. 2D, sparse paintings only | https://i.cs.hku.hk/~songhua/animation/ |
| Way, Lin, Shih 2002, "The synthesis of trees in Chinese landscape painting using silhouette and texture strokes", WSCG 2002 | 3D tree model → ink-style silhouette and texture strokes, with stills and animation. Texture-based brush (not physical); temporal coherence **not addressed in depth** | https://dspace5old.zcu.cz/bitstream/11025/6018/1/E41.pdf |
| 3D-model ink rendering via 2D texture mapping (PKU, JCAD ~2007) | Texture-based, interactive | https://www.icst.pku.edu.cn/GraphicsLab/docs/20200428031439088246.pdf |
| NTUST thesis 2018: automatic ink animation from a 3D scene (koi) | Dynamic ink strokes + ripples; level of physics **unverified** | https://etheses.lib.ntust.edu.tw/thesis/detail/96493505fa92c9d43849f71144a77572/ |
| Meier 1996 "Painterly Rendering for Animation"; Kalnins et al. 2003 coherent stylized silhouettes; **Bénard et al. 2012 "Active Strokes"**; Vanderhaeghe et al. 2007 (GPU painterly animation of 3D scenes) | Temporal coherence of strokes on animated 3D models. Strokes are **textured, not physically simulated** | https://gfx.cs.princeton.edu/pubs/Kalnins_2003_CSS/kalnins2003css.pdf · https://gfx.cs.princeton.edu/pubs/Benard_2012_ASC/Benard_2012_ASC.pdf · https://isgwww.cs.uni-magdeburg.de/~stefans/npr/entry-Vanderhaeghe-2007-RPI.html |
| Disney *Paperman* (2012), Meander (Whited et al., SIGGRAPH 2012 talk) | Hand-drawn lines advected by 3D motion fields. Not a brush sim | https://media.disneyanimation.com/uploads/production/publication_asset/122/asset/pman.pdf |
| Ōkami (Clover Studio, 2006) | Cel-shaded "sumi-e" look plus a player-drawn Celestial Brush. **No physical brush or ink simulation** documented; no GDC technical talk found | https://en.wikipedia.org/wiki/%C5%8Ckami |
| Liang et al., IJCAI 2021, "Instance-Aware Coherent Video Style Transfer for Chinese Ink Wash Painting" | Learned video stylization, not a brush model | https://www.ijcai.org/proceedings/2021/114 |
| Hand-made ink animation: 上海美影 《小蝌蚪找妈妈》 1960, 《山水情》 1988 | Real ink, hand-painted cels and paper; not computational | **not researched** (links not collected) |

**Verdict:** **No precedent found** for a simulated bristle brush whose strokes are derived from a *moving 3D plant* and that paints with temporal coherence. Brush and ink physics exist only in human-driven painting apps (MoXi/Expresii, Wetbrush). Coherence on 3D geometry exists only with textured strokes (Active Strokes, Meier). Physically simulated strokes must be re-placed every frame, which makes the coherence problem harder. Litwinowicz 1997 calls the failure mode "shot through a pane of glass", https://www.cs.princeton.edu/courses/archive/fall00/cs597b/papers/litwinowicz97.pdf.

---

## e. Multi-pigment physical watercolour/ink simulation modelling 撞水撞粉 or 泼彩

| Ref | What | Link |
|---|---|---|
| Curtis et al. 1997 | Three-layer shallow-water model. Per-pigment density, staining power and granularity; KM glazes; edge darkening, backruns, granulation. **The canonical multi-pigment model**; backruns (水渍/blooms) are the closest physical analogue of 撞水 | https://grail.cs.washington.edu/projects/watercolor/ |
| **Sun, Zhou, Wang, Ren, Han 2018**, "Fluid computational model for mineral and vegetal pigments diffusing in Chinese color-ink painting", ACM i3D 2018 | Fick's 2nd law + Brownian motion on xuan paper, GPU real time. **Distinguishes vegetable from mineral pigments** (different dark-edge effects) and handles multi-stroke superimposition. Closest precedent for Chinese 设色 | https://strathprints.strath.ac.uk/64963 |
| Way, Lin, Shih 2006 (J. Chinese Inst. of Engineers) and the Lin & Shih NYCU thesis 2003, "Computer-generated Chinese color ink paintings" | Diffusion + KM reflectance on different papers. Exact citation **unverified** (the NYCU repository was down) | https://ir.lib.nycu.edu.tw/handle/11536/11721 |
| NYCU thesis "中國水墨畫嶺南派風格之錦鯉合成" (Lingnan-style koi, ~2005; Shih & Chang ~2006) | Lingnan *style* koi: outline strokes + water/pigment diffusion. **Whether it models 撞水/撞粉 is unverified** (record could not be fetched) | https://ir.lib.nycu.edu.tw/handle/11536/79044 |
| Herson, Paris, Michel, "Dripping Thin Films for Real-time Digital Painting", Eurographics 2026 | Thin-film grid fluid: dripping, pigment advection and diffusion. Multi-pigment support **unverified** | https://research.adobe.com/publication/dripping-thin-films-for-real-time-digital-painting/ |
| Rebelle (Escape Motions), Expresii | Commercial watercolour and ink physics. Algorithms not published; granulation claimed only by a third-party listing | https://en.wikipedia.org/wiki/Rebelle_(software) |
| Gongbi pigment layering with KM + cGAN (5 mineral and 5 plant pigments) | Learned, static | https://www.aemjournal.org/index.php/AEM/article/view/4034/1717 |

**Verdict:** **No simulation found that explicitly targets 撞水撞粉** (dropping clear water or 蛤粉 into a wet colour field, so the white powder pushes the pigment into hard-edged rings and the powder sediments), **nor 泼彩** (张大千-style poured mineral colour). Searches in Chinese and English returned nothing under these terms. The pieces exist: Curtis backruns, Sun 2018 mineral vs. vegetal behaviour, KM layering. But no model found has a coarse, opaque, settling white particle (蛤粉/铅粉) displacing a dissolved lake pigment, which is the defining physics of 撞粉. CNKI was **not searched**, and Chinese theses may exist.

---

## Not researched / open
- Bilibili, Douyin and 央视频 for 消寒图 animations; WeChat mini-programs.
- CNKI/万方 for 撞水撞粉, 泼彩 and 梅花 ink-rendering papers.
- Houdini/production bloom rigs; recent (2023–26) SIGGRAPH papers on growth-driven shells (e.g. "growth" + "discrete shells" + "plants") beyond those listed.
- The full text of Durand & Dorsey 2000 (whether it includes a blue shift), and Ōkami technical talks.
