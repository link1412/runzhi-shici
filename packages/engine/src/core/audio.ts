// Audio track loading and waveform peaks for the timeline UI.

export class AudioTrack {
  readonly ctx: AudioContext;
  readonly buffer: AudioBuffer;
  readonly gain: GainNode;
  private peakCache = new Map<number, Float32Array>();

  private constructor(ctx: AudioContext, buffer: AudioBuffer) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.gain = ctx.createGain();
    this.gain.connect(ctx.destination);
  }

  static async load(url: string): Promise<AudioTrack> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`音频加载失败 ${url}: ${res.status}`);
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    return new AudioTrack(ctx, buf);
  }

  get duration() {
    return this.buffer.duration;
  }

  /** Total output latency (seconds) between scheduling and hearing a sample. */
  get latency() {
    const c = this.ctx as AudioContext & { outputLatency?: number };
    return (c.baseLatency ?? 0) + (c.outputLatency ?? 0);
  }

  /** min/max pairs over `buckets` equal slices of the track (mono mix). */
  peaks(buckets: number): Float32Array {
    const cached = this.peakCache.get(buckets);
    if (cached) return cached;
    const out = new Float32Array(buckets * 2);
    const chans = Array.from({ length: this.buffer.numberOfChannels }, (_, i) => this.buffer.getChannelData(i));
    const n = this.buffer.length;
    for (let b = 0; b < buckets; b++) {
      const s0 = Math.floor((b / buckets) * n), s1 = Math.max(s0 + 1, Math.floor(((b + 1) / buckets) * n));
      let lo = 1, hi = -1;
      for (let s = s0; s < s1; s++) {
        let v = 0;
        for (const c of chans) v += c[s];
        v /= chans.length;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      out[b * 2] = lo;
      out[b * 2 + 1] = hi;
    }
    this.peakCache.set(buckets, out);
    return out;
  }
}
