"""Plots V3 (films/busuanzi-yongmei/docs/vision/DESIGN.md §4.5): the still life painted along the lab's night, from
tools/vision/check-sunrise.ts's JSON: light, percept chroma and the recipes (coats per pigment) against film time.

  node --import ./tools/brush/register.mjs tools/vision/check-sunrise.ts night.json
  python3 -I tools/vision/plot_unmix.py night.json
"""
import json
import os
import sys

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
plt.rcParams['font.family'] = ['Songti SC', 'sans-serif']
d = json.load(open(sys.argv[1]))
rows = d['rows']
t = np.array([r['t'] for r in rows])
PIG = ['墨', '花青', '赭石', '藤黄', '胭脂', '朱砂', '石青', '石绿', '蛤粉']
SW = ['#514c49', '#6c6e74', '#9a4d3f', '#f9da62', '#d4687b', '#b54e4a', '#334e70', '#42806e', '#d8d4cc']
MATS = [('petal', '红梅（胭脂 / 蛤粉）'), ('ice', '冰'), ('snow', '雪'), ('bark', '枝干（墨 / 赭石）'),
        ('flower', '腊梅（藤黄 / 蛤粉）'), ('rockBlue', '石青石'), ('rockGreen', '石绿石')]

fig, ax = plt.subplots(len(MATS) + 1, 1, figsize=(14, 3 + 1.9 * len(MATS)), sharex=True,
                       gridspec_kw={'height_ratios': [1.4] + [1] * len(MATS)})
a = ax[0]
a.semilogy(t, [r['lux'] for r in rows], color='k', label='照度 lx（水平面）')
a.set_ylabel('lx')
a2 = a.twinx()
a2.plot(t, [r['sunElev'] for r in rows], color='#c80', label='太阳高度 °')
a2.plot(t, [-20 + 30 * r['m'] for r in rows], color='#888', ls=':')
a2.set_ylim(-20, 12)
a2.set_ylabel('太阳高度 °（橙）· CIE 191 m（点，0–1 → −20–10）', fontsize=8)
a.set_title(f"实验室时间轴上的一夜：眼睛适应（压缩 {d['compression']}×）后的感知 → 反解为颜料（查表 + 4 步 LM）")
for x in (d['sunriseT'],):
    for b in ax:
        b.axvline(x, color='#c80', lw=0.8, ls='--')
for b in ax:
    b.axvline(d['readsAt'], color='#d4687b', lw=0.8, ls='--')
    b.axvline(d['lostAt'], color='#d4687b', lw=0.8, ls=':')
a.text(d['sunriseT'] + 0.2, 2e3, '日出（上缘）', color='#c80')
a.text(d['readsAt'] - 0.2, 2e-1, '红梅成胭脂 →', color='#d4687b', ha='right')
a.text(d['lostAt'] + 0.2, 2e-1, '← 红梅失去胭脂', color='#d4687b')
for k, (mid, zh) in enumerate(MATS):
    b = ax[k + 1]
    c = np.array([r['mats'][mid]['c'] for r in rows])
    b.stackplot(t, c.T, colors=SW, labels=PIG, lw=0)
    b.set_ylabel('遍')
    top = max(0.3, float(np.percentile(c.sum(1), 99)) * 1.1)
    b.set_ylim(0, top)
    b2 = b.twinx()
    lab = np.array([r['mats'][mid]['lab'] for r in rows])
    b2.plot(t, np.hypot(lab[:, 1], lab[:, 2]), color='#06c', lw=0.8)
    b2.plot(t, [r['mats'][mid]['dE'] for r in rows], color='#c00', lw=0.6, ls=':')
    b2.set_ylim(0, 70)
    b2.set_ylabel('C*（蓝）ΔE（红点）', fontsize=8)
    b.text(0.5, top * 0.8, zh, fontsize=11)
ax[1].legend(loc='upper left', ncol=9, fontsize=8, bbox_to_anchor=(0.0, 1.35))
ax[-1].set_xlabel('胶片时间 s（0 黄昏 · 10–34 月夜 · 42–46 蓝调 · 47.3 日出 · 60 清晨）')
ax[-1].set_xlim(0, t[-1])
fig.tight_layout()
out = os.path.join(ROOT, 'yongmei', 'vision', 'img', 'v3_night.png')
fig.savefig(out, dpi=110)
print(out)

# zoom on dawn
fig, ax = plt.subplots(1, 3, figsize=(15, 3.6))
sel = (t >= 41) & (t <= 49)
for b, (mid, zh) in zip(ax, [MATS[0], MATS[1], MATS[4]]):
    c = np.array([r['mats'][mid]['c'] for r in rows])[sel]
    b.stackplot(t[sel], c.T, colors=SW, labels=PIG, lw=0)
    b.axvline(d['sunriseT'], color='#c80', lw=0.8, ls='--')
    b.axvline(d['readsAt'], color='#d4687b', lw=0.8, ls='--')
    b.set_title(zh)
    b.set_xlabel('胶片时间 s')
ax[0].legend(loc='upper left', fontsize=8)
fig.suptitle('黎明放大：蓝调（42–46 s，冰为淡花青）→ 民用晨光压缩在日出前 1 s → 日出')
fig.tight_layout()
out2 = os.path.join(ROOT, 'yongmei', 'vision', 'img', 'v3_dawn.png')
fig.savefig(out2, dpi=110)
print(out2)
