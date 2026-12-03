// Transport: the film's master clock.
//
// Real-time: film time follows the AudioContext clock (minus output latency so
// pictures line up with what is heard). Offline export: the exporter sets the
// time directly, frame by frame; audio is not played.

import type { AudioTrack } from './audio';

export class Transport {
  playing = false;
  rate = 1;
  loop: [number, number] | null = null;
  private anchorFilm = 0;
  private anchorCtx = 0;
  private source: AudioBufferSourceNode | null = null;
  private manual = 0;
  private listeners = new Set<(t: number) => void>();

  constructor(
    readonly audio: AudioTrack | null,
    /** Film time at which the audio track begins. */
    readonly audioStart: number,
    readonly duration: number,
  ) {}

  /** Current film time. */
  now(): number {
    if (!this.playing || !this.audio) return this.manual;
    const t = this.anchorFilm + (this.audio.ctx.currentTime - this.anchorCtx) * this.rate - this.audio.latency * this.rate;
    return Math.max(this.anchorFilm - 1e-6, t);
  }

  onSeek(fn: (t: number) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async play() {
    if (this.playing) return;
    if (this.audio && this.audio.ctx.state !== 'running') await this.audio.ctx.resume();
    this.playing = true;
    this.startAt(this.manual);
  }

  pause() {
    if (!this.playing) return;
    this.manual = this.now();
    this.playing = false;
    this.stopSource();
  }

  toggle() {
    return this.playing ? this.pause() : this.play();
  }

  seek(t: number) {
    t = Math.min(Math.max(0, t), this.duration);
    this.manual = t;
    if (this.playing) {
      this.stopSource();
      this.startAt(t);
    }
    for (const l of this.listeners) l(t);
  }

  setRate(r: number) {
    const t = this.now();
    this.rate = r;
    if (this.playing) {
      this.stopSource();
      this.startAt(t);
    } else this.manual = t;
  }

  /** Called once per animation frame: handles end-of-film and looping. */
  tick() {
    if (!this.playing) return;
    const t = this.now();
    if (this.loop && t >= this.loop[1]) this.seek(this.loop[0]);
    else if (t >= this.duration) {
      this.pause();
      this.manual = this.duration;
    }
  }

  private startAt(t: number) {
    const a = this.audio;
    if (!a) {
      this.playing = false;
      return;
    }
    const ctx = a.ctx;
    this.anchorCtx = ctx.currentTime;
    this.anchorFilm = t;
    const offset = t - this.audioStart;
    if (offset < a.duration) {
      const src = ctx.createBufferSource();
      src.buffer = a.buffer;
      src.playbackRate.value = this.rate;
      src.connect(a.gain);
      if (offset >= 0) src.start(ctx.currentTime, offset);
      else src.start(ctx.currentTime + -offset / this.rate, 0);
      this.source = src;
    }
  }

  private stopSource() {
    try {
      this.source?.stop();
    } catch {
      /* already stopped */
    }
    this.source?.disconnect();
    this.source = null;
  }
}
