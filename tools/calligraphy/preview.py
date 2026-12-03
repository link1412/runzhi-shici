"""Preview videos of T09's writing: the true ink revealed as the arrival maps say, on a plain warm paper, with the
fresh ink wet for a moment, muxed with the recitation. → out/calli/

    python3 tools/calligraphy/preview.py line 0        # 大雨落幽燕 (lines 0..9)
    python3 tools/calligraphy/preview.py all           # every line, each its own video
    python3 tools/calligraphy/preview.py poem          # the whole poem on Mao's own page, the title first
    CALLI_POEM=yongmei python3 tools/calligraphy/preview.py poem    # 咏梅 (→ out/calli-yongmei/)

The look is the runtime's (calligraphy.wgsl): reveal over RISE as the brush passes, wet for WET s, dries a little
lighter, a faint dampness in the paper around fresh ink."""
from __future__ import annotations

import subprocess
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from common import AUDIO, CFG, OUT, SCALE, T01, T09
from timing import load, poem_ids, write_times

W, H, FPS = 1920, 1080, 24
PAPER = np.array([0.952, 0.925, 0.872], np.float32)
DAMP = np.array([0.90, 0.885, 0.85], np.float32)  # paper a little darker and cooler where it is wet
INK = np.array([0.075, 0.068, 0.066], np.float32)
RISE = 0.012  # s for a pixel's ink to come up as the brush passes
WET = 0.45  # s for fresh ink to dry (1/e)
GLEAM = 0.07  # s the bead of ink at the brush tip shines
DRY = 0.9  # dry ink is this dark relative to wet


class Placed:
    """one glyph resampled onto the canvas: density and arrival (s) over its rect"""

    def __init__(self, g, x0, y0, s, t0, t1):
        stem = g["stem"]
        d = np.asarray(Image.open(T01 / g["density"].replace("../t01/", "")), np.float32) / 255
        a = np.asarray(Image.open(T09 / g["arrival"]), np.float32)
        never = a >= 65535
        if never.all():
            a[:] = 0
        else:
            _, (iy, ix) = ndi.distance_transform_edt(never, return_indices=True)
            a = a[iy, ix]  # fill the paper with the nearest ink's time so resampling cannot smear 'never' in
        a = t0 + a / 65534 * (t1 - t0)
        k = s / SCALE  # canvas px per density px
        w, h = max(1, round(d.shape[1] * k)), max(1, round(d.shape[0] * k))
        self.d = np.asarray(Image.fromarray(d).resize((w, h), Image.LANCZOS)).clip(0, 1)
        self.a = np.asarray(Image.fromarray(a).resize((w, h), Image.BILINEAR))
        self.x, self.y = int(round(x0)), int(round(y0))
        self.t0, self.t1, self.stem = t0, t1, stem


def column_layout(ids, byid, pitch_px):
    """Mao's spacing down one column: (id, crop origin x, y) in scan px, the column's axis at x = 0, the first
    glyph's top at y = 0; pitch_px only for a jump between his columns"""
    out, y = [], 0.0
    for k, gid in enumerate(ids):
        g = byid[gid]
        bx, by, bw, bh = g["bbox"]
        crx, cry = g["cropBox"][:2]
        # its centroid axisDx right of the axis, its bbox top at y
        out.append((gid, g["axisDx"] - (g["_cx"] - crx), y - (by - cry)))
        if k + 1 < len(ids):
            nxt = ids[k + 1]
            if nxt == gid + 1 and g["advance"] is not None:
                y += g["advance"]
            else:
                y += bh + pitch_px * 0.18
    return out


def frames(placed, t_from, t_to, bg):
    n = int(round((t_to - t_from) * FPS))
    for f in range(n):
        t = t_from + f / FPS
        x = np.zeros((H, W), np.float32)  # ink laid
        wet = np.zeros((H, W), np.float32)
        gl = np.zeros((H, W), np.float32)
        for p in placed:
            if t < p.t0 - 0.05:
                continue
            h, w = p.d.shape
            ys, xs = slice(max(p.y, 0), min(p.y + h, H)), slice(max(p.x, 0), min(p.x + w, W))
            sy, sx = slice(ys.start - p.y, ys.stop - p.y), slice(xs.start - p.x, xs.stop - p.x)
            age = t - p.a[sy, sx]
            r = np.clip(age / RISE + 0.5, 0, 1)
            r = r * r * (3 - 2 * r)
            ink = p.d[sy, sx] * r
            np.maximum(x[ys, xs], ink, out=x[ys, xs])
            np.maximum(wet[ys, xs], ink * np.exp(-np.clip(age, 0, None) / WET), out=wet[ys, xs])
            np.maximum(gl[ys, xs], ink * np.exp(-np.clip(age, 0, None) / GLEAM), out=gl[ys, xs])
        damp = ndi.gaussian_filter(wet, 3.0) * 0.9
        paper = bg * (1 - damp[..., None]) + DAMP * damp[..., None]
        dark = x * (DRY + (1 - DRY) * wet)
        img = paper * (1 - dark[..., None]) + INK * dark[..., None]
        img += (0.10 * gl)[..., None] * np.array([0.9, 0.95, 1.0], np.float32)  # the wet bead's sheen
        yield (np.clip(img, 0, 1) ** (1 / 1.0) * 255).astype(np.uint8)


def paper_bg():
    rng = np.random.default_rng(7)
    n = ndi.gaussian_filter(rng.standard_normal((H // 2, W // 2)).astype(np.float32), 1.2)
    n = np.asarray(Image.fromarray(n).resize((W, H), Image.BILINEAR))
    return PAPER * (1 + 0.012 * n[..., None])


def render(name, placed, t_from, t_to, audio_at):
    """audio_at: the audio's time at video time 0 (negative: silence first)"""
    out = OUT / f"{name}.mp4"
    OUT.mkdir(parents=True, exist_ok=True)
    dur = t_to - t_from
    a_in = ["-i", str(AUDIO)]
    if audio_at >= 0:
        af = f"atrim=start={audio_at:.3f}:duration={dur:.3f},asetpts=PTS-STARTPTS"
    else:
        af = f"atrim=start=0:duration={dur + audio_at:.3f},asetpts=PTS-STARTPTS,adelay={int(-audio_at * 1000)}:all=1"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", *a_in, "-filter_complex", f"[1:a]{af}[a]", "-map", "0:v", "-map", "[a]",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "medium", "-c:a", "aac", "-b:a", "192k",
           "-t", f"{dur:.3f}", str(out)]
    pr = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    bg = paper_bg()
    for fr in frames(placed, t_from, t_to, bg):
        pr.stdin.write(fr.tobytes())
    pr.stdin.close()
    pr.wait()
    print(out)


def prep(idx):
    byid = {g["id"]: g for g in idx["glyphs"]}
    from common import items
    for it in items():
        byid[it["id"]]["_cx"] = it["centroid"][0]
        byid[it["id"]]["_cy"] = it["centroid"][1]
    adv = [g["advance"] for g in idx["glyphs"] if g["kind"] == "glyph" and g["advance"]]
    return byid, float(np.median(adv))


def line_video(li, al, idx):
    byid, pitch = prep(idx)
    times = write_times(al, idx)
    ids = poem_ids(idx)[li]
    lay = column_layout(ids, byid, pitch)
    top = min(y for _, _, y in lay)
    bot = max(y + byid[g]["cropBox"][3] for g, _, y in lay)
    s = min(0.86 * H / (bot - top), 2.6)  # canvas px per scan px
    X0 = W / 2
    Y0 = (H - (bot - top) * s) / 2 - top * s
    placed = [Placed(byid[g], X0 + x * s, Y0 + y * s, s, *times[g]) for g, x, y in lay]
    line = al["lines"][li]
    t_from = line["start"] - 0.6
    t_to = max(p.t1 for p in placed) + 1.2
    render(f"line{li}_{line['text']}", placed, t_from, t_to, t_from)


def poem_video(al, idx):
    """the whole poem where Mao put it on his page; the title written in a pre-roll before the voice"""
    byid, pitch = prep(idx)
    PRE = 2.4 if CFG["preroll"] else 0.6
    times = write_times(al, idx, offset=0.0)
    # an unrecited title: written one after another in the pre-roll, at the natural pace
    t = -PRE + 0.25
    for gid in CFG["preroll"]:
        D = byid[gid]["duration"]
        times[gid] = (t, t + D)
        t += D + 0.08
    its = [g for g in idx["glyphs"] if g["id"] in times]
    x0 = min(g["cropBox"][0] for g in its)
    x1 = max(g["cropBox"][0] + g["cropBox"][2] for g in its)
    y0 = min(g["cropBox"][1] for g in its)
    y1 = max(g["cropBox"][1] + g["cropBox"][3] for g in its)
    s = min(0.94 * H / (y1 - y0), 0.94 * W / (x1 - x0))
    X0 = (W - (x1 - x0) * s) / 2 - x0 * s
    Y0 = (H - (y1 - y0) * s) / 2 - y0 * s
    placed = [Placed(g, X0 + g["cropBox"][0] * s, Y0 + g["cropBox"][1] * s, s, *times[g["id"]]) for g in its]
    render("poem", placed, -PRE, al["duration"] + 0.5, -PRE)


def main():
    al, idx = load()
    a = sys.argv[1:] or ["line", "0"]
    if a[0] == "line":
        for li in a[1:]:
            line_video(int(li), al, idx)
    elif a[0] == "all":
        for li in range(len(CFG["lines"])):
            line_video(li, al, idx)
    elif a[0] == "poem":
        poem_video(al, idx)


if __name__ == "__main__":
    main()
