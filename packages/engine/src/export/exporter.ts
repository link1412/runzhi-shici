// Offline, deterministic rendering: stills, contact sheets and video export.
//
// Each output frame is the average of `sub` sub-frames spread over the shutter
// interval, each with its own sub-pixel jitter (Halton 2,3): motion blur and
// anti-aliasing in one accumulation. Frames are read back as 10-bit RGB and
// POSTed to the dev server, which feeds ffmpeg.

import type { Gpu } from '../core/gpu';
import { halton } from '../core/rng';
import type { Film } from '../film/film';
import type { Renderer } from '../render/renderer';
import { QUALITY, type FrameInfo, type QualityName } from '../render/scene';

export interface RenderOpts {
  w: number;
  h: number;
  /** sub-frames per output frame; 'auto': as many as the film asks for at that time (Film.subAt) */
  sub?: number | 'auto';
  /** shutter as a fraction of the frame interval (0.5 = 180°); unset, the film's where a span has its own
   *  (Film.shutterAt), else 0.5 */
  shutter?: number;
  quality?: QualityName;
}

export interface StillOpts extends RenderOpts {
  t: number;
  name: string;
  preview?: number;
}

export interface VideoOpts extends RenderOpts {
  from: number;
  to: number;
  fps?: number;
  codec?: string;
  name: string;
  audio?: boolean;
  onProgress?: (done: number, total: number, msPerFrame: number) => void;
}

export interface ContactOpts {
  from: number;
  to: number;
  step: number;
  w: number;
  h: number;
  cols: number;
  name: string;
  quality?: QualityName;
}

async function post(url: string, body: BodyInit, type = 'application/octet-stream') {
  const r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': type } });
  const j = await r.json();
  if (!r.ok) throw new Error(`${url}: ${j.error ?? r.status}`);
  return j;
}

export class Exporter {
  private counter = 1 << 20;
  private targets = new Map<string, GPUTexture>();
  busy = false;

  constructor(
    private gpu: Gpu,
    private renderer: Renderer,
    private film: Film,
  ) {}

  private target(w: number, h: number, format: GPUTextureFormat) {
    const k = `${w}x${h}:${format}`;
    let t = this.targets.get(k);
    if (!t) {
      t = this.gpu.device.createTexture({
        size: [w, h],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        label: `export:${k}`,
      });
      this.targets.set(k, t);
    }
    return t;
  }

  private info(t: number, frameTime: number, o: RenderOpts, jitter: [number, number], fps: number, lens: [number, number] = [0, 0]): FrameInfo {
    return {
      t,
      frameTime,
      fps,
      width: o.w,
      height: o.h,
      jitter,
      lens,
      quality: QUALITY[o.quality ?? 'final'],
      film: this.film,
      counter: this.counter++,
    };
  }

  /** Render the frame at film time t into an output texture of `format`. */
  async renderFrame(t: number, o: RenderOpts, format: GPUTextureFormat, fps = this.film.fps, prepare: 'still' | 'first' | 'none' = 'still'): Promise<GPUTexture> {
    const d = this.gpu.device;
    const r = this.renderer;
    const out = this.target(o.w, o.h, format);
    const sub = o.sub === 'auto' ? this.film.subAt(t) : Math.max(1, Math.floor(o.sub ?? 1));
    const shutter = o.shutter ?? this.film.shutterAt(t) ?? 0.5;
    // (the scenes' long-to-simulate state, from a cache: before a still, or a video's first frame — after that each
    // frame's sims run on from the last)
    if (prepare !== 'none') await r.prepare(t, prepare === 'first' ? t + 1 / fps : undefined);
    const frameIndex = Math.round(t * fps);
    await r.settle(this.info(t, t, o, [0, 0], fps));
    if (sub === 1) {
      const enc = d.createCommandEncoder();
      const hdr = r.renderHDR(enc, this.info(t, t, o, [0, 0], fps));
      r.present(enc, hdr, out.createView(), format, frameIndex);
      d.queue.submit([enc.finish()]);
      r.pool.releaseAll();
    } else {
      for (let s = 0; s < sub; s++) {
        const ts = t + ((s + 0.5) / sub - 0.5) * (shutter / fps);
        const jitter: [number, number] = [halton(s + 1, 2) - 0.5, halton(s + 1, 3) - 0.5];
        // aperture: concentric-free polar map of Halton(5,7), uniform on the disk
        const lr = Math.sqrt(halton(s + 1, 5)), la = 2 * Math.PI * halton(s + 1, 7);
        const lens: [number, number] = [lr * Math.cos(la), lr * Math.sin(la)];
        const enc = d.createCommandEncoder();
        const hdr = r.renderHDR(enc, this.info(ts, t, o, jitter, fps, lens));
        r.accumulate(enc, hdr, s === 0);
        d.queue.submit([enc.finish()]);
        r.pool.releaseAll();
        if (s % 4 === 3) await d.queue.onSubmittedWorkDone();
      }
      const enc = d.createCommandEncoder();
      const avg = r.resolve(enc, o.w, o.h, sub);
      r.present(enc, avg, out.createView(), format, frameIndex);
      d.queue.submit([enc.finish()]);
      r.pool.releaseAll();
    }
    return out;
  }

  /** Copy a texture to CPU memory, tightly packed (4 bytes / pixel formats only). */
  async readback(tex: GPUTexture): Promise<Uint8Array<ArrayBuffer>> {
    const d = this.gpu.device;
    const w = tex.width, h = tex.height;
    const rowBytes = w * 4;
    const padded = Math.ceil(rowBytes / 256) * 256;
    const buf = d.createBuffer({ size: padded * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = d.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: padded }, [w, h]);
    d.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    const out = new Uint8Array(new ArrayBuffer(rowBytes * h));
    if (padded === rowBytes) out.set(src);
    else for (let y = 0; y < h; y++) out.set(src.subarray(y * padded, y * padded + rowBytes), y * rowBytes);
    buf.unmap();
    buf.destroy();
    return out;
  }

  async still(o: StillOpts): Promise<{ png: string; jpg: string }> {
    const tex = await this.renderFrame(o.t, o, 'rgb10a2unorm');
    const px = await this.readback(tex);
    const q = new URLSearchParams({ name: o.name, w: String(o.w), h: String(o.h), fmt: 'x2bgr10le', preview: String(o.preview ?? 1600) });
    return post(`/__film/still?${q}`, px);
  }

  async video(o: VideoOpts): Promise<string> {
    const fps = o.fps ?? this.film.fps;
    const f0 = Math.round(o.from * fps), f1 = Math.round(o.to * fps);
    const start = await post(
      '/__film/export/start',
      JSON.stringify({
        name: o.name, w: o.w, h: o.h, fps, codec: o.codec ?? 'h264', fmt: 'x2bgr10le',
        audio: o.audio === false ? undefined : this.film.audioUrl,
        audioOffset: this.film.audioStart - o.from,
      }),
      'application/json',
    );
    const id = start.id as string;
    const t0 = performance.now();
    let pending: Promise<unknown> = Promise.resolve();
    for (let f = f0; f < f1; f++) {
      const tex = await this.renderFrame(f / fps, o, 'rgb10a2unorm', fps, f === f0 ? 'first' : 'none');
      const px = await this.readback(tex);
      await pending; // keep at most one upload in flight
      pending = post(`/__film/export/frame?id=${id}`, px);
      o.onProgress?.(f - f0 + 1, f1 - f0, (performance.now() - t0) / (f - f0 + 1));
    }
    await pending;
    const end = await post(`/__film/export/end?id=${id}`, '');
    return end.path as string;
  }

  async contact(o: ContactOpts): Promise<string> {
    const times: number[] = [];
    for (let t = o.from; t < o.to + 1e-6; t += o.step) times.push(t);
    const rows = Math.ceil(times.length / o.cols);
    const labelH = 18;
    const cv = document.createElement('canvas');
    cv.width = o.cols * o.w;
    cv.height = rows * (o.h + labelH);
    const g = cv.getContext('2d')!;
    g.fillStyle = '#111';
    g.fillRect(0, 0, cv.width, cv.height);
    g.font = '12px "PingFang SC", sans-serif';
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      // (as a video's: a cached state on the first only, and only if it holds to the next cell — Scene.prepare)
      const tex = await this.renderFrame(t, { w: o.w, h: o.h, sub: 1, quality: o.quality ?? 'preview' }, 'rgba8unorm', this.film.fps, i === 0 ? 'first' : 'none');
      const px = await this.readback(tex);
      const x = (i % o.cols) * o.w, y = Math.floor(i / o.cols) * (o.h + labelH);
      g.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), o.w, o.h), x, y);
      const shot = this.film.shotAt(t);
      const ch = this.film.cues.speaking(t);
      g.fillStyle = '#9ab';
      g.fillText(`${t.toFixed(2)}s  ${shot?.label ?? ''}  ${ch?.ch ?? ''}`, x + 4, y + o.h + 13);
    }
    const blob: Blob = await new Promise((res) => cv.toBlob((b) => res(b!), 'image/png'));
    const r = await post(`/__film/png?name=${encodeURIComponent(o.name)}`, blob, 'image/png');
    return r.png as string;
  }
}
