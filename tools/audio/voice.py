"""The film's voice track: separated vocals, gated to the reading, pauses re-timed, loudness-normalised.

The recitation comes with music the film does not use. From the vocal stem (or several, averaged: an
ensemble of separators whose errors differ) and the per-character alignment (tools/align) this writes:
  - the voice alone: each line's gate opens shortly before its onset (the end of the breath) and closes
    after the voice stops (keeping the reverb tail); between lines, silence instead of separation residue
  - pauses re-timed (--gap: e.g. the music interlude after the preface cut to a breath)
  - mono (the voice is centred; summing also cancels side-panned residue), 60 Hz high-pass,
    BS.1770 integrated loudness, true peak checked
  - the alignment remapped onto the new time base, for the film.

Usage (repository root):
  .venv/bin/python tools/audio/voice.py \
      --vocals out/yongmei/demucs_s4/{htdemucs,mdx_extra}/fangming_yongmei_mp3_48k/vocals.wav \
      --alignment films/busuanzi-yongmei/assets/audio/alignment.json --gap 4:4.0 \
      --out films/busuanzi-yongmei/assets/audio/fangming_yongmei_voice_48k.wav \
      --out-alignment films/busuanzi-yongmei/assets/audio/alignment.voice.json
"""
from __future__ import annotations

import argparse
import json
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, lfilter, resample_poly, sosfiltfilt

SR = 48000


def energy_db(x: np.ndarray, sr: int, hop: float = 0.005, win: float = 0.02) -> np.ndarray:
    h, w = int(sr * hop), int(sr * win)
    n = max(1, (len(x) - w) // h)
    frames = np.lib.stride_tricks.sliding_window_view(x, w)[::h][:n]
    e = 10 * np.log10(np.mean(frames**2, axis=1) + 1e-12)
    return np.convolve(e, np.ones(5) / 5, mode="same")


def voice_off(e: np.ndarray, hop: float, last_pc: float, onset: float, limit: float, drop: float = 25.0, hold: float = 0.15) -> float | None:
    """First time after the last nucleus where energy stays `drop` dB under the line's peak for `hold` s."""
    peak = e[int(onset / hop) : int(last_pc / hop) + 40].max()
    run, need = 0, int(hold / hop)
    for j in range(int(last_pc / hop), min(len(e), int(limit / hop))):
        run = run + 1 if e[j] < peak - drop else 0
        if run >= need:
            return (j - need + 1) * hop + 0.01
    return None


def k_weight(x: np.ndarray) -> np.ndarray:
    """ITU-R BS.1770 K-weighting at 48 kHz."""
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585], x, axis=0)
    return lfilter([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621], x, axis=0)


def loudness(x: np.ndarray) -> float:
    """BS.1770-4 integrated loudness (LUFS) of a (n, channels) signal at 48 kHz."""
    y = k_weight(x)
    blk, step = int(0.4 * SR), int(0.1 * SR)
    z = np.array([np.mean(y[i : i + blk] ** 2, axis=0).sum() for i in range(0, len(y) - blk, step)])
    lk = -0.691 + 10 * np.log10(z + 1e-12)
    z = z[lk > -70]
    rel = -0.691 + 10 * np.log10(z.mean()) - 10
    z = z[-0.691 + 10 * np.log10(z) > rel]
    return float(-0.691 + 10 * np.log10(z.mean()))


def true_peak_db(x: np.ndarray) -> float:
    return float(20 * np.log10(np.abs(resample_poly(x, 4, 1, axis=0)).max() + 1e-12))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--vocals", required=True, nargs="+", help="vocal stem(s); several are averaged")
    ap.add_argument("--alignment", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--out-alignment", required=True)
    ap.add_argument("--gap", action="append", default=[], help="LINE:SECONDS — pause after line LINE (0-based), voice-off to next onset")
    ap.add_argument("--pre", type=float, default=0.30, help="gate opens this long before a line's onset")
    ap.add_argument("--attack", type=float, default=0.15)
    ap.add_argument("--hold", type=float, default=0.12, help="gate stays open this long after the voice stops")
    ap.add_argument("--release", type=float, default=0.60, help="then closes over this long (reverb tail)")
    ap.add_argument("--head", type=float, default=1.0, help="silence kept before the first onset")
    ap.add_argument("--tail", type=float, default=1.5, help="kept after the last voice-off")
    ap.add_argument("--lufs", type=float, default=-20.0)
    ap.add_argument("--peak", type=float, default=-1.0, help="true-peak ceiling (dBTP)")
    args = ap.parse_args()

    al = json.loads(Path(args.alignment).read_text())
    chars, lines = al["chars"], al["lines"]

    stems = []
    for path in args.vocals:
        v, sr = sf.read(path, dtype="float64", always_2d=True)
        v = v.mean(axis=1)  # mid
        if sr != SR:
            g = gcd(SR, sr)
            v = resample_poly(v, SR // g, sr // g)
        stems.append(v)
    n = min(len(v) for v in stems)
    x = np.mean([v[:n] for v in stems], axis=0)
    x = sosfiltfilt(butter(2, 60, "highpass", fs=SR, output="sos"), x)
    hop = 0.005
    e = energy_db(x, SR, hop)

    # phrases: one per line; lines read in one breath (no voice-off before the next onset) merge
    spans = []
    for li, l in enumerate(lines):
        cs = [c for c in chars if c["line"] == li]
        nxt = lines[li + 1]["start"] if li + 1 < len(lines) else len(x) / SR
        off = voice_off(e, hop, cs[-1].get("pc", cs[-1]["start"]), l["start"], min(nxt, cs[-1]["end"] + 3.0))
        spans.append({"line": li, "on": l["start"], "off": off})
    phrases = []
    for s in spans:
        if phrases and phrases[-1]["off"] is None:
            phrases[-1]["off"] = s["off"]
            phrases[-1]["lines"].append(s["line"])
        else:
            phrases.append({"on": s["on"], "off": s["off"], "lines": [s["line"]]})
    if phrases[-1]["off"] is None:
        raise SystemExit("no voice-off found after the last line")

    # gate: open from `pre` before the onset to `hold` after the voice-off, raised-cosine attack and release
    gain = np.zeros_like(x)
    for p in phrases:
        a, b = p["on"] - args.pre, p["off"] + args.hold
        i0, i1 = max(0, int((a - args.attack) * SR)), min(len(x), int((b + args.release) * SR))
        t = np.arange(i0, i1) / SR
        u = np.clip((t - (a - args.attack)) / args.attack, 0, 1) * np.clip((b + args.release - t) / args.release, 0, 1)
        gain[i0:i1] = np.maximum(gain[i0:i1], 0.5 - 0.5 * np.cos(np.pi * u))
    y = x * gain

    # edit: (source time, shift) breakpoints; a pause is changed inside its silent middle
    gaps = {int(k): float(v) for k, v in (g.split(":") for g in args.gap)}
    cuts = []  # (source time, delta seconds: negative removes)
    for p, q in zip(phrases, phrases[1:]):
        li = p["lines"][-1]
        if li in gaps:
            delta = gaps[li] - (q["on"] - p["off"])
            # the silence between the closed gates; a cut is centred in it
            s0, s1 = p["off"] + args.hold + args.release, q["on"] - args.pre - args.attack
            if -delta > s1 - s0:
                raise SystemExit(f"gap after line {li}: cannot cut {-delta:.2f} s from {s1 - s0:.2f} s of silence")
            cuts.append((0.5 * (s0 + s1) + min(0.0, 0.5 * delta), delta))
    t0 = phrases[0]["on"] - args.head
    t1 = phrases[-1]["off"] + args.tail
    pieces, shift_at = [], []
    cur = t0
    acc = -t0  # new time = source time + acc
    for t, d in cuts:
        pieces.append(y[int(cur * SR) : int(t * SR)])
        if d > 0:
            pieces.append(np.zeros(int(d * SR)))
            cur = t
        else:
            cur = t - d
        acc += d
        shift_at.append((t, acc))
    pieces.append(y[int(cur * SR) : int(t1 * SR)])
    out = np.concatenate(pieces)

    def remap(t: float) -> float:
        a = -t0
        for st, sh in shift_at:
            if t >= st:
                a = sh
        return round(t + a, 4)

    # loudness: stereo (dual mono), integrated loudness to target, true peak under the ceiling
    st = np.stack([out, out], axis=1)
    lufs0 = loudness(st)
    g_db = args.lufs - lufs0
    tp = true_peak_db(st) + g_db
    if tp > args.peak:
        g_db -= tp - args.peak
    st *= 10 ** (g_db / 20)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    sf.write(args.out, st.astype(np.float32), SR, subtype="PCM_24")

    al2 = dict(al)
    al2["audio"] = args.out
    al2["duration"] = round(len(out) / SR, 4)
    al2["source"] = {"alignment": args.alignment, "vocals": args.vocals, "gaps": gaps}
    al2["chars"] = [{**c, **{k: remap(c[k]) for k in ("start", "start_raw", "pc", "end") if k in c}} for c in chars]
    al2["lines"] = [{**l, "start": remap(l["start"]), "end": remap(l["end"])} for l in lines]
    Path(args.out_alignment).write_text(json.dumps(al2, ensure_ascii=False, indent=1))

    print(f"phrases: {len(phrases)}  " + "  ".join(f"[{p['on']:.2f}–{p['off']:.2f} L{'+'.join(map(str, p['lines']))}]" for p in phrases))
    for t, d in cuts:
        print(f"pause cut at {t:.2f} s: {d:+.2f} s")
    print(f"wrote {args.out}: {len(out) / SR:.2f} s, loudness {lufs0:.1f} → {lufs0 + g_db:.1f} LUFS, true peak {true_peak_db(st):.1f} dBTP")
    print(f"wrote {args.out_alignment}")


if __name__ == "__main__":
    main()
