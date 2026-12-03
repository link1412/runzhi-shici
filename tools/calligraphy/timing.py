"""When each glyph is written, from the recitation (the twin of writeTimes() in packages/engine/src/media/calligraphy.ts).

The hand leads the voice: a character's brush lands LEAD s before its onset and has its natural duration (t09
index) to write it, but no more than the time until the next character's brush must land (less a short lift,
GAP); fast speech compresses a glyph down to MIN_SQUEEZE of its natural duration, and past that the hand falls
behind and catches up at the next pause. A line's punctuation is flicked on after its last character."""
from __future__ import annotations

import json

from common import ALIGNMENT, CFG, T09

LEAD = 0.12  # s the brush lands before the voice's onset
GAP = 0.04  # s at least between one glyph's last stroke and the next one's first (the hand moves)
MIN_SQUEEZE = 0.55  # fastest a glyph is written, as a fraction of its natural duration
MAX_STRETCH = 1.0  # slow speech: how much more slowly than its natural pace a glyph may be written (1: the hand waits)
PUNCT_AFTER = 0.06  # s after the line's last glyph before its punctuation


def load():
    al = json.loads(ALIGNMENT.read_text())
    idx = json.loads((T09 / "index.json").read_text())
    return al, idx


def poem_ids(idx) -> list[list[int]]:
    """per recited line, the t01 ids of its glyphs, then its punctuation (if Mao wrote one) last"""
    gs = idx["glyphs"]
    byn = {g["n"]: g for g in gs if g["kind"] == "glyph"}
    out, n = [], CFG["first_n"]
    for li, text in enumerate(CFG["lines"]):
        written = text[1] if isinstance(text, tuple) else text
        ns = CFG.get("line_n", {}).get(li)
        if ns is None:
            ns = list(range(n, n + len(written)))
            n += len(written)
        line = []
        for k, ch in zip(ns, written, strict=True):
            g = byn[k]
            assert g["char"] == ch, (g["char"], ch)
            line.append(g["id"])
        p = [x for x in gs if x["kind"] != "glyph" and x["n"] == ns[-1]]
        line += [x["id"] for x in p]
        out.append(line)
    return out


def write_times(al, idx, offset=0.0, punct=True, lead=LEAD, gap=GAP, squeeze=MIN_SQUEEZE, stretch=MAX_STRETCH):
    """{t01 id: (t0, t1)} on the caller's clock (alignment time + offset)"""
    byid = {g["id"]: g for g in idx["glyphs"]}
    chars = al["chars"]
    lines = poem_ids(idx)
    flat = [(li, gid) for li, ids in enumerate(lines) for gid in ids if byid[gid]["kind"] == "glyph"]
    assert len(flat) == len(chars)
    out = {}
    free = -1e9  # when the hand is free again
    for k, ((li, gid), c) in enumerate(zip(flat, chars)):
        D = byid[gid]["duration"]
        t0 = max(c["start"] - lead, free)
        nxt = chars[k + 1] if k + 1 < len(chars) and chars[k + 1]["line"] == c["line"] else None
        if nxt is not None:
            avail = (nxt["start"] - lead) - gap - t0
            dur = min(max(avail, D * squeeze), D * stretch)
        else:
            dur = D  # a line's last character is written at its own pace
        out[gid] = (t0 + offset, t0 + dur + offset)
        free = t0 + dur + gap
        if nxt is None and punct:
            for pid in lines[li]:
                if byid[pid]["kind"] != "glyph":
                    p0 = t0 + dur + PUNCT_AFTER
                    out[pid] = (p0 + offset, p0 + byid[pid]["duration"] + offset)
                    free = p0 + byid[pid]["duration"] + gap
    return out
