"""Commercial-safe per-character alignment: Chinese wav2vec2 CTC (Apache-2.0)
+ torchaudio.functional.forced_align on the known text.

Usage:
  .venv/bin/python tools/align/align_w2v.py --vocals <vocals.wav> --mix <mix.wav> \
      --out assets/audio/alignment.json --plot out/align/alignment_w2v.png [--compare other.json]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch
import torchaudio
from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

sys.path.insert(0, str(Path(__file__).parent))
from align import POEMS, envelope, load_mono, parts, plot, refine_onset  # noqa: E402


def band_envelope(wav: np.ndarray, sr: int, lo: float, hi: float, hop: float = 0.005, win: float = 0.02) -> np.ndarray:
    """Short-time energy (dB) restricted to [lo, hi] Hz: fricatives and bursts live up here."""
    h, w = int(sr * hop), int(sr * win)
    n = max(1, (len(wav) - w) // h)
    win_fn = np.hanning(w)
    freqs = np.fft.rfftfreq(w, 1 / sr)
    band = (freqs >= lo) & (freqs < hi)
    out = np.empty(n)
    for i in range(n):
        spec = np.abs(np.fft.rfft(wav[i * h : i * h + w] * win_fn)) ** 2
        out[i] = 10 * np.log10(spec[band].sum() + 1e-12)
    return out


MODEL = "jonatasgrosman/wav2vec2-large-xlsr-53-chinese-zh-cn"
# Homophone stand-ins for characters missing from the model vocabulary.
STANDINS = {"碣": "节", "瑟": "色", "燕": "烟", "滔": "涛", "汪": "王", "萧": "消", "俏": "巧"}

SIBILANT = ("zh", "ch", "sh", "s", "x", "c", "q", "z", "j")
ASPIRATE = ("f", "h", "p", "t", "k")


def initial_class(py: str) -> str:
    for k in SIBILANT:
        if py.startswith(k):
            return "sib"
    for k in ASPIRATE:
        if py.startswith(k):
            return "asp"
    return "son"  # plosives b/d/g, sonorants, glides and zero initials: onset = voicing


def syllable_onset(py: str, nucleus: float, earliest: float, bands: dict, hop: float, win: float = 0.02) -> float:
    """Audible onset of a syllable from band energies around the CTC nucleus.

    CTC on Chinese characters fires near the vowel nucleus, often late.
    - Sibilant / aspirated initials (s sh x c ch q z zh j, f h p t k): frication and
      aspiration are the frames where 1–8 kHz carries most of the energy
      (hf − all > −4 dB; vowels, dominated by F0/F1, sit at −10…−20 dB). Onset = start
      of the run of such frames that leads into this syllable's vowel.
    - Everything else: voicing onset = earliest frame from which broadband energy
      stays above floor + 35 % of the floor→plateau range (dB) up to the nucleus.
    Frame times are window starts; half a window is added to report the event time.
    """
    cls = initial_class(py)
    i0, i1 = max(0, int(earliest / hop)), int(nucleus / hop)
    n = len(bands["all"])
    i2 = min(n - 1, i1 + int(0.10 / hop))
    if i1 - i0 < 4:
        return nucleus
    if cls in ("sib", "asp"):
        all_db, hf = bands["all"][i0 : i2 + 1], bands["hf"][i0 : i2 + 1]
        audible = all_db > bands["noise_floor"] + 10.0
        fric = ((hf - all_db) > -4.0) & (hf > hf.max() - 25.0) & audible
        # morphological closing: bridge dips of up to 15 ms inside a fricative
        f2 = fric.copy()
        for k in range(len(fric)):
            if not fric[k] and fric[max(0, k - 3) : k].any() and fric[k + 1 : k + 4].any():
                f2[k] = True
        idx = np.nonzero(f2[: i1 - i0 + int(0.05 / hop) + 1])[0]
        # the run must lead into this syllable's vowel, not belong to the previous syllable
        if len(idx) and (i1 - i0 - idx[-1]) * hop <= 0.12:
            j = idx[-1]
            while j > 0 and f2[j - 1]:
                j -= 1
            return min(nucleus, (i0 + j) * hop + win / 2)
        # weak fricatives (f, h) that never dominate the spectrum: fall through to voicing
    f = np.convolve(bands["all"], np.ones(3) / 3, mode="same")
    floor = np.percentile(f[i0 : i1 + 1], 10)
    plateau = np.percentile(f[i1 : i2 + 1], 90)
    if plateau - floor < 6.0:
        return nucleus
    thr = floor + 0.35 * (plateau - floor)
    j = i1
    if f[j] < thr:  # nucleus placed before the rise: walk forward to it
        while j < i2 and f[j] < thr:
            j += 1
        return j * hop + win / 2
    gap = 0
    while j > i0:
        if f[j - 1] >= thr:
            gap = 0
        else:
            gap += 1
            if gap > 2:
                break
        j -= 1
    return (j + gap) * hop + win / 2


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--vocals", required=True)
    ap.add_argument("--mix", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--plot", default="")
    ap.add_argument("--compare", default="")
    ap.add_argument("--poem", default="langtaosha", choices=sorted(POEMS))
    # end of the reading: a long music tail lets CTC park a weakly recognised last char there
    ap.add_argument("--until", type=float, default=0.0, help="align only up to this time (s)")
    args = ap.parse_args()
    LINES = POEMS[args.poem]

    proc = Wav2Vec2Processor.from_pretrained(MODEL)
    model = Wav2Vec2ForCTC.from_pretrained(MODEL).eval()
    vocab = proc.tokenizer.get_vocab()
    blank = proc.tokenizer.pad_token_id

    sr = 16000
    wav = load_mono(args.vocals, sr)
    duration = wav.shape[1] / sr
    x = (wav - wav.mean()) / (wav.std() + 1e-7)

    with torch.inference_mode():
        logits = model(x).logits  # (1, T, V)
        emission = torch.log_softmax(logits, dim=-1)
    frame_s = wav.shape[1] / emission.shape[1] / sr
    if args.until > 0:
        emission = emission[:, : int(args.until / frame_s)]

    text = "".join(parts(e)[0] for e in LINES)
    ids, used = [], []
    for ch in text:
        c = ch if ch in vocab else STANDINS.get(ch, ch)
        if c not in vocab:
            raise SystemExit(f"char {ch} (stand-in {c}) not in vocab")
        if c != ch:
            used.append(f"{ch}->{c}")
        ids.append(vocab[c])
    if used:
        print("stand-ins:", " ".join(used))

    targets = torch.tensor([ids], dtype=torch.int32)
    labels, scores = torchaudio.functional.forced_align(emission, targets, blank=blank)
    spans = torchaudio.functional.merge_tokens(labels[0], scores[0].exp(), blank=blank)
    assert len(spans) == len(ids), (len(spans), len(ids))

    env_db, hop = envelope(wav[0].numpy(), sr)
    bands = {
        "all": band_envelope(wav[0].numpy(), sr, 60.0, 7800.0, hop),
        "hf": band_envelope(wav[0].numpy(), sr, 1000.0, 7800.0, hop),
    }
    bands["noise_floor"] = np.percentile(bands["all"], 5)
    print(f"vocal stem noise floor {bands['noise_floor']:.1f} dB, median {np.median(bands['all']):.1f} dB")
    chars = []
    gi = 0
    for li, (line, py, _) in enumerate(map(parts, LINES)):
        for ci, (ch, s) in enumerate(zip(line, py.split())):
            sp = spans[gi]
            start = sp.start * frame_s
            end = sp.end * frame_s
            nucleus = refine_onset(start, env_db, hop)
            chars.append(
                {
                    "ch": ch, "i": gi, "line": li, "col": ci, "py": s,
                    "start_raw": round(start, 4),
                    # P-centre ("hit"): perceived beat of the syllable, at the vowel nucleus
                    "pc": round(nucleus, 4),
                    "start": round(nucleus, 4),
                    "end": round(end, 4),
                    "conf": round(float(sp.score), 3),
                }
            )
            gi += 1

    # audible onset: search up to 300 ms before the nucleus, never before the previous nucleus
    for k, c in enumerate(chars):
        prev_pc = chars[k - 1]["pc"] if k else 0.0
        earliest = max(prev_pc + 0.08, c["pc"] - 0.30)
        c["start"] = round(syllable_onset(c["py"], c["pc"], earliest, bands, hop), 4)
        # the beat of a syllable is never before its onset
        c["pc"] = round(max(c["pc"], c["start"]), 4)

    # CTC spans mark the token peak region; extend each char's end to the next onset
    # minus a small gap when the next char follows directly (same line).
    for a, b in zip(chars, chars[1:]):
        if a["line"] == b["line"]:
            a["end"] = round(max(a["end"], b["start"] - 0.02), 4)

    lines = []
    for li, (line, _, role) in enumerate(map(parts, LINES)):
        cs = [c for c in chars if c["line"] == li]
        lines.append({"text": line, "role": role, "start": cs[0]["start"], "end": cs[-1]["end"]})

    out = {
        "version": 1,
        "audio": args.mix,
        "duration": round(duration, 4),
        "method": f"demucs htdemucs vocals + {MODEL} CTC forced_align (nucleus = pc) + band-energy consonant onset (start)",
        "chars": chars,
        "lines": lines,
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"wrote {args.out}: {len(chars)} chars, frame {frame_s*1000:.1f} ms")
    for l in lines:
        print(f"  {l['start']:6.2f}–{l['end']:6.2f}  {l['text']}")
    low = [c for c in chars if c["conf"] < 0.3]
    if low:
        print("  low confidence:", " ".join(f"{c['ch']}({c['conf']})" for c in low))

    if args.compare and Path(args.compare).exists():
        other = json.loads(Path(args.compare).read_text())["chars"]
        d = np.array([c["start"] - o["start"] for c, o in zip(chars, other)])
        print(f"  vs {args.compare}: mean |Δonset| {np.abs(d).mean()*1000:.0f} ms, median {np.median(np.abs(d))*1000:.0f} ms, max {np.abs(d).max()*1000:.0f} ms")
        for c, o in zip(chars, other):
            if abs(c["start"] - o["start"]) > 0.05:
                print(f"    {c['ch']} ({c['py']}): start {c['start']:.3f}  pc {c['pc']:.3f}  other {o['start']:.3f}  Δ {1000*(c['start']-o['start']):+.0f} ms")

    if args.plot:
        plot(args.plot, args.mix, wav[0].numpy(), sr, chars, duration)


if __name__ == "__main__":
    main()
