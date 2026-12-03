// Deterministic randomness. Everything random in the film is seeded, so a
// given film time always produces the same frame.

/** PCG32 (O'Neill), 64-bit state emulated with two 32-bit halves via BigInt-free math. */
export class Rng {
  private s: number;
  constructor(seed = 1) {
    this.s = hash32(seed >>> 0) || 0x9e3779b9;
  }
  /** Uniform u32. (xorshift32* — small, fast, good enough for content generation.) */
  u32(): number {
    let x = this.s;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.s = x;
    return Math.imul(x, 0x2545f491) >>> 0;
  }
  /** Uniform in [0, 1). */
  next(): number {
    return this.u32() / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(n: number) {
    return Math.floor(this.next() * n);
  }
  /** Standard normal (Box–Muller). */
  gauss(): number {
    const u = Math.max(1e-12, this.next());
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  pick<T>(a: readonly T[]): T {
    return a[this.int(a.length)];
  }
}

/** Integer hash (lowbias32 by Chris Wellons). */
export function hash32(x: number): number {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

export function hash01(...v: number[]): number {
  let h = 0x811c9dc5;
  for (const x of v) h = hash32(h ^ hash32(Math.floor(x * 1000003) | 0));
  return h / 4294967296;
}

/** Halton low-discrepancy sequence, used for sub-pixel jitter in offline renders. */
export function halton(i: number, base: number): number {
  let f = 1, r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}
