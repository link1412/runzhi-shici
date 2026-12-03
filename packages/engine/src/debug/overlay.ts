// Debug overlay (only with ?debug). Never rendered into exported frames: it is
// plain DOM on top of the canvas.
//
// Keys:  space play/pause · ←/→ ±1 frame · ⇧←/→ ±1 s · ⌥←/→ prev/next character
//        [ ] playback rate · Home/End · 1–9,0 jump to shot · G guides · H hide
//        S 4K still · C contact sheet · Q preview/final quality · L loop current shot

import type { AudioTrack } from '../core/audio';
import type { Transport } from '../core/transport';
import type { Film, Shot } from '../film/film';

export interface OverlayHooks {
  still: () => Promise<string>;
  contact: () => Promise<string>;
  toggleQuality: () => string;
  stats: () => { fps: number; ms: number; res: string; quality: string };
}

const CSS = `
#dbg { position: fixed; left: 0; right: 0; bottom: 0; height: 168px; background: rgba(14,14,16,.9);
  color: #d6d3cc; font: 12px/1.35 -apple-system, "PingFang SC", sans-serif; user-select: none; z-index: 10;
  border-top: 1px solid #2a2a2e; }
#dbg.hidden { display: none; }
#dbg .bar { height: 30px; display: flex; align-items: center; gap: 10px; padding: 0 10px; }
#dbg button { background: #232327; color: #d6d3cc; border: 1px solid #36363c; border-radius: 4px; padding: 2px 8px; font: inherit; cursor: pointer; }
#dbg button:hover { background: #2e2e34; }
#dbg .mono { font-family: ui-monospace, Menlo, monospace; }
#dbg .dim { color: #8a877f; }
#dbg input { background: #1b1b1e; color: #eee; border: 1px solid #36363c; border-radius: 4px; padding: 2px 6px; width: 90px; font: inherit; }
#dbg canvas { display: block; width: 100%; height: 138px; cursor: crosshair; }
#dbg-hud { position: fixed; left: 10px; top: 8px; color: #e8e2d4; font: 12px/1.4 ui-monospace, Menlo, monospace;
  text-shadow: 0 0 3px #000, 0 0 6px #000; pointer-events: none; z-index: 10; white-space: pre; }
#dbg-guides { position: fixed; pointer-events: none; z-index: 9; display: none; }
#dbg-guides.on { display: block; }
#dbg-toast { position: fixed; right: 12px; top: 10px; background: rgba(20,20,22,.92); color: #e8e2d4; padding: 6px 10px;
  border-radius: 6px; font: 12px/1.4 -apple-system, "PingFang SC", sans-serif; z-index: 11; max-width: 60vw; display: none; }
`;

const SHOT_COLORS = ['#5b6b7a', '#6f7d6a', '#7a6a5b', '#6a5b7a', '#5b7a76', '#7a5b66', '#71705a', '#5a6271'];

export class DebugOverlay {
  private root: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private hud: HTMLDivElement;
  private guides: HTMLDivElement;
  private toast: HTMLDivElement;
  private timeEl: HTMLSpanElement;
  private infoEl: HTMLSpanElement;
  private playBtn: HTMLButtonElement;
  private rateEl: HTMLSpanElement;
  private v0 = 0;
  private v1: number;
  private dragging = false;
  private toastTimer = 0;

  constructor(
    private film: Film,
    private transport: Transport,
    private audio: AudioTrack | null,
    private stage: HTMLCanvasElement,
    private hooks: OverlayHooks,
  ) {
    this.v1 = film.duration;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.root = document.createElement('div');
    this.root.id = 'dbg';
    this.root.innerHTML = `
      <div class="bar">
        <button data-a="play">▶</button>
        <span class="mono" data-r="time"></span>
        <span class="dim">速率</span><span class="mono" data-r="rate">1×</span>
        <input data-r="jump" placeholder="跳转 12.3 / 鞭" />
        <button data-a="still">4K 静帧</button>
        <button data-a="contact">联系表</button>
        <button data-a="quality">画质</button>
        <span style="flex:1"></span>
        <span class="mono dim" data-r="info"></span>
      </div>
      <canvas></canvas>`;
    document.body.appendChild(this.root);
    this.cv = this.root.querySelector('canvas')!;
    this.g = this.cv.getContext('2d')!;
    this.timeEl = this.root.querySelector('[data-r=time]')!;
    this.infoEl = this.root.querySelector('[data-r=info]')!;
    this.rateEl = this.root.querySelector('[data-r=rate]')!;
    this.playBtn = this.root.querySelector('[data-a=play]')!;

    this.hud = document.createElement('div');
    this.hud.id = 'dbg-hud';
    document.body.appendChild(this.hud);
    this.guides = document.createElement('div');
    this.guides.id = 'dbg-guides';
    document.body.appendChild(this.guides);
    this.toast = document.createElement('div');
    this.toast.id = 'dbg-toast';
    document.body.appendChild(this.toast);

    this.bind();
  }

  private bind() {
    const r = this.root;
    r.querySelector('[data-a=play]')!.addEventListener('click', () => this.transport.toggle());
    r.querySelector('[data-a=still]')!.addEventListener('click', () => this.runStill());
    r.querySelector('[data-a=contact]')!.addEventListener('click', () => this.runContact());
    r.querySelector('[data-a=quality]')!.addEventListener('click', () => this.say(`画质: ${this.hooks.toggleQuality()}`));
    const jump = r.querySelector<HTMLInputElement>('[data-r=jump]')!;
    jump.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter') return;
      const v = jump.value.trim();
      const n = Number(v);
      try {
        this.transport.seek(Number.isFinite(n) ? n : this.film.cues.t(v));
      } catch (err) {
        this.say(String(err));
      }
      jump.blur();
    });

    this.cv.addEventListener('mousedown', (e) => {
      this.dragging = true;
      this.seekToX(e.offsetX);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const rect = this.cv.getBoundingClientRect();
      this.seekToX(e.clientX - rect.left);
    });
    window.addEventListener('mouseup', () => (this.dragging = false));
    this.cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.cv.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const span = this.v1 - this.v0;
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const d = ((e.shiftKey ? e.deltaY : e.deltaX) / rect.width) * span;
          this.v0 += d;
          this.v1 += d;
        } else {
          const k = Math.exp(e.deltaY * 0.002);
          const pivot = this.v0 + x * span;
          const ns = Math.min(this.film.duration * 1.2, Math.max(0.5, span * k));
          this.v0 = pivot - x * ns;
          this.v1 = this.v0 + ns;
        }
      },
      { passive: false },
    );

    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const T = this.transport;
      const fr = 1 / this.film.fps;
      const t = T.now();
      switch (e.key) {
        case ' ':
          e.preventDefault();
          T.toggle();
          break;
        case 'ArrowRight':
          T.pause();
          if (e.altKey) {
            const next = this.film.cues.chars.find((c) => c.start > t + 1e-4);
            if (next) T.seek(next.start);
          } else T.seek(t + (e.shiftKey ? 1 : fr));
          break;
        case 'ArrowLeft':
          T.pause();
          if (e.altKey) {
            const prev = [...this.film.cues.chars].reverse().find((c) => c.start < t - 1e-4);
            if (prev) T.seek(prev.start);
          } else T.seek(t - (e.shiftKey ? 1 : fr));
          break;
        case 'Home':
          T.seek(0);
          break;
        case 'End':
          T.seek(this.film.duration);
          break;
        case '[':
          T.setRate(Math.max(0.125, T.rate / 2));
          break;
        case ']':
          T.setRate(Math.min(2, T.rate * 2));
          break;
        case 'g':
        case 'G':
          this.guides.classList.toggle('on');
          break;
        case 'h':
        case 'H':
          this.root.classList.toggle('hidden');
          this.hud.style.display = this.root.classList.contains('hidden') ? 'none' : '';
          break;
        case 's':
        case 'S':
          this.runStill();
          break;
        case 'c':
        case 'C':
          this.runContact();
          break;
        case 'q':
        case 'Q':
          this.say(`画质: ${this.hooks.toggleQuality()}`);
          break;
        case 'l':
        case 'L': {
          if (T.loop) {
            T.loop = null;
            this.say('循环: 关');
          } else {
            const s = this.film.shotAt(t);
            if (s) {
              T.loop = [s.from, s.to];
              this.say(`循环: ${s.label}`);
            }
          }
          break;
        }
        default:
          if (/^[0-9]$/.test(e.key)) {
            const i = e.key === '0' ? 9 : Number(e.key) - 1;
            const s = this.film.shots[i];
            if (s) T.seek(s.from);
          }
      }
    });
  }

  private async runStill() {
    this.say('渲染 4K 静帧…');
    try {
      this.say(`已保存 ${await this.hooks.still()}`);
    } catch (e) {
      this.say(`失败: ${e}`);
    }
  }

  private async runContact() {
    this.say('渲染联系表…');
    try {
      this.say(`已保存 ${await this.hooks.contact()}`);
    } catch (e) {
      this.say(`失败: ${e}`);
    }
  }

  say(msg: string) {
    this.toast.textContent = msg;
    this.toast.style.display = 'block';
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.style.display = 'none'), 4000);
  }

  private seekToX(x: number) {
    const w = this.cv.clientWidth;
    this.transport.seek(this.v0 + (x / w) * (this.v1 - this.v0));
  }

  /** Call once per animation frame. */
  update(t: number) {
    const T = this.transport;
    const fps = this.film.fps;
    const shot = this.film.shotAt(t);
    const ch = this.film.cues.speaking(t);
    const st = this.hooks.stats();
    this.playBtn.textContent = T.playing ? '❚❚' : '▶';
    this.rateEl.textContent = `${T.rate}×`;
    this.timeEl.textContent = `${t.toFixed(3)}s  帧 ${Math.floor(t * fps + 1e-6)}`;
    this.infoEl.textContent = `${st.res} ${st.quality} · ${st.fps.toFixed(0)} fps · ${st.ms.toFixed(1)} ms`;
    const audioT = t - this.film.audioStart;
    this.hud.textContent =
      `${shot ? shot.label : '—'}   ${ch ? `「${ch.ch}」` : ''}\n` +
      `音频 ${audioT >= 0 ? audioT.toFixed(2) : '—'}s` +
      (T.loop ? '   循环' : '');
    this.layoutGuides();
    this.draw(t, shot);
  }

  private layoutGuides() {
    const r = this.stage.getBoundingClientRect();
    const g = this.guides;
    Object.assign(g.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    if (!g.dataset.built) {
      g.dataset.built = '1';
      g.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 160 90" preserveAspectRatio="none" style="position:absolute;inset:0">
        <g stroke="rgba(255,80,80,.45)" stroke-width=".15" fill="none">
          <line x1="53.33" y1="0" x2="53.33" y2="90"/><line x1="106.67" y1="0" x2="106.67" y2="90"/>
          <line x1="0" y1="30" x2="160" y2="30"/><line x1="0" y1="60" x2="160" y2="60"/>
          <rect x="8" y="4.5" width="144" height="81" stroke="rgba(80,200,255,.45)"/>
          <line x1="78" y1="45" x2="82" y2="45"/><line x1="80" y1="43" x2="80" y2="47"/>
        </g></svg>`;
    }
  }

  private draw(t: number, cur: Shot | null) {
    const cv = this.cv, g = this.g;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const v0 = this.v0, v1 = this.v1;
    const X = (s: number) => ((s - v0) / (v1 - v0)) * W;

    // ruler
    g.fillStyle = '#18181b';
    g.fillRect(0, 0, W, 16);
    const span = v1 - v0;
    const step = span > 60 ? 5 : span > 20 ? 1 : span > 6 ? 0.5 : 0.1;
    g.strokeStyle = '#3a3a40';
    g.fillStyle = '#8a877f';
    g.font = '10px ui-monospace, Menlo, monospace';
    for (let s = Math.ceil(v0 / step) * step; s <= v1; s += step) {
      const x = X(s);
      const major = Math.abs(s / (step * 5) - Math.round(s / (step * 5))) < 1e-6;
      g.beginPath();
      g.moveTo(x + 0.5, major ? 4 : 10);
      g.lineTo(x + 0.5, 16);
      g.stroke();
      if (major) g.fillText(`${s.toFixed(step < 1 ? 1 : 0)}`, x + 3, 11);
    }

    // shots
    const shotY = 18, shotH = 22;
    this.film.shots.forEach((s, i) => {
      const x0 = X(s.from), x1 = X(s.to);
      if (x1 < 0 || x0 > W) return;
      g.fillStyle = SHOT_COLORS[i % SHOT_COLORS.length];
      g.globalAlpha = s === cur ? 1 : 0.62;
      g.fillRect(x0, shotY, Math.max(1, x1 - x0 - 1), shotH);
      g.globalAlpha = 1;
      g.fillStyle = '#f2efe8';
      g.font = '11px -apple-system, "PingFang SC", sans-serif';
      g.save();
      g.beginPath();
      g.rect(x0, shotY, Math.max(0, x1 - x0 - 2), shotH);
      g.clip();
      g.fillText(`${i + 1} ${s.label}`, x0 + 4, shotY + 15);
      g.restore();
    });

    // characters
    const chY = 44, chH = 30;
    g.font = '15px "Songti SC", "PingFang SC", serif';
    for (const c of this.film.cues.chars) {
      const x0 = X(c.start), x1 = X(c.end);
      if (x1 < 0 || x0 > W) continue;
      const active = t >= c.start && t < c.end;
      g.fillStyle = active ? 'rgba(232,90,60,.55)' : c.line < 5 ? 'rgba(120,150,170,.28)' : 'rgba(170,140,110,.28)';
      g.fillRect(x0, chY, Math.max(1, x1 - x0), chH);
      g.fillStyle = (c.conf ?? 1) < 0.5 ? '#f0a070' : '#f2efe8';
      if (x1 - x0 > 9 || span < 40) g.fillText(c.ch, x0 + 1, chY + 21);
      g.fillStyle = '#e85a3c';
      g.fillRect(x0, chY, 1, chH);
    }

    // waveform
    const wy = 78, wh = H - wy - 2;
    g.fillStyle = '#141416';
    g.fillRect(0, wy, W, wh);
    if (this.audio) {
      const dur = this.audio.duration;
      const peaks = this.audio.peaks(4096);
      const n = peaks.length / 2;
      g.fillStyle = '#5e6a72';
      const mid = wy + wh / 2;
      for (let x = 0; x < W; x++) {
        const s = v0 + (x / W) * span - this.film.audioStart;
        if (s < 0 || s > dur) continue;
        const i = Math.min(n - 1, Math.floor((s / dur) * n));
        const lo = peaks[i * 2], hi = peaks[i * 2 + 1];
        g.fillRect(x, mid - hi * wh * 0.5, 1, Math.max(1, (hi - lo) * wh * 0.5));
      }
    }
    // loop region
    if (this.transport.loop) {
      const [a, b] = this.transport.loop;
      g.fillStyle = 'rgba(90,160,255,.12)';
      g.fillRect(X(a), 16, X(b) - X(a), H - 16);
    }
    // playhead
    const px = X(t);
    g.fillStyle = '#ff4433';
    g.fillRect(px - 0.5, 0, 1.5, H);
  }
}
