// Scripted hands for the brush lab and its headless checks (films/busuanzi-yongmei/docs/brush/DESIGN.md §11, B1): how the
// handle moves through one stroke of each basic kind. Times in s, lengths in mm; the stroke runs along +x
// unless it says otherwise. Each starts with the tip half a millimetre above the paper.

import type { BrushSpec, HandlePose } from './brush';

export interface Scenario {
  id: string;
  /** label and one line on what it shows */
  label: string;
  caption: string;
  /** how long the hand moves, s */
  T: number;
  pose: (t: number, spec: BrushSpec) => HandlePose;
}

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** handle height at which the straight tuft's tip just reaches the paper */
const touch = (spec: BrushSpec, alt: number) => spec.length * Math.cos(alt);

export const SCENARIOS: Scenario[] = [
  {
    id: 'an', label: '按', caption: '斜握下按再提起:笔尖先着纸,笔肚随按压铺开', T: 1.0,
    pose: (t, sp) => {
      const alt = 0.3, d = t < 0.4 ? 8 * ease(t / 0.4) : t < 0.6 ? 8 : 8 * (1 - ease((t - 0.6) / 0.4));
      return { x: 0, y: 0, z: touch(sp, alt) + 0.5 - d, alt, azim: Math.PI, twist: 0 };
    },
  },
  {
    id: 'zhongfeng', label: '中锋', caption: '笔杆前倾,笔锋拖在笔画正中:匀压横画,轻起轻收', T: 1.3,
    pose: (t, sp) => {
      const alt = 0.35, press = t < 0.25 ? 6 * ease(t / 0.25) : t < 0.95 ? 6 : 6 * (1 - ease((t - 0.95) / 0.35));
      const x = t < 0.2 ? 0 : 70 * ease((t - 0.2) / 1.05);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - press, alt, azim: 0, twist: 0 };
    },
  },
  {
    id: 'tian', label: '提按', caption: '行笔中两次按下又提起:笔画随之粗细', T: 1.4,
    pose: (t, sp) => {
      const alt = 0.35, base = t < 0.2 ? 3 * ease(t / 0.2) : 3;
      const mod = t < 0.2 ? 0 : 4 * Math.pow(Math.sin(Math.PI * Math.min(1, (t - 0.2) / 1.0) * 2), 2);
      const lift = t > 1.2 ? ease((t - 1.2) / 0.2) : 0;
      const x = t < 0.15 ? 0 : 75 * ease((t - 0.15) / 1.2);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - (base + mod) * (1 - lift), alt, azim: 0, twist: 0 };
    },
  },
  {
    id: 'zhuan', label: '转', caption: '向右再折向下,手腕姿势不变:笔锋自己绕过转角', T: 1.6,
    pose: (t, sp) => {
      const alt = 0.35, press = t < 0.2 ? 5 * ease(t / 0.2) : t < 1.35 ? 5 : 5 * (1 - ease((t - 1.35) / 0.25));
      // 40 mm right, a quarter circle of 10 mm, then down
      const s = (t < 0.15 ? 0 : ease((t - 0.15) / 1.4)) * 90;
      let x: number, y: number;
      if (s < 40) [x, y] = [s, 0];
      else if (s < 55.7) [x, y] = [40 + 10 * Math.sin((s - 40) / 10), 10 - 10 * Math.cos((s - 40) / 10)];
      else [x, y] = [50, 10 + (s - 55.7)];
      return { x, y, z: touch(sp, alt) + 0.5 - press, alt, azim: Math.PI / 4, twist: 0 };
    },
  },
  {
    id: 'cefeng', label: '侧锋', caption: '笔杆放倒,笔肚侧卧纸上横扫:宽笔,一边锋利一边毛', T: 1.2,
    pose: (t, sp) => {
      const alt = 1.15, press = t < 0.3 ? 4 * ease(t / 0.3) : t < 1.0 ? 4 : 4 * (1 - ease((t - 1.0) / 0.2));
      const x = t < 0.3 ? 0 : 55 * ease((t - 0.3) / 0.85);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - press, alt, azim: -Math.PI / 2, twist: 0 };
    },
  },
  {
    id: 'nifeng', label: '逆锋', caption: '笔尖朝前顶着纸推:毛被纸纹挡住,笔锋失稳', T: 1.1,
    pose: (t, sp) => {
      const alt = 0.45, press = t < 0.25 ? 5 * ease(t / 0.25) : 5;
      const x = t < 0.25 ? 0 : 45 * ease((t - 0.25) / 0.8);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - press, alt, azim: Math.PI, twist: 0 };
    },
  },
  {
    id: 'nianguan', label: '捻管', caption: '行笔时手指捻动笔管一周:笔锋随之翻转', T: 1.5,
    pose: (t, sp) => {
      const alt = 0.3, press = t < 0.25 ? 6 * ease(t / 0.25) : t < 1.2 ? 6 : 6 * (1 - ease((t - 1.2) / 0.3));
      const x = t < 0.2 ? 0 : 70 * ease((t - 0.2) / 1.2);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - press, alt, azim: 0, twist: t < 0.3 ? 0 : 2 * Math.PI * ease((t - 0.3) / 0.9) };
    },
  },
  {
    id: 'shuwei', label: '鼠尾', caption: '重按起笔,边走边提,出锋成尾', T: 1.3,
    pose: (t, sp) => {
      const alt = 0.4, press = t < 0.2 ? 8 * ease(t / 0.2) : 8 * (1 - ease((t - 0.2) / 1.05));
      const x = t < 0.15 ? 0 : 80 * ease((t - 0.15) / 1.1);
      return { x, y: 0, z: touch(sp, alt) + 0.5 - press, alt, azim: 0, twist: 0 };
    },
  },
  {
    id: 'dian', label: '点', caption: '笔杆直立点下即起', T: 0.6,
    pose: (t, sp) => {
      const d = t < 0.2 ? 5 * ease(t / 0.2) : t < 0.3 ? 5 : 5 * (1 - ease((t - 0.3) / 0.25));
      return { x: 0, y: 0, z: touch(sp, 0) + 0.5 - d, alt: 0, azim: 0, twist: 0 };
    },
  },
];
