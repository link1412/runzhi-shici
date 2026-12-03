"""Plots the V2 validation curves (films/busuanzi-yongmei/docs/vision/DESIGN.md §3.6) from tools/vision/eye-curves.ts's JSON.

  node --import ./tools/brush/register.mjs tools/vision/eye-curves.ts > eye.json
  python3 -I tools/vision/plot_eye.py eye.json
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
COL = {'petal': '#b0102a', 'rockBlue': '#2a4f80', 'rockGreen': '#2f8068', 'flower': '#d0a000', 'ice': '#6ab', 'snow': '#999', 'bark': '#5a3a30'}
ZH = {'petal': '红梅（胭脂/蛤粉）', 'rockBlue': '石青', 'rockGreen': '石绿', 'flower': '腊梅（藤黄）', 'ice': '冰', 'snow': '雪', 'bark': '枝干'}
lux = np.array(d['ladder']['lux'])
La = np.array([r['La'] for r in d['ladder']['d65']])


def C(lab):
    return np.hypot(lab[1], lab[2])


fig, ax = plt.subplots(2, 2, figsize=(14, 10))
# 1. lightness vs luminance: red darkens first
a = ax[0, 0]
for id in ('petal', 'rockBlue', 'rockGreen', 'flower', 'bark'):
    for src, ls in (('d65', '-'), ('moon', '--')):
        L = [r['lab'][id][0] for r in d['ladder'][src]]
        a.plot(La, L, ls, color=COL[id], label=ZH[id] if src == 'd65' else None)
m = np.array([r['m'] for r in d['ladder']['d65']])
a2 = a.twinx()
a2.plot(La, m, ':', color='#888')
a2.set_ylabel('CIE 191 m（虚点）', color='#888')
a2.set_ylim(0, 1.05)
a.set(xscale='log', xlabel='适应亮度 L_a（cd m⁻²，场景平均反射 0.5）', ylabel='知觉明度 L*（相对白）',
      title='明度随亮度：红先暗（Purkinje）。实线 D65，虚线 月光光谱')
for x, t in ((0.04, '满月'), (0.005, 'CIE191 下限'), (5, '上限')):
    a.axvline(x, color='#ccc', lw=0.8)
    a.text(x, 2, t, fontsize=8, color='#888')
a.legend(fontsize=8, loc='upper left')
a.set_ylim(0, 100)
# 2. chroma vs luminance
a = ax[0, 1]
for id in ('petal', 'rockBlue', 'rockGreen', 'flower', 'ice'):
    c0 = C(d['ladder']['d65'][-1]['lab'][id])
    a.plot(La, [C(r['lab'][id]) / c0 for r in d['ladder']['d65']], '-', color=COL[id], label=f'{ZH[id]}（日光 C*={c0:.0f}）')
a.plot(La, [r['chroma'] for r in d['ladder']['d65']], 'k:', label='适应增益 1/√(1+I₀/I)')
a.axvline(0.04, color='#ccc', lw=0.8)
a.set(xscale='log', xlabel='适应亮度 L_a（cd m⁻²）', ylabel='知觉彩度 / 日光彩度', title='彩度随亮度（D65 光谱缩放）', ylim=(0, 1.05))
a.legend(fontsize=8, loc='upper left')
# 3. the film's night, fully adapted
a = ax[1, 0]
clock = np.array([r['clock'] for r in d['night']])
for id in ('petal', 'rockBlue', 'flower', 'ice'):
    a.plot(clock, [C(r['lab'][id]) for r in d['night']], color=COL[id], label=f'{ZH[id]} C*')
    a.plot(clock, [r['lab'][id][0] for r in d['night']], '--', color=COL[id], lw=0.8)
a3 = a.twinx()
a3.plot(clock, [r['lux'] for r in d['night']], color='#888', lw=1)
a3.set(yscale='log', ylabel='水平照度 lx（灰）')
sun = np.array([r['sun'] for r in d['night']])
i0 = np.argmin(np.abs(sun))
a.axvline(clock[i0], color='#e90', lw=1)
a.text(clock[i0], 95, ' 日出', color='#e90')
a.set(xlabel='地方视太阳时（h，24 = 子夜）', ylabel='C*（实线）/ L*（虚线）', title='1961-12-22 庐山之夜：满月 → 曙暮光 → 日出（完全适应）', ylim=(0, 100))
a.legend(fontsize=8, loc='upper left')
# 4. dark adaptation
a = ax[1, 1]
t = np.array([r['t'] for r in d['dark']]) / 60
a.plot(t, [r['rodReady'] for r in d['dark']], color='#235', label='视杆就绪')
a.plot(t, [r['m'] for r in d['dark']], color='#888', label='CIE 191 m')
a.plot(t, [r['brightness'] * r['transient'] for r in d['dark']], color='#a80', label='眼睛面板亮度')
for id in ('petal', 'rockBlue'):
    a.plot(t, [r['lab'][id][0] / 100 for r in d['dark']], '--', color=COL[id], label=f'{ZH[id]} L*/100')
a.set(xlabel='眼时间（分钟；电影时间 = 眼时间 / 压缩比 60）', ylabel='', title='暗适应：日光 1 万 lx → 满月 0.25 lx', xlim=(0, 40), ylim=(0, 1.3))
a.legend(fontsize=8)
fig.tight_layout()
out = os.path.join(ROOT, 'yongmei', 'vision', 'img', 'v2_eye.png')
fig.savefig(out, dpi=100)
print('wrote', out)
# numbers for the doc
for r in d['night']:
    if abs(r['clock'] % 1) < 1e-6 or abs(r['sun']) < 0.3:
        print(f"clock {r['clock']:.2f} sun {r['sun']:6.1f} lux {r['lux']:.3g}", ' '.join(f"{k} L{v[0]:.0f} C{C(v):.1f}" for k, v in r['lab'].items()))
lt = d['light']
for r in lt[::10]:
    print(f"sunrise step t {r['t']:.2f}s  logCone {r['logCone']:.2f}  transient {r['transient']:.2f}  petal C {C(r['lab']['petal']):.1f}")
