# R04 — Pigment optics for 卜算子·咏梅

Status: **partial**. The run was stopped early at the parent's request. Rows marked **not researched** were not checked. Every number below comes either from a downloaded file (path given) or from a page cited inline.

## 1. Open numeric data we have

### 1.1 CHSOS / Cosentino FORS database (downloaded)

- Paper: A. Cosentino, "FORS spectral database of historical pigments in different binders", *e-conservation Journal* 2 (2014). ResearchGate: https://www.researchgate.net/publication/266081590 . The PDF is at https://chsopensource.org/download/7142/ , but its text layer is not extractable (no OCR was done), so the measurement geometry is **not verified** from the paper.
- Data: https://chsopensource.org/download/94363/ is a ZIP (`FORS-Spectral-database-...-CSV.zip`) with 6 CSVs: powder, gum Arabic, gum arabic reflection probe, egg tempera, linseed oil, fresco. The landing page is https://chsopensource.org/?p=3571 .
- Licence: no formal licence is given. The site says "Data will be open access … You are free to use the data for publications and on your website" (https://chsopensource.org/?p=6288). Cite Cosentino 2014 and CHSOS.
- Format: column `A` is wavelength in nm, 360.17–1000.94 nm at about 0.193 nm steps (3320 rows). The fresco file covers 345–1044 nm. The other 54 columns are reflectance in %, one per pigment. Header names are truncated in some files (e.g. `carminelak`, `ivoryblac`).
- Saved to `films/busuanzi-yongmei/assets/refs/spectra/` (gitignored):
  - `chsos_fors_gumarabic_probe.csv`: the raw "reflection probe" file. **Use this one.** Its absolute levels are plausible: lamp black about 6%, lead white about 100%.
  - `chsos_fors_gumarabic_sphere.csv` and `chsos_fors_powder.csv`: raw files. **Warning:** their absolute scale is off. Blacks read 17–21% and whites and cardboard 115–136%, so they look normalised to a non-white reference or carry a stray-light offset. Use them for spectral *shape* only, unless you renormalise them (e.g. black to 4% and lead white to 95%). That normalisation is my assumption and was not verified.
  - `derived_*_10nm.csv`: 400–700 nm at 10 nm, where each value is the mean of ±5 nm. I made these with a scratchpad script.

Reflection-probe file, gum Arabic, reflectance in %, every 50 nm (full 10 nm table in `derived_gumarabic_probe_10nm.csv`):

| nm | lampblack | vineblack | lacdye | carminelake | vermilion | indigo | gamboge | redochre | azurite | malachite | chalk | leadwhite |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 400 | 7.5 | 6.1 | 6.0 | 4.0 | 10.0 | 7.4 | 4.3 | 4.7 | 10.5 | 9.1 | 23.1 | 100.2 |
| 450 | 6.5 | 5.5 | 4.0 | 1.8 | 7.5 | 6.2 | 1.6 | 3.2 | 16.2 | 15.2 | 29.1 | 99.7 |
| 500 | 6.2 | 5.3 | 3.5 | 1.1 | 6.9 | 4.8 | 2.9 | 2.9 | 12.0 | 21.7 | 33.6 | 100.3 |
| 550 | 6.0 | 5.3 | 3.5 | 1.0 | 8.5 | 3.9 | 45.2 | 3.9 | 6.8 | 21.3 | 39.4 | 101.3 |
| 600 | 6.0 | 5.3 | 4.0 | 5.3 | 30.5 | 3.8 | 64.1 | 13.2 | 5.2 | 11.1 | 45.0 | 102.2 |
| 650 | 5.9 | 5.4 | 8.4 | 30.5 | 54.2 | 4.1 | 71.8 | 20.7 | 4.7 | 6.2 | 48.6 | 103.0 |
| 700 | 5.9 | 5.5 | 22.6 | 44.2 | 56.9 | 5.7 | 76.6 | 27.5 | 5.0 | 4.7 | 51.3 | 103.8 |

Notes:
- **Chalk in gum is translucent.** It reaches only 23–51%, against 112–120% as dry powder. CaCO₃ has n ≈ 1.6 and gum ≈ 1.5, so once wetted by binder it scatters little and the substrate shows through. This is directly relevant to 蛤粉: shell white in glue on xuan paper should read as a *weak*, semi-transparent white, much weaker than lead white. Lead white (n ≈ 2.0) stays opaque. That 蛤粉 behaves the same way is inferred from the physics; it was not measured.
- `bluebice` (blue verditer, synthetic basic copper carbonate) is also in the file. It is a lighter, finer stand-in for 三青/四青 grades.
- `madderLake` and `ivoryblack` are in the 10 nm file as alternates.
- The substrate is "cardboard" (Pigments Checker card). Its own spectrum appears only in the sphere and powder files. This is **not xuan paper**.

### 1.2 Getting K/S from these files
The layers are near-opaque masstones, so treat R as R∞ and use single-constant Kubelka–Munk: `K/S = (1 − R∞)² / (2 R∞)`, with R as a fraction. Mixtures then add as `(K/S)_mix = Σ cᵢ (K/S)ᵢ`. See Berns & Mohammadi, "Single-constant simplification of Kubelka-Munk turbid-media theory for paint systems" (*Color Res. Appl.* 2007). The citation is from memory and the URL is **not verified**.

Separating K from S (two-constant KM) needs each pigment measured over white and over black, or as tints with a white. This dataset does not have that, so S has to be assumed, or taken from §1.3 for the minerals.

Before inverting, remove the surface reflection with the Saunderson correction (k₁ ≈ 0.04 for n ≈ 1.5). Otherwise blacks at 6% will give a K/S that is too small.

### 1.3 Granada DRIFTS + HSI database (not downloaded, too large)
- Reichert et al., *Anal. Bioanal. Chem.* 417 (2025) 4351–4372, doi:10.1007/s00216-025-05948-3, open access (PMC12283775: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12283775/).
- Data: https://doi.org/10.6084/m9.figshare.28639103.v1 , **CC BY 4.0**. It is a single `SUPPLEMENTARY INFORMATION.rar` of 222 MB (https://ndownloader.figshare.com/files/56343494). It has VNIR hyperspectral data from 400–1000 nm and SWIR from 900–1700 nm. There are 156 mock-ups on **paper and parchment** in gum Arabic or egg glair, including mixtures and superimposed layers.
- It is the best open source for mixtures and layering. It is also the only one with **azurite in 4 grain sizes**. I did not download it: it is a RAR, it is large, and the parent stopped the run.
- Particle sizes, as stated by the supplier (Kremer) in Table 1 of the paper:

| Pigment (Kremer code) | Particle size |
|---|---|
| Azurite extra-fine (10207) | < 38 µm |
| Azurite light (10206) | 38–63 µm |
| Azurite dark (10204) | 63–80 µm |
| Azurite extra-dark (10203) | 80–100 µm |
| Cinnabar very fine (10624) | < 20 µm |
| Hematite (48651) | 1–10 µm |
| Calcite (58720) | 20 µm |
| Malachite (10300) | < 120 µm |
| Carmine, gamboge, indigo, grape-seed black, Cremnitz (lead) white | n.i. (not identified) |

The paper reports that coarser azurite gives a larger colour difference. In the source this is the AZ-EF/M/C/EC series. It is the 头青 → 四青 effect: coarse grains are darker and more saturated.

## 2. Status by pigment

| 中文 | Material | Dye/lake or mineral | Open numeric spectrum | Notes |
|---|---|---|---|---|
| 墨 | carbon black (soot in glue) | Dispersed sub-µm particles that travel with the water like a dye, then lodge in fibres | Yes. CHSOS `lampblack`, `vineblack`, `ivoryblack`, `boneblack`. Granada grape-seed black | Flat at about 6% (probe). Particle size of 松烟 vs 油烟 **not researched** |
| 胭脂 | historically safflower (carthamin) and/or lac (紫铆); cochineal carmine later | Organic dye/lake. Flows and bleeds | lac → CHSOS `lacdye`. Cochineal → `carminelake`, Granada `CARM`. **Safflower: not researched** | Lac and carmine are near 0 below 580 nm and rise steeply above 600 nm |
| 朱砂 | cinnabar/vermilion HgS | Mineral, heavy (ρ ≈ 8.1). Settles | CHSOS `vermilion`. Granada `CIN` < 20 µm | Sharp edge at about 590 nm |
| 花青 | indigo | Organic dye. Flows | CHSOS `indigo`. Granada `IND` | Low everywhere (4–7%) when thick. Real 花青 is used thin, so tinting S is needed |
| 藤黄 | gamboge (resin) | Organic gum resin. Flows, transparent | CHSOS `gamboge`. Granada `GMB` | Edge at about 520–540 nm |
| 赭石 | red ochre / hematite | Mineral earth, fine | CHSOS `redochre`. Granada `HMT` 1–10 µm | |
| 石青 | azurite | Mineral, coarse, granulates. Graded by particle size | CHSOS `azurite`, `bluebice`. Granada 4 grain sizes | Chinese grade sizes (头青 … 四青) **not researched** |
| 石绿 | malachite | Mineral, coarse, granulates | CHSOS `malachite`. Granada `MLC` < 120 µm | |
| 蛤粉 | shell CaCO₃ (calcite/aragonite) | Mineral, low hiding in binder | Proxy: CHSOS `chalk`, Granada `CA-EF` 20 µm | No shell-white-specific data (**not researched**) |
| 铅粉 | basic lead carbonate | Mineral, high hiding | CHSOS `leadwhite`. Granada `LW` | Blackening to PbS/PbO₂ is well known. Citation **not researched** |
| 宣纸 | xuan paper | substrate | **Not researched** | Neither dataset includes xuan paper (CHSOS uses cardboard, Granada uses Western paper and parchment) |

## 3. Leads not followed (not researched)
- Chinese-substrate studies on rice paper, from MDPI *Minerals* 11(6):626 (2021), "Nonlinear Mixing Characteristics of Reflectance Spectra of Typical Mineral Pigments": https://www.mdpi.com/2075-163X/11/6/626 . It covers azurite, malachite, cinnabar, orpiment and calcite on raw rice paper from 350–2500 nm and found mixing to be nonlinear. MDPI returned 403, so I could not check data availability, particle sizes or the licence (MDPI is normally CC BY).
- *Heritage Science* 2020, "Quantitative analysis of mixed pigments for Chinese paintings…": https://www.nature.com/articles/s40494-020-00372-5 .
- Thangka hyperspectral study (*Heritage Science* 2025): https://www.nature.com/articles/s40494-025-02241-5 .
- IFAC-CNR SpectraDB (https://spectradb.ifac.cnr.it/): its FORS and MoWCReS pages state that "spectroscopic data cannot be downloaded via the spectra pages". You can view the spectra but there is no open numeric download.
- Not checked at all: Curtis et al. 1997 watercolour KM RGB coefficients (PDF at https://grail.cs.washington.edu/projects/watercolor/paper_small.pdf, text not extracted); Okumura 2005 (RIT); Mixbox (Sochorova & Jamriška 2021) and its licence; Kremer iwa-enogu grade sizes; soot mass-absorption data; xuan paper reflectance; safflower spectra.
