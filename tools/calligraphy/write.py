"""T09: how each of Mao's glyphs was written — the brush's paths, in order, with
direction and speed — turned into a per-pixel arrival time over the true ink.

    python3 tools/calligraphy/write.py [stem ...]      # all glyphs when none given
    CALLI_POEM=yongmei python3 tools/calligraphy/write.py   # 卜算子·咏梅 (strokes_yongmei.txt → films/busuanzi-yongmei/assets/…)

The writing order is authored, not guessed: strokes.txt lists, per glyph, its
brush movements in the order they were made, each as a few waypoints (percent of
the glyph's crop) from 起笔 to 收笔. Between waypoints the path is routed along
the ink's own medial axis (a geodesic through the density map, cheap on the
spine of a stroke, dear on blank paper), so the waypoints only say *which* ink
the brush ran through and which way; the line itself is the ink's.

Speed along a path: the press of 起笔 (a dwell, then the brush gets going), slow
at turns (折), fast in long sweeps and in the threads (牵丝, thin ink), and a
short pen-up pause between movements while the brush travels in the air.

Arrival: each sample of a path stamps its brush disc (the local half-width of
the ink it runs through) with its time; the earliest pass wins where strokes
cross. Ink the discs miss (a stroke's flanks where it swells, tails, 飞白
bristle threads) is reached through the ink from the nearest stamped pixel at
the brush's speed, so the front keeps moving into it rather than popping.

Outputs (assets/calligraphy/t09/): arrival/NN_字.png (16-bit, density map's
size and registration, 0..65534 = 0..1 of the glyph's duration, 65535 = no
ink), paths/NN_字.json, index.json. Review sheets → out/calli/review/.
"""
from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass, field

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.graph import MCP_Geometric
from skimage.morphology import skeletonize

from common import OUT, SCALE, STROKES, T09, density, items, stem


# ---- the brush's pace (seconds; lengths in scan px, the density map is SCALE× that) ----
V_BASE = 700.0  # scan px / s in an unhurried stretch of stroke (rescaled per glyph below)
PRESS = 0.040  # 起笔: the dwell of the press before the brush moves
SETTLE = 0.025  # 收笔 on a heavy (blunt) end: the brush stops and lifts
PAUSE = 0.060  # pen-up between movements …
V_AIR = 1400.0  # … plus the travel through the air
DUR_MEDIAN = 0.50  # a glyph's natural duration: median over the poem, s
DUR_MIN, DUR_MAX = 0.30, 0.75
INK_EPS = 2.5 / 255  # density above this counts as ink (the antialiased fringe included)

NEVER = 65535


@dataclass
class Stroke:
    label: str
    pts: list[tuple[float, float, bool]]  # x%, y%, snap?
    air: list[str]  # per segment: 'route' along the ink, 'line' straight but inked, 'air' straight with the brush up
    link: bool = False  # '+': 意连 — joined to the last movement in one gesture, a shorter pause
    speed: float = 1.0


@dataclass
class GlyphSpec:
    key: str
    strokes: list[Stroke] = field(default_factory=list)
    dur: float | None = None
    note: str = ""


def parse(path) -> dict[str, GlyphSpec]:
    """strokes.txt: a glyph is `NN_字` (or `NN_p1`) on its own line, then one line per brush movement:
    `  label  x,y  x,y ~ x,y - x,y …  [*1.3]`; `~` = straight through the air (the brush lifted: a gap), `-` =
    straight on the paper (a broad stroke the medial axis would wander in), a point with `!` is
    taken as given (not snapped to the skeleton), a label starting with `+` joins its movement to the last
    (意连: a shorter pause), `*k` scales its speed. `@dur 0.6` fixes the glyph's duration. `#` comments."""
    specs: dict[str, GlyphSpec] = {}
    cur: GlyphSpec | None = None
    for raw in path.read_text().splitlines():
        line = raw.split("#", 1)[0].rstrip()
        if not line.strip():
            continue
        if not line[0].isspace():
            k = line.split()[0]
            cur = specs.setdefault(k, GlyphSpec(k))
            continue
        assert cur is not None, raw
        toks = line.split()
        if toks[0] == "@dur":
            cur.dur = float(toks[1])
            continue
        label, rest = toks[0], toks[1:]
        st = Stroke(label=label.lstrip("+"), pts=[], air=[], link=label.startswith("+"))
        pend_air = "route"
        for t in rest:
            if t in ("~", "-"):
                pend_air = "air" if t == "~" else "line"
                continue
            if t.startswith("*"):
                st.speed = float(t[1:])
                continue
            m = re.fullmatch(r"(-?[\d.]+),(-?[\d.]+)(!?)", t)
            assert m, f"{cur.key}: bad token {t!r}"
            if st.pts:
                st.air.append(pend_air)
            pend_air = "route"
            st.pts.append((float(m[1]), float(m[2]), m[3] != "!"))
        assert len(st.pts) >= 2, f"{cur.key} {label}: a stroke needs two points"
        cur.strokes.append(st)
    return specs


# ---- geometry ----


def route_cost(d: np.ndarray, dt: np.ndarray) -> np.ndarray:
    """cheap on the spine of a stroke, dearer toward its edges, dear on paper"""
    ink = d > 0.15
    c = np.where(ink, 1.0 + 24.0 / (1.0 + dt) ** 1.3, 40.0)
    return c.astype(np.float64)


def snap(p, skel_pts, r):
    if len(skel_pts) == 0:
        return p
    dd = np.hypot(skel_pts[:, 0] - p[0], skel_pts[:, 1] - p[1])
    i = int(np.argmin(dd))
    return tuple(skel_pts[i]) if dd[i] <= r else p


def resample(P: np.ndarray, step: float) -> np.ndarray:
    seg = np.hypot(*np.diff(P, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    if s[-1] < 1e-6:
        return P[:1].copy()
    n = max(2, int(np.ceil(s[-1] / step)) + 1)
    u = np.linspace(0, s[-1], n)
    return np.stack([np.interp(u, s, P[:, 0]), np.interp(u, s, P[:, 1])], 1)


def smooth_path(P: np.ndarray, sigma: float) -> np.ndarray:
    if len(P) < 5:
        return P
    Q = ndi.gaussian_filter1d(P, sigma, axis=0, mode="nearest")
    # keep the ends where they were: the start and the tip are the ink's
    w = np.minimum(np.arange(len(P)), np.arange(len(P))[::-1]) / (2 * sigma)
    w = np.clip(w, 0, 1)[:, None]
    return P * (1 - w) + Q * w


def build_path(st: Stroke, d, dt, cost, skel_pts, mcp_cache) -> tuple[np.ndarray, np.ndarray]:
    """the stroke's polyline (density px) and per vertex whether it is an air/gap segment"""
    H, W = d.shape
    P = []
    for x, y, sn in st.pts:
        p = (x / 100 * (W - 1), y / 100 * (H - 1))
        if sn:
            p = snap(p, skel_pts, 6 * SCALE)
        P.append(p)
    out = [np.array([P[0]], float)]
    airf = [np.array([False])]
    for i in range(len(P) - 1):
        a, b = P[i], P[i + 1]
        if st.air[i] != "route":
            seg = resample(np.array([a, b], float), 1.0)[1:]
            out.append(seg)
            airf.append(np.full(len(seg), st.air[i] == "air"))
            continue
        ai = (int(round(a[1])), int(round(a[0])))
        bi = (int(round(b[1])), int(round(b[0])))
        ai = (min(max(ai[0], 0), H - 1), min(max(ai[1], 0), W - 1))
        bi = (min(max(bi[0], 0), H - 1), min(max(bi[1], 0), W - 1))
        m = MCP_Geometric(cost, fully_connected=True)
        m.find_costs([ai], [bi])
        tr = np.array(m.traceback(bi), float)[:, ::-1]  # → x, y
        tr = tr[1:] if len(tr) > 1 else tr
        out.append(tr)
        airf.append(np.zeros(len(tr), bool))
    poly = np.concatenate(out)
    air = np.concatenate(airf)
    return poly, air


@dataclass
class Path:
    xy: np.ndarray  # n×2 density px
    r: np.ndarray  # brush half-width, density px
    t: np.ndarray  # seconds from the glyph's first touch
    air: np.ndarray
    label: str


def pace(poly, air, dt, d, speed, t0):
    """resampled path, half-width, time, air flags, and the settle after its end (s)"""
    sig = 1.2 * SCALE
    P = smooth_path(poly, sig)
    # carry the air flags over by arc position
    s0 = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    P2 = resample(P, 0.5 * SCALE)
    s1 = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P2, axis=0).T))])
    s1 *= s0[-1] / max(s1[-1], 1e-6)
    air2 = np.interp(s1, s0, air.astype(float)) > 0.5
    xi = np.clip(np.round(P2[:, 0]).astype(int), 0, d.shape[1] - 1)
    yi = np.clip(np.round(P2[:, 1]).astype(int), 0, d.shape[0] - 1)
    r = dt[yi, xi].astype(float)
    # where strokes overlap into a solid blob the distance to paper overstates the brush: keep it to the width the
    # stroke has around there (a running median) and to well within the stroke's own typical width
    r = np.minimum(r, ndi.median_filter(r, size=31, mode="nearest") * 1.15)
    if (~air2).any():
        r = np.minimum(r, 1.25 * np.median(r[~air2]))
    r = ndi.gaussian_filter1d(r, 2.0, mode="nearest")
    r = np.where(air2, 0.0, r)
    n = len(P2)
    if n < 2:
        return P2, np.maximum(r, 1.5 * SCALE), np.array([t0]), air2, 0.0
    ds = np.hypot(*np.diff(P2, axis=0).T) / SCALE  # scan px
    s = np.concatenate([[0], np.cumsum(ds)])
    L = s[-1]
    rs = r / SCALE
    rmed = max(np.median(rs[~air2]) if (~air2).any() else 2.0, 1.0)
    # heading change over ±w scan px → how sharp the turn is here
    ang = np.unwrap(np.arctan2(np.gradient(P2[:, 1]), np.gradient(P2[:, 0])))
    w = max(1, int(round(2.5 / 0.5)))
    turn = np.abs(np.concatenate([ang[w:], np.repeat(ang[-1], w)]) - np.concatenate([np.repeat(ang[0], w), ang[:-w]]))
    turn = ndi.gaussian_filter1d(turn, 2.0, mode="nearest")
    f_turn = 1.0 / (1.0 + 1.3 * np.clip(turn - 0.25, 0, None))
    # thin ink and threads go fast; the swollen press slow
    thin = np.clip(rs / rmed, 0.25, 2.0)
    f_thin = np.clip(1.6 - 0.6 * thin, 0.6, 1.5)
    f_thin = np.where(air2, 2.0, f_thin)
    # the brush gets going over the first few widths
    f_in = 0.3 + 0.7 * np.clip(s / max(3.0 * rmed, 1e-3), 0, 1) ** 0.8
    # and eases into a blunt end, flies off a tapered one
    end_heavy = rs[-1] > 0.75 * rmed
    se = L - s
    f_out = np.where(end_heavy, 0.55 + 0.45 * np.clip(se / max(2.5 * rmed, 1e-3), 0, 1), 1.0)
    v = V_BASE * speed * f_turn * f_thin * f_in * f_out
    vm = 0.5 * (v[1:] + v[:-1])
    t = t0 + PRESS + np.concatenate([[0], np.cumsum(ds / vm)])
    t[0] = t0  # the first touch
    if end_heavy:
        t_end_extra = SETTLE
    else:
        t_end_extra = 0.0
    return P2, r, t, air2, t_end_extra


def stamp(shape, paths: list[Path], ink: np.ndarray) -> np.ndarray:
    """earliest time any brush disc covered each pixel; inf elsewhere"""
    H, W = shape
    A = np.full(shape, np.inf)
    yy, xx = np.mgrid[0:H, 0:W]
    for p in paths:
        for i, ((x, y), r, t, a) in enumerate(zip(p.xy, p.r, p.t, p.air)):
            R = (max(r, 1.5 * SCALE) * 1.05 + 0.5 * SCALE) if not a else 1.0 * SCALE
            x0, x1 = int(max(0, x - R - 1)), int(min(W, x + R + 2))
            y0, y1 = int(max(0, y - R - 1)), int(min(H, y + R + 2))
            if x0 >= x1 or y0 >= y1:
                continue
            sub = A[y0:y1, x0:x1]
            dd = (xx[y0:y1, x0:x1] - x) ** 2 + (yy[y0:y1, x0:x1] - y) ** 2
            m = (dd <= R * R) & ink[y0:y1, x0:x1]
            # 起笔: the press spreads out from where the tip lands over the dwell, not a disc all at once
            tt = t + PRESS * np.sqrt(dd) / R if i == 0 else t
            np.minimum(sub, np.where(m, tt, np.inf), out=sub)
    return A


def spread(A: np.ndarray, region: np.ndarray, v_px: float) -> np.ndarray:
    """carry arrival through `region` from the nearest stamped pixel (nearest through the ink, not earliest: a fringe
    belongs to the stroke it borders), t growing with the distance at v_px (px/s)"""
    import heapq
    A = A.copy()
    H, W = A.shape
    D = np.full(A.shape, np.inf)
    nb = [(-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0),
          (-1, -1, 1.4142), (-1, 1, 1.4142), (1, -1, 1.4142), (1, 1, 1.4142)]
    fin = np.isfinite(A)
    grow = ndi.binary_dilation(region, np.ones((3, 3), bool)) & fin
    ys, xs = np.nonzero(grow)
    hq = [(0.0, A[y, x], y, x) for y, x in zip(ys, xs)]
    heapq.heapify(hq)
    for _, _, y, x in hq:
        D[y, x] = 0.0
    while hq:
        dist, t0, y, x = heapq.heappop(hq)
        if dist > D[y, x]:
            continue
        for dy, dx, w in nb:
            yy, xx = y + dy, x + dx
            if 0 <= yy < H and 0 <= xx < W and region[yy, xx]:
                dn = dist + w
                if dn < D[yy, xx]:
                    D[yy, xx] = dn
                    A[yy, xx] = t0 + dn / v_px
                    heapq.heappush(hq, (dn, t0, yy, xx))
    return A


def nearest_fill(A: np.ndarray) -> np.ndarray:
    fin = np.isfinite(A)
    if fin.all() or not fin.any():
        return A
    _, (iy, ix) = ndi.distance_transform_edt(~fin, return_indices=True)
    return A[iy, ix]


def write_glyph(it: dict, spec: GlyphSpec) -> dict:
    d = density(it)
    H, W = d.shape
    dt = ndi.distance_transform_edt(d > 0.3)
    cost = route_cost(d, dt)
    sk = skeletonize(d > 0.35)
    ys, xs = np.nonzero(sk)
    skel_pts = np.stack([xs, ys], 1).astype(float)

    paths: list[Path] = []
    t = 0.0
    last_end = None
    for st in spec.strokes:
        poly, air = build_path(st, d, dt, cost, skel_pts, None)
        if last_end is not None:
            gap = np.hypot(*(poly[0] - last_end)) / SCALE
            t += (0.5 if st.link else 1.0) * PAUSE + gap / V_AIR
        P, r, tt, a, extra = pace(poly, air, dt, d, st.speed, t)
        paths.append(Path(P, r, tt, a, st.label))
        t = tt[-1] + extra
        last_end = P[-1]
    raw = t

    ink = d > INK_EPS
    A = stamp((H, W), paths, ink)
    A = spread(A, ink & ~np.isfinite(A), V_BASE * 0.8 * SCALE)  # only into what no disc touched
    A = np.where(ink, nearest_fill(A), np.inf)  # stray specks no path reaches
    return dict(d=d, paths=paths, raw=raw, A=A, ink=ink)


def main() -> None:
    specs = parse(STROKES)
    sel = set(sys.argv[1:])
    its = [it for it in items() if stem(it) in specs and (not sel or stem(it) in sel)]
    missing = [stem(it) for it in items() if stem(it) not in specs]
    if missing:
        print("no strokes yet:", " ".join(missing))
    res = {}
    for it in its:
        r = write_glyph(it, specs[stem(it)])
        res[stem(it)] = (it, r)
        print(f"{stem(it)}  strokes {len(r['paths'])}  raw {r['raw']:.3f}s")

    # natural durations: the raw pace, scaled so the poem's median glyph takes DUR_MEDIAN
    raws = [r["raw"] for it, r in res.values() if it["kind"] == "glyph"]
    k = DUR_MEDIAN / float(np.median(raws)) if raws else 1.0
    if sel:  # a partial run keeps the scale of the last full one
        prev = T09 / "index.json"
        if prev.exists():
            k = json.loads(prev.read_text()).get("paceScale", k)

    (T09 / "arrival").mkdir(parents=True, exist_ok=True)
    (T09 / "paths").mkdir(parents=True, exist_ok=True)
    entries = {}
    for s, (it, r) in res.items():
        spec = specs[s]
        lo, hi = (DUR_MIN, DUR_MAX) if it["kind"] == "glyph" else (0.10, 0.22)  # a comma is a flick
        dur = spec.dur or float(np.clip(r["raw"] * k, lo, hi))
        T = r["raw"]
        A = r["A"]
        q = np.where(np.isfinite(A), np.clip(np.round(A / T * 65534), 0, 65534), NEVER).astype(np.uint16)
        Image.fromarray(q).save(T09 / "arrival" / f"{s}.png")
        pj = dict(
            id=it["id"], char=it["char"], size=[r["d"].shape[1], r["d"].shape[0]], scale=SCALE,
            cropBox=it["cropBox"], duration=round(dur, 4),
            strokes=[dict(label=p.label,
                          points=np.round(p.xy, 1).tolist(),
                          t=np.round(p.t / T, 5).tolist(),
                          r=np.round(p.r, 1).tolist(),
                          air=[int(a) for a in p.air]) for p in r["paths"]],
        )
        (T09 / "paths" / f"{s}.json").write_text(json.dumps(pj, ensure_ascii=False, separators=(",", ":")))
        entries[s] = dict(duration=round(dur, 4), strokes=len(r["paths"]))
        r["dur"] = dur
    write_index(entries, k)

    import review
    review.sheets({s: (it, r) for s, (it, r) in res.items()})
    import pack
    pack.main()


def write_index(entries: dict, k: float) -> None:
    """index.json: per item its duration and stroke count, and Mao's layout: column, where it sits on the column's
    axis and the advance to the next item down the column (scan px)."""
    prev = {}
    p = T09 / "index.json"
    if p.exists():
        prev = {g["stem"]: g for g in json.loads(p.read_text())["glyphs"]}
    its = items()
    # each column's axis: a line through its glyphs' centroids (x as a function of y)
    axis = {}
    for c in sorted({it["col"] for it in its}):
        g = [it for it in its if it["col"] == c and it["kind"] == "glyph"]
        y = np.array([it["centroid"][1] for it in g])
        x = np.array([it["centroid"][0] for it in g])
        axis[c] = np.polyfit(y, x, 1) if len(g) > 2 else np.array([0.0, x.mean()])
    out = []
    for i, it in enumerate(its):
        s = stem(it)
        e = entries.get(s) or {kk: prev[s][kk] for kk in ("duration", "strokes")} if (s in entries or s in prev) else None
        nxt = its[i + 1] if i + 1 < len(its) and its[i + 1]["col"] == it["col"] else None
        cx, cy = it["centroid"]
        bx, by, bw, bh = it["bbox"]
        out.append(dict(
            id=it["id"], n=it["n"], char=it["char"], kind=it["kind"], stem=s,
            arrival=f"arrival/{s}.png" if e else None, paths=f"paths/{s}.json" if e else None,
            density=f"../t01/{it['density']}",
            duration=e["duration"] if e else None, strokes=e["strokes"] if e else None,
            size=[it["cropBox"][2] * SCALE, it["cropBox"][3] * SCALE], cropBox=it["cropBox"], bbox=it["bbox"],
            centroid=[round(cx, 2), round(cy, 2)],
            col=it["col"],
            # the glyph's centre off its column's axis (+ = right), and down to the next item's top (scan px)
            axisDx=round(cx - float(np.polyval(axis[it["col"]], cy)), 2),
            advance=(nxt["bbox"][1] - by) if nxt else None,
        ))
    p.write_text(json.dumps(dict(
        units="scan px (T01's B/W source); density/arrival maps are scale× that",
        scale=SCALE, paceScale=k,
        columnAxis={str(c): [round(float(a), 5) for a in v] for c, v in axis.items()},
        glyphs=out), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
