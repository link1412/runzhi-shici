"""Shared loading for T09: the T01 glyphs, their density maps, file names — for one poem at a time.

The poem is chosen by the environment: CALLI_POEM=yongmei python3 tools/calligraphy/write.py (default langtaosha,
浪淘沙·北戴河, whose paths and outputs are exactly what they were before there was a second poem)."""
from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageFont

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
SCALE = 4  # density px per source (scan) px

FONT_PATH = "/System/Library/Fonts/STHeiti Medium.ttc"

POEMS = {
    # 浪淘沙·北戴河: the 红格信笺 manuscript; the title (glyphs 1–6) is not recited: written in a pre-roll
    "langtaosha": dict(
        t01="assets/calligraphy/t01", t09="assets/calligraphy/t09", out="out/calli", strokes="strokes.txt",
        alignment="assets/audio/alignment.json", audio="assets/audio/fangming_langtaosha_48k.wav",
        # the recited lines: their text, matched in order to the glyphs from number (T01 `n`) first_n on
        lines=["大雨落幽燕", "白浪滔天", "秦皇岛外打鱼船", "一片汪洋都不见", "知向谁边", "往事越千年", "魏武挥鞭",
               "东临碣石有遗篇", "萧瑟秋风今又是", "换了人间"],
        first_n=7, preroll=[1, 2, 3, 4, 5, 6],
    ),
    # 卜算子·咏梅: M1, 一九六二年一月作 (中央档案馆), four pages as one sheet. The recitation (its preface cut) reads
    # the title, the date and the eight lines. A line is (as recited, as written) where they differ: the date is
    # matched glyph for glyph to Mao's own date line, written last on his page (one count, other words: see
    # films/busuanzi-yongmei/docs/calligraphy.md); `line_n` gives a line's glyph numbers where they are not the next ones in order
    "yongmei": dict(
        t01="films/busuanzi-yongmei/assets/calligraphy/t01", t09="films/busuanzi-yongmei/assets/calligraphy/t09", out="out/calli-yongmei",
        strokes="strokes_yongmei.txt",
        alignment="films/busuanzi-yongmei/assets/audio/alignment.voice.noxu.json",
        audio="films/busuanzi-yongmei/assets/audio/fangming_yongmei_voice_noxu_48k.wav",
        lines=["卜算子", "咏梅", ("一九六一年十二月", "一九六二年一月作"), "风雨送春归", "飞雪迎春到", "已是悬崖百丈冰",
               "犹有花枝俏", "俏也不争春", "只把春来报", "待到山花烂漫时", "她在丛中笑"],
        line_n={2: [50, 51, 52, 53, 54, 55, 56, 57]},
        first_n=1, preroll=[],
    ),
}
POEM = os.environ.get("CALLI_POEM", "langtaosha")
CFG = POEMS[POEM]
T01 = ROOT / CFG["t01"]
T09 = ROOT / CFG["t09"]
OUT = ROOT / CFG["out"]
STROKES = HERE / CFG["strokes"]
ALIGNMENT = ROOT / CFG["alignment"]
AUDIO = ROOT / CFG["audio"]


def font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_PATH, size)


def items() -> list[dict]:
    return json.loads((T01 / "index.json").read_text())


def stem(it: dict) -> str:
    """File stem in t01's density/: 07_大, 11_p1."""
    return f"{it['n']:02d}_{it['char']}" if it["kind"] == "glyph" else f"{it['n']:02d}_p1"


def key(it: dict) -> str:
    """Key used in strokes.txt: the stem, ids being unique per stem."""
    return stem(it)


def density(it: dict) -> np.ndarray:
    """float32 0..1, 1 = darkest ink, at SCALE× the scan."""
    a = np.asarray(Image.open(T01 / "density" / f"{stem(it)}.png").convert("L"), np.float32)
    return a / 255.0


def mask(it: dict) -> np.ndarray:
    a = np.asarray(Image.open(T01 / it["file"]).convert("L"), np.float32)
    return a / 255.0
