// Headless check of the brush (B1): runs the scripted strokes (packages/engine/src/brush/scenarios.ts) and draws, per
// stroke, everything the tuft touched (its footprint swept over time) with the handle's path (red) and
// the tip's (blue), and side views of the tuft at four moments (in the plane of the tuft, paper at z = 0).
//
//   node --import ./tools/brush/register.mjs tools/brush/strokes.ts [--brush baiyun] [--only an,zhongfeng]
//        [--over '{"fall":4}'] [--press 1.2] [--dt 0.001] [--out out/brush/strokes.png]
//
// Prints per stroke: solver iterations (mean, max), time per step, the widest chord.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BRUSHES, Tuft, type BrushSpec } from '../../packages/engine/src/brush/brush.ts';
import { SCENARIOS } from '../../packages/engine/src/brush/scenarios.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i] ?? '');
const spec: BrushSpec = { ...BRUSHES[args.get('brush') ?? 'baiyun'], ...JSON.parse(args.get('over') ?? '{}') };
const only = args.get('only')?.split(',');
const pressScale = Number(args.get('press') ?? 1);
const dt = Number(args.get('dt') ?? 1e-3);
const out = args.get('out') ?? 'out/brush/strokes.png';
const list = SCENARIOS.filter((s) => !only || only.includes(s.id));

// one row per stroke: top view (x ∈ [−25, 95], y ∈ [−25, 25] mm at 7 px/mm) | four side views (50 × 45 mm at 4 px/mm)
const PX = 7, TW = 120 * PX, TH = 50 * PX, SPX = 4, PW = 50 * SPX, GAP = 16;
const W = TW + GAP + 4 * PW, H = list.length * (TH + GAP) + GAP;
const img = new Uint8Array(W * H * 3).fill(250);
function put(x: number, y: number, c: [number, number, number], a = 1) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  for (let k = 0; k < 3; k++) img[i + k] += (c[k] - img[i + k]) * a;
}
function line(x0: number, y0: number, x1: number, y1: number, c: [number, number, number], a = 1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c, a);
}
/** even-odd scanline fill of a polygon into a mask */
function fill(mask: Uint8Array, mw: number, mh: number, pts: [number, number][]) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of pts) [y0, y1] = [Math.min(y0, p[1]), Math.max(y1, p[1])];
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(mh - 1, Math.ceil(y1)); y++) {
    const yc = y + 0.5, xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[1] <= yc !== b[1] <= yc) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(mw - 1, Math.floor(xs[k + 1] - 0.5)); x++) mask[y * mw + x] = 1;
  }
}

list.forEach((sc, row) => {
  const oy = GAP + row * (TH + GAP);
  const pose = (t: number) => {
    const p = sc.pose(t, spec), z0 = sc.pose(0, spec).z;
    return { ...p, z: z0 - (z0 - p.z) * pressScale };
  };
  const tuft = new Tuft(spec, pose(0));
  const mask = new Uint8Array(TW * TH);
  const tx = (x: number) => (x + 25) * PX, ty = (y: number) => (y + 25) * PX;
  const hand: [number, number][] = [], tip: [number, number][] = [];
  const snaps: { u: number; z: number }[][] = [];
  const snapAt = [0.2, 0.45, 0.7, 0.95].map((f) => f * sc.T);
  let its = 0, itMax = 0, steps = 0, wMax = 0;
  const t0 = performance.now();
  for (let k = 1; k * dt <= sc.T + 1e-9; k++) {
    const t = k * dt, p = pose(t);
    tuft.step(p, dt);
    steps++;
    its += tuft.stats.iters;
    itMax = Math.max(itMax, tuft.stats.iters);
    const fp = tuft.footprint(3);
    for (let j = 0; j + 1 < fp.length; j++) {
      const a = fp[j], b = fp[j + 1];
      fill(mask, TW, TH, [[tx(a.a[0]), ty(a.a[1])], [tx(a.b[0]), ty(a.b[1])], [tx(b.b[0]), ty(b.b[1])], [tx(b.a[0]), ty(b.a[1])]]);
      wMax = Math.max(wMax, Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]));
    }
    hand.push([p.x, p.y]);
    const q = tuft.nodes[tuft.n];
    tip.push(q[2] < 0.3 ? [q[0], q[1]] : [NaN, NaN]);
    if (snaps.length < 4 && t >= snapAt[snaps.length] - 1e-9) {
      // the tuft in its own vertical plane: u along the root → tip direction on the sheet
      const r = tuft.nodes[0];
      let dx = q[0] - r[0], dy = q[1] - r[1];
      const h = Math.hypot(dx, dy) || 1;
      [dx, dy] = [dx / h, dy / h];
      snaps.push(tuft.nodes.map((n) => ({ u: (n[0] - r[0]) * dx + (n[1] - r[1]) * dy, z: n[2] })));
    }
  }
  const ms = (performance.now() - t0) / steps;
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) if (mask[y * TW + x]) put(x, oy + y, [25, 25, 30]);
  for (let x = 0; x < TW; x += PX * 10) line(x, oy, x, oy + TH - 1, [200, 200, 200], 0.5);
  for (let y = 0; y < TH; y += PX * 10) line(0, oy + y, TW - 1, oy + y, [200, 200, 200], 0.5);
  for (let i = 1; i < hand.length; i++) line(tx(hand[i - 1][0]), oy + ty(hand[i - 1][1]), tx(hand[i][0]), oy + ty(hand[i][1]), [220, 40, 40], 0.8);
  for (let i = 1; i < tip.length; i++) {
    const a = tip[i - 1], b = tip[i];
    if (Number.isFinite(a[0]) && Number.isFinite(b[0])) line(tx(a[0]), oy + ty(a[1]), tx(b[0]), oy + ty(b[1]), [40, 90, 230], 0.8);
  }
  snaps.forEach((sn, j) => {
    const ox = TW + GAP + j * PW;
    const sx = (u: number) => ox + (u + 8) * SPX, sz = (z: number) => oy + TH - 6 - (z + 1) * SPX * 0.95;
    line(ox, sz(0), ox + PW - 8, sz(0), [120, 120, 120]);
    for (let i = 0; i + 1 < sn.length; i++) line(sx(sn[i].u), sz(sn[i].z), sx(sn[i + 1].u), sz(sn[i + 1].z), [20, 20, 20]);
    line(sx(0), sz(sn[0].z), sx(0), sz(sn[0].z + 8), [160, 110, 60]);
  });
  console.log(`${(sc.id + ' ' + sc.label).padEnd(14)} iters ${(its / steps).toFixed(1)} (max ${itMax})  ${ms.toFixed(3)} ms/step  widest chord ${wMax.toFixed(2)} mm`);
});

function crc32(b: Uint8Array) {
  let c = ~0;
  for (let i = 0; i < b.length; i++) {
    c ^= b[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer);
  v.setUint32(0, data.length);
  b.set(new TextEncoder().encode(type), 4);
  b.set(data, 8);
  v.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length)));
  return b;
}
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) raw.set(img.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
v.setUint32(0, W);
v.setUint32(4, H);
ihdr[8] = 8;
ihdr[9] = 2;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]));
console.log(`wrote ${out} (${W}×${H})`);
