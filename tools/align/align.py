"""Per-character forced alignment of the recitation.

Pipeline: (Demucs vocals stem) -> 16 kHz mono -> torchaudio MMS_FA (romanized
pinyin, one "word" per character, star tokens between lines to absorb breaths /
music residue) -> onset refinement on the vocal envelope -> JSON + review plot.

Usage:
  .venv/bin/python tools/align/align.py \
      --vocals out/demucs/htdemucs/fangming_langtaosha_48k/vocals.wav \
      --mix assets/audio/fangming_langtaosha_48k.wav \
      --out assets/audio/alignment.json --plot out/align/alignment.png
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import torchaudio

POEMS = {
    "langtaosha": [
        ("大雨落幽燕", "da yu luo you yan"),
        ("白浪滔天", "bai lang tao tian"),
        ("秦皇岛外打鱼船", "qin huang dao wai da yu chuan"),
        ("一片汪洋都不见", "yi pian wang yang dou bu jian"),
        ("知向谁边", "zhi xiang shui bian"),
        ("往事越千年", "wang shi yue qian nian"),
        ("魏武挥鞭", "wei wu hui bian"),
        ("东临碣石有遗篇", "dong lin jie shi you yi pian"),
        ("萧瑟秋风今又是", "xiao se qiu feng jin you shi"),
        ("换了人间", "huan le ren jian"),
    ],
    # 方明 / 中央人民广播电台 (1:24): title, date and preface are read before the poem.
    # Entries may carry a role (default "body").
    "yongmei": [
        ("卜算子", "bu suan zi", "title"),
        ("咏梅", "yong mei", "title"),
        ("一九六一年十二月", "yi jiu liu yi nian shi er yue", "date"),
        ("读陆游咏梅词", "du lu you yong mei ci", "preface"),
        ("反其意而用之", "fan qi yi er yong zhi", "preface"),
        ("风雨送春归", "feng yu song chun gui"),
        ("飞雪迎春到", "fei xue ying chun dao"),
        ("已是悬崖百丈冰", "yi shi xuan ya bai zhang bing"),
        ("犹有花枝俏", "you you hua zhi qiao"),
        ("俏也不争春", "qiao ye bu zheng chun"),
        ("只把春来报", "zhi ba chun lai bao"),
        ("待到山花烂漫时", "dai dao shan hua lan man shi"),
        ("她在丛中笑", "ta zai cong zhong xiao"),
    ],
}
LINES = POEMS["langtaosha"]


def parts(entry: tuple) -> tuple[str, str, str]:
    """(text, pinyin, role) of a POEMS entry."""
    text, py, *rest = entry
    return text, py, rest[0] if rest else "body"


def load_mono(path: str, sr: int) -> torch.Tensor:
    data, file_sr = sf.read(path, dtype="float32", always_2d=True)
    wav = torch.from_numpy(data.mean(axis=1)).unsqueeze(0)
    if file_sr != sr:
        wav = torchaudio.functional.resample(wav, file_sr, sr)
    return wav


def envelope(wav: np.ndarray, sr: int, hop: float = 0.005, win: float = 0.02) -> tuple[np.ndarray, float]:
    h = int(sr * hop)
    w = int(sr * win)
    n = max(1, (len(wav) - w) // h)
    env = np.array([np.sqrt(np.mean(wav[i * h : i * h + w] ** 2) + 1e-12) for i in range(n)])
    return 20 * np.log10(env + 1e-9), hop


def refine_onset(t: float, env_db: np.ndarray, hop: float, radius: float = 0.06) -> float:
    """Move an aligned onset to the steepest rise of the vocal envelope nearby."""
    i0 = int(t / hop)
    r = int(radius / hop)
    lo, hi = max(1, i0 - r), min(len(env_db) - 1, i0 + r)
    if hi <= lo:
        return t
    d = np.diff(env_db[lo - 1 : hi + 1])
    # prefer rises close to the aligned time
    weights = np.exp(-(((np.arange(len(d)) + lo - i0) * hop) ** 2) / (2 * (radius * 0.6) ** 2))
    k = int(np.argmax(d * weights))
    return (lo + k) * hop


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--vocals", required=True)
    ap.add_argument("--mix", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--plot", default="")
    ap.add_argument("--poem", default="langtaosha", choices=sorted(POEMS))
    args = ap.parse_args()
    LINES = POEMS[args.poem]

    bundle = torchaudio.pipelines.MMS_FA
    sr = bundle.sample_rate
    wav = load_mono(args.vocals, sr)
    duration = wav.shape[1] / sr

    model = bundle.get_model(with_star=True)
    tokenizer = bundle.get_tokenizer()
    aligner = bundle.get_aligner()

    words: list[str] = []
    meta: list[tuple[int, int, str] | None] = []  # (line, index-in-line, char) or None for star
    words.append("*")
    meta.append(None)
    for li, (text, py, _) in enumerate(map(parts, LINES)):
        syl = py.split()
        assert len(syl) == len(text), text
        for ci, (ch, s) in enumerate(zip(text, syl)):
            words.append(s)
            meta.append((li, ci, ch))
        words.append("*")
        meta.append(None)

    with torch.inference_mode():
        emission, _ = model(wav)
        spans = aligner(emission[0], tokenizer(words))
    frame_s = wav.shape[1] / emission.shape[1] / sr

    env_db, hop = envelope(wav[0].numpy(), sr)

    chars = []
    gi = 0
    for w, m, sp in zip(words, meta, spans):
        if m is None:
            continue
        li, ci, ch = m
        start = sp[0].start * frame_s
        end = sp[-1].end * frame_s
        score = float(np.mean([s.score for s in sp]))
        chars.append(
            {
                "ch": ch,
                "i": gi,
                "line": li,
                "col": ci,
                "py": w,
                "start_raw": round(start, 4),
                "start": round(refine_onset(start, env_db, hop), 4),
                "end": round(end, 4),
                "conf": round(score, 3),
            }
        )
        gi += 1

    lines = []
    for li, (text, _, role) in enumerate(map(parts, LINES)):
        cs = [c for c in chars if c["line"] == li]
        lines.append({"text": text, "role": role, "start": cs[0]["start"], "end": cs[-1]["end"]})

    out = {
        "version": 1,
        "audio": args.mix,
        "duration": round(duration, 4),
        "method": "demucs-htdemucs vocals + torchaudio MMS_FA (pinyin, star tokens) + envelope onset refinement",
        "chars": chars,
        "lines": lines,
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"wrote {args.out}: {len(chars)} chars, duration {duration:.2f}s, frame {frame_s*1000:.1f}ms")
    for l in lines:
        print(f"  {l['start']:6.2f}–{l['end']:6.2f}  {l['text']}")
    low = [c for c in chars if c["conf"] < 0.5]
    if low:
        print("  low confidence:", " ".join(f"{c['ch']}({c['conf']})" for c in low))

    if args.plot:
        plot(args.plot, args.mix, wav[0].numpy(), sr, chars, duration)


def plot(path: str, mix_path: str, voc: np.ndarray, sr: int, chars: list[dict], duration: float) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager

    font = None
    for f in [
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "/Library/Fonts/Arial Unicode.ttf",
    ]:
        if Path(f).exists():
            font = font_manager.FontProperties(fname=f, size=13)
            break

    spec = torchaudio.transforms.MelSpectrogram(sample_rate=sr, n_fft=1024, hop_length=160, n_mels=96)(
        torch.from_numpy(voc).unsqueeze(0)
    )[0]
    spec_db = 10 * torch.log10(spec + 1e-8).numpy()
    rows = math.ceil(duration / 10)
    fig, axes = plt.subplots(rows, 1, figsize=(26, 3.6 * rows), dpi=80)
    if rows == 1:
        axes = [axes]
    for r, ax in enumerate(axes):
        t0, t1 = r * 10, min(duration, (r + 1) * 10)
        f0, f1 = int(t0 * sr / 160), int(t1 * sr / 160)
        ax.imshow(spec_db[:, f0:f1], origin="lower", aspect="auto", extent=[t0, t1, 0, 96], cmap="magma",
                  vmin=spec_db.max() - 80, vmax=spec_db.max())
        for c in chars:
            if t0 <= c["start"] < t1:
                ax.axvline(c["start"], color="cyan", lw=1.2)
                ax.axvline(c["end"], color="white", lw=0.6, ls=":")
                ax.text(c["start"] + 0.02, 84, c["ch"], color="cyan", fontproperties=font)
                ax.text(c["start"] + 0.02, 74, f"{c['conf']:.2f}", color="w", fontsize=8)
        ax.set_xlim(t0, t0 + 10)
        ax.set_yticks([])
        ax.set_xticks(np.arange(t0, t0 + 10.01, 0.5))
        ax.tick_params(labelsize=8)
    plt.tight_layout()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    plt.savefig(path)
    print(f"plot: {path}")


if __name__ == "__main__":
    main()
