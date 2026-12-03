import { Card, eyePath, REF, eyeOf, aimOn, K } from '../src/stage.ts';
const f = (b: any) => b && `x0 ${b.x0.toFixed(2)} y0 ${b.y0.toFixed(2)} w ${b.w.toFixed(2)} h ${b.h.toFixed(2)}`;
console.log('REF', REF);
const cliff = new Card(0), sky = new Card(-4000), fog = new Card(250);
const sheet = { x0: 0, y0: 0, w: 320, h: 180 };
console.log('cliff@REF', f(cliff.onScreen(REF, sheet)));
console.log('sky@REF', f(sky.onScreen(REF, sheet)));
console.log('fog@REF', f(fog.onScreen(REF, sheet)));
const nine: [number, number] = [150, 100];
const top = new Card(8, nine, [177 - 1.2, 151 + 3.1], 1 / 30);
console.log('top@REF', f(top.onScreen(REF, sheet)));
const lin = (x: number) => x;
const W = cliff.aim(160, 90, 180);
const foot = cliff.aim(162, 54, 100);
const lip = cliff.aim(160, 126, 100);
const plumA = top.aim(160, 90, 164);
const [px, py] = top.world(nine);
const path = eyePath(W, [
  { t0: 0, t1: 1, to: foot, ease: lin },
  { t0: 1, t1: 2, to: lip, ease: lin },
  { t0: 2, t1: 3, to: W, ease: lin },
  { t0: 3, t1: 4, to: plumA, target: { x: px, y: py }, ease: lin },
]);
for (const t of [0, 0.5, 1, 1.5, 2, 3, 3.5, 3.9, 4]) {
  const e = path(t);
  console.log(t, `eye ${e.x.toFixed(1)} ${e.y.toFixed(1)} ${e.z.toFixed(1)} fov ${(e.fov * 180 / Math.PI).toFixed(1)}`,
    '| cliff', f(cliff.onScreen(e, sheet)), 'mag', cliff.mag(e).toFixed(2),
    '| sky', f(sky.onScreen(e, sheet)), '| fog', f(fog.onScreen(e, sheet)), '| top', f(top.onScreen(e, sheet)));
}
