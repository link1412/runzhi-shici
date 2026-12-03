// A 64-bit content hash — two 32-bit lanes, FNV-1a over each word's bytes and a murmur-style mix of the words (as
// the ink sim's InkSim.inputKey) — for naming what a computation follows from (the ink bakes, paint/frame/baked.ts).
// Not cryptographic.

export class Hash {
  private a = 0x811c9dc5;
  private b = 0x050c5d1f;

  word(x: number) {
    let a = this.a;
    a = Math.imul(a ^ (x & 0xff), 0x01000193);
    a = Math.imul(a ^ ((x >>> 8) & 0xff), 0x01000193);
    a = Math.imul(a ^ ((x >>> 16) & 0xff), 0x01000193);
    this.a = Math.imul(a ^ (x >>> 24), 0x01000193);
    const b = Math.imul(this.b ^ x, 0x5bd1e995);
    this.b = b ^ (b >>> 15);
    return this;
  }

  /** a typed array's bytes, by 32-bit words (and its tail byte by byte) */
  words(v: ArrayBufferView) {
    const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    const al = v.byteOffset % 4 === 0 ? bytes : bytes.slice();
    const n = al.byteLength >>> 2, u = new Uint32Array(al.buffer, al.byteOffset, n);
    this.word(al.byteLength);
    for (let i = 0; i < n; i++) this.word(u[i]);
    for (let i = 4 * n; i < al.byteLength; i++) this.word(al[i]);
    return this;
  }

  text(s: string) {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    return this;
  }

  hex() {
    return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0');
  }
}
