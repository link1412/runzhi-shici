// The studio: one page that plays, previews and exports any film of the repository (films/*), on the engine
// (packages/engine). Boot: GPU, alignment, audio, film, renderer, transport, debug/automation.
//
// URL params:
//   ?debug            timeline overlay and shortcuts (hidden in the final cut)
//   &t=12.3           start time (seconds) or a cue, e.g. &t=鞭
//   &res=1280         preview render width (16:9)
//   &q=final          start in final quality
//   ?automation       headless rendering API on window.film (used by tools/render.mjs)
//   &film=yongmei     which film (FILMS below; default: DEFAULT_FILM)
//   &lab=<name>       one of the film's labs (FilmDef.labs): a scene alone on a silent timeline, e.g. for 咏梅
//                     &lab=brush|brushink|plum|petal|frame|flights|shan|vision (films/busuanzi-yongmei/src/labs)
//   (each film reads its own params too: 咏梅's &animatic=painted|2d, &bake, &clean, …)

import { AudioTrack } from '@runzhi/engine/core/audio';
import { initGpu } from '@runzhi/engine/core/gpu';
import { Transport } from '@runzhi/engine/core/transport';
import { DebugOverlay } from '@runzhi/engine/debug/overlay';
import { Exporter } from '@runzhi/engine/export/exporter';
import { provisionalAlignment, type Alignment } from '@runzhi/engine/film/cues';
import { Renderer } from '@runzhi/engine/render/renderer';
import { QUALITY, type FrameInfo, type QualityName, type Scene } from '@runzhi/engine/render/scene';
import { buildLabFilm } from '@runzhi/engine/film/lab';
import type { Film, FilmDef } from '@runzhi/engine/film/film';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const AUTOMATION = params.has('automation');

function log(level: 'info' | 'warn' | 'error', msg: string) {
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(msg);
  if (DEBUG || AUTOMATION)
    fetch('/__film/log', { method: 'POST', body: JSON.stringify({ level, msg }), headers: { 'Content-Type': 'application/json' } }).catch(
      () => {},
    );
}
(globalThis as unknown as { __filmLog: (l: string, s: string) => void }).__filmLog = (l, s) =>
  log(l === 'error' ? 'error' : 'warn', s);

function fatal(msg: string) {
  log('error', msg);
  const el = document.getElementById('fatal')!;
  el.style.display = 'block';
  el.textContent += msg + '\n';
}
window.addEventListener('error', (e) => fatal(`${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => fatal(`unhandled: ${e.reason?.stack ?? e.reason}`));

// Every film of the repository, by its id (films/<dir>/package.json "runzhi".id), loaded on demand.
// A new film: add its package to apps/studio/package.json and a line here.
const FILMS: Record<string, () => Promise<FilmDef>> = {
  yongmei: () => import('@runzhi/busuanzi-yongmei').then((m) => m.YONGMEI),
};
const DEFAULT_FILM = 'yongmei';

async function loadAlignment(url: string): Promise<Alignment | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as Alignment;
  } catch {
    return null;
  }
}

async function boot() {
  const gpu = await initGpu((m) => fatal(m));
  log('info', `WebGPU: ${gpu.info} features=[${[...gpu.features].join(',')}]`);

  const filmId = params.get('film') ?? DEFAULT_FILM;
  if (!FILMS[filmId]) throw new Error(`unknown film ${filmId} (films: ${Object.keys(FILMS).join(', ')})`);
  const def = await FILMS[filmId]();
  document.title = def.title;

  const audio = await AudioTrack.load(def.audioUrl).catch((e) => {
    log('warn', `audio: ${e}`);
    return null;
  });
  const dur = audio?.duration ?? 30;
  const alignment = (await loadAlignment(def.alignmentUrl)) ?? provisionalAlignment(dur, 0.3, dur - 3, def.lines ?? ['']);
  if (alignment.version === 0) log('warn', 'using provisional alignment');

  const lab = params.get('lab');
  let film: Film;
  let labScene: Scene | null = null;
  if (lab) {
    const make = def.labs?.[lab];
    if (!make) throw new Error(`unknown lab ${lab} (${def.id}'s labs: ${Object.keys(def.labs ?? {}).join(', ') || 'none'})`);
    const { scene, shots } = await make(alignment, params);
    labScene = scene;
    film = buildLabFilm(alignment, scene, shots);
  } else {
    film = def.build(alignment);
  }
  const renderer = new Renderer(gpu, film);
  await renderer.init();
  const transport = new Transport(audio, film.audioStart, film.duration);
  const exporter = new Exporter(gpu, renderer, film);

  // ---- canvas & preview resolution (always 16:9)
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ctx = canvas.getContext('webgpu')!;
  ctx.configure({ device: gpu.device, format: gpu.canvasFormat, alphaMode: 'opaque' });
  let quality: QualityName = params.get('q') === 'final' ? 'final' : 'preview';
  const resW = Number(params.get('res') ?? (DEBUG ? 1280 : Math.min(1920, Math.round(innerWidth * devicePixelRatio))));
  let W = Math.round(resW / 2) * 2, H = Math.round((W * 9) / 16 / 2) * 2;
  canvas.width = W;
  canvas.height = H;
  const fit = () => {
    const avail = { w: innerWidth, h: innerHeight - (DEBUG ? 168 : 0) };
    const s = Math.min(avail.w / 16, avail.h / 9);
    canvas.style.width = `${Math.floor(s * 16)}px`;
    canvas.style.height = `${Math.floor(s * 9)}px`;
    (canvas.parentElement as HTMLElement).style.bottom = DEBUG ? '168px' : '0';
  };
  fit();
  addEventListener('resize', fit);

  // ---- start time
  const startParam = params.get('t') ?? (DEBUG ? sessionStorage.getItem('film.t') : null);
  if (startParam) {
    const n = Number(startParam);
    transport.seek(Number.isFinite(n) ? n : film.cues.t(startParam));
  }

  // ---- stats
  let fps = 0, ms = 0, lastFrame = performance.now(), counter = 0;
  const stats = () => ({ fps, ms, res: `${W}×${H}`, quality: quality === 'final' ? '成片' : '预览' });

  let overlay: DebugOverlay | null = null;
  if (DEBUG) {
    overlay = new DebugOverlay(film, transport, audio, canvas, {
      still: async () => {
        const t = transport.now();
        const r = await exporter.still({ t, w: 3840, h: 2160, sub: 16, name: `still_${t.toFixed(3)}` });
        return r.png;
      },
      contact: () => exporter.contact({ from: 0, to: film.duration, step: 0.5, w: 320, h: 180, cols: 8, name: 'contact/contact' }),
      toggleQuality: () => {
        quality = quality === 'final' ? 'preview' : 'final';
        return quality;
      },
      stats,
    });
    setInterval(() => sessionStorage.setItem('film.t', transport.now().toFixed(3)), 500);
  } else if (!AUTOMATION) {
    const gate = document.getElementById('gate')!;
    gate.classList.remove('hidden');
    gate.addEventListener('click', () => {
      gate.classList.add('hidden');
      transport.seek(0);
      transport.play();
    });
  }

  // ---- render loop
  let paused = false;
  const frame = () => {
    if (!paused) {
      transport.tick();
      const t = transport.now();
      const f: FrameInfo = {
        t, frameTime: t, fps: film.fps, width: W, height: H, jitter: [0, 0], lens: [0, 0],
        quality: QUALITY[quality], film, counter: counter++,
      };
      const t0 = performance.now();
      const enc = gpu.device.createCommandEncoder();
      const hdr = renderer.renderHDR(enc, f);
      renderer.present(enc, hdr, ctx.getCurrentTexture().createView(), gpu.canvasFormat, counter);
      gpu.device.queue.submit([enc.finish()]);
      renderer.pool.releaseAll();
      const now = performance.now();
      ms = ms * 0.9 + (now - t0) * 0.1;
      fps = fps * 0.9 + (1000 / Math.max(1, now - lastFrame)) * 0.1;
      lastFrame = now;
      overlay?.update(t);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // ---- automation API (headless renders, used by tools/render.mjs)
  const api = {
    ready: true,
    lab: labScene,
    duration: film.duration,
    shots: film.shots.map((s) => ({ id: s.id, label: s.label, from: s.from, to: s.to })),
    cue: (ref: string, off = 0) => film.cues.t(ref, off),
    pauseLoop: (p: boolean) => (paused = p),
    still: async (o: { t: number | string; w?: number; h?: number; sub?: number | 'auto'; name: string; quality?: QualityName }) => {
      paused = true;
      try {
        const t = typeof o.t === 'string' ? film.cues.t(o.t) : o.t;
        return await exporter.still({ t, w: o.w ?? 1920, h: o.h ?? 1080, sub: o.sub ?? 1, name: o.name, quality: o.quality });
      } finally {
        paused = false;
      }
    },
    contact: async (o: { from?: number; to?: number; step?: number; w?: number; h?: number; cols?: number; name: string; quality?: QualityName }) => {
      paused = true;
      try {
        return await exporter.contact({
          from: o.from ?? 0, to: o.to ?? film.duration, step: o.step ?? 0.5,
          w: o.w ?? 320, h: o.h ?? 180, cols: o.cols ?? 8, name: o.name, quality: o.quality,
        });
      } finally {
        paused = false;
      }
    },
    video: async (o: { from?: number; to?: number; w?: number; h?: number; sub?: number | 'auto'; codec?: string; name: string; quality?: QualityName; audio?: boolean }) => {
      paused = true;
      try {
        return await exporter.video({
          from: o.from ?? 0, to: o.to ?? film.duration, w: o.w ?? 1920, h: o.h ?? 1080, sub: o.sub ?? 1,
          codec: o.codec, name: o.name, quality: o.quality, audio: o.audio,
          onProgress: (d, n, msf) => {
            if (d % 24 === 0 || d === n) log('info', `video ${d}/${n} (${msf.toFixed(0)} ms/frame)`);
          },
        });
      } finally {
        paused = false;
      }
    },
  };
  (window as unknown as { film: typeof api }).film = api;
  log('info', `film ready: ${film.duration.toFixed(2)}s, ${film.shots.length} shots, alignment v${alignment.version}`);
}

boot().catch((e) => fatal(String(e?.stack ?? e)));
