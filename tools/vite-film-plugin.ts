// Dev-server side of the film pipeline.
//
// The browser renders frames with WebGPU and POSTs raw pixels here; this plugin
// turns them into PNG stills or pipes them into ffmpeg for video export.
// It also serves /assets/* and lets the debug UI save edited data files.
//
// Routes (all under /__film/):
//   POST log                       {level,msg}        -> printed in the terminal
//   POST still?name&w&h&fmt         raw pixels         -> out/stills/<name>.png (+ .jpg preview)
//   POST png?name                   encoded PNG        -> out/<name>.png
//   POST export/start               {name,w,h,fps,codec,audio?,audioOffset?,duration?}
//   POST export/frame?id            raw pixels         -> ffmpeg stdin
//   POST export/end?id                                 -> finalizes, muxes audio
//   POST save?path                  JSON/text body     -> writes a file under /assets/ (a film's or the engine's: assetMounts)
//   GET  cache?key                                     -> out/cache/<key>.bin (204 if not there)
//   POST cache?key                  bytes              -> out/cache/<key>.bin (simulation states, Scene.prepare)
import type { Plugin, ViteDevServer } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');
/** What /assets/… is on disk: /assets/<id>/… a film's own assets/ (films/<dir>/package.json "runzhi".id), the rest
 *  packages/engine/assets/. The same table is used by tools/copy-assets.mjs for the build. */
export function assetMounts(): { prefix: string; dir: string }[] {
  const films = path.join(ROOT, 'films');
  const mounts: { prefix: string; dir: string }[] = [];
  for (const d of fs.existsSync(films) ? fs.readdirSync(films) : []) {
    const pj = path.join(films, d, 'package.json');
    if (!fs.existsSync(pj)) continue;
    const id = JSON.parse(fs.readFileSync(pj, 'utf8')).runzhi?.id;
    if (id) mounts.push({ prefix: `${id}/`, dir: path.join(films, d, 'assets') });
  }
  mounts.push({ prefix: '', dir: path.join(ROOT, 'packages/engine/assets') });
  return mounts;
}
const MOUNTS = assetMounts();
/** the file an /assets/ path names (rel: the part after /assets/), or null when it would leave its mount */
function assetFile(rel: string): string | null {
  const m = MOUNTS.find((m) => rel.startsWith(m.prefix))!;
  const file = path.resolve(m.dir, rel.slice(m.prefix.length));
  return file.startsWith(m.dir + path.sep) ? file : null;
}
/** out/cache's size limit (simulation states; Scene.prepare) */
const CACHE_BYTES = 8 * 2 ** 30;

type RawFormat = 'x2bgr10le' | 'rgba' | 'rgba64le';

interface ExportSession {
  id: string;
  name: string;
  proc: ChildProcess;
  videoPath: string;
  finalPath: string;
  frames: number;
  audio?: string;
  audioOffset: number;
  duration?: number;
  codec: string;
  done: Promise<number>;
  stderrTail: string[];
}

const sessions = new Map<string, ExportSession>();

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function safeName(s: string | null, fallback: string) {
  const v = (s ?? fallback).replace(/[^\w\-.一-鿿]/g, '_');
  return v.length ? v : fallback;
}

function runFfmpeg(args: string[], input?: Buffer): Promise<{ code: number; err: string }> {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    let err = '';
    p.stderr!.on('data', (d) => (err += d.toString()));
    p.on('close', (code) => resolve({ code: code ?? -1, err }));
    if (input) p.stdin!.end(input);
    else p.stdin!.end();
  });
}

function pixFmtArgs(fmt: RawFormat) {
  return fmt === 'x2bgr10le' ? 'x2bgr10le' : fmt === 'rgba64le' ? 'rgba64le' : 'rgba';
}

function encoderArgs(codec: string): string[] {
  const tags = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'];
  const conv = (pix: string) => ['-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${pix}`];
  switch (codec) {
    case 'prores4444':
      return [...conv('yuv444p10le'), '-c:v', 'prores_ks', '-profile:v', '4', '-vendor', 'apl0', '-bits_per_mb', '8000', ...tags];
    case 'prores':
      return [...conv('yuv422p10le'), '-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', ...tags];
    case 'hevc10':
      return [...conv('yuv420p10le'), '-c:v', 'libx265', '-preset', 'slow', '-crf', '12', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', ...tags];
    case 'h264-fast':
      return [...conv('yuv420p'), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...tags];
    case 'h264':
    default:
      return [...conv('yuv420p'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-tune', 'film', ...tags];
  }
}

function extFor(codec: string) {
  return codec.startsWith('prores') ? 'mov' : 'mp4';
}

async function handle(server: ViteDevServer, req: IncomingMessage, res: ServerResponse, url: URL) {
  const route = url.pathname.replace(/^\/__film\//, '');
  const q = url.searchParams;

  if (route === 'log') {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    const tag = body.level === 'error' ? '\x1b[31m[film]\x1b[0m' : body.level === 'warn' ? '\x1b[33m[film]\x1b[0m' : '\x1b[36m[film]\x1b[0m';
    server.config.logger.info(`${tag} ${body.msg}`, { timestamp: true });
    return json(res, 200, { ok: true });
  }

  if (route === 'still') {
    const name = safeName(q.get('name'), `still_${Date.now()}`);
    const w = Number(q.get('w')), h = Number(q.get('h'));
    const fmt = (q.get('fmt') ?? 'x2bgr10le') as RawFormat;
    const previewW = Number(q.get('preview') ?? 1600);
    const raw = await readBody(req);
    const dir = path.join(OUT, 'stills');
    fs.mkdirSync(dir, { recursive: true });
    const png = path.join(dir, `${name}.png`);
    const jpg = path.join(dir, `${name}.jpg`);
    const inArgs = ['-f', 'rawvideo', '-pix_fmt', pixFmtArgs(fmt), '-s', `${w}x${h}`, '-i', '-'];
    const deep = fmt !== 'rgba';
    const r1 = await runFfmpeg([...inArgs, '-frames:v', '1', '-pix_fmt', deep ? 'rgb48be' : 'rgb24', png], raw);
    if (r1.code !== 0) return json(res, 500, { error: r1.err });
    const r2 = await runFfmpeg(['-i', png, '-vf', `scale=${Math.min(previewW, w)}:-2:flags=lanczos`, '-q:v', '2', jpg]);
    if (r2.code !== 0) return json(res, 500, { error: r2.err });
    return json(res, 200, { png, jpg });
  }

  if (route === 'cache') {
    const key = q.get('key') ?? '';
    if (!/^[0-9a-z][0-9a-z-]{0,95}$/.test(key)) return json(res, 400, { error: 'bad key' });
    const dir = path.join(OUT, 'cache'), file = path.join(dir, `${key}.bin`);
    if (req.method === 'POST') {
      const data = await readBody(req);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(`${file}.part`, data);
      fs.renameSync(`${file}.part`, file);
      // (kept to CACHE_BYTES: the least recently used go first — a hit touches its file)
      const all = fs.readdirSync(dir).filter((f) => f.endsWith('.bin')).map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { f, size: st.size, t: st.mtimeMs };
      }).sort((a, b) => b.t - a.t);
      let sum = 0;
      for (const e of all) if ((sum += e.size) > CACHE_BYTES && e.f !== `${key}.bin`) fs.rmSync(path.join(dir, e.f), { force: true });
      return json(res, 200, { bytes: data.length });
    }
    // (not there: 204, not 404 — the page would log every miss as a failed load)
    if (!fs.existsSync(file)) {
      res.statusCode = 204;
      return res.end();
    }
    const now = new Date();
    fs.utimesSync(file, now, now);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    return fs.createReadStream(file).pipe(res);
  }

  if (route === 'png') {
    const name = safeName(q.get('name'), `img_${Date.now()}`);
    const data = await readBody(req);
    const file = path.join(OUT, `${name}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return json(res, 200, { png: file });
  }

  if (route === 'export/start') {
    const cfg = JSON.parse((await readBody(req)).toString());
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const name = safeName(cfg.name, `film_${id}`);
    const codec = String(cfg.codec ?? 'h264');
    const fmt = (cfg.fmt ?? 'x2bgr10le') as RawFormat;
    const dir = path.join(OUT, 'renders');
    fs.mkdirSync(dir, { recursive: true });
    const ext = extFor(codec);
    const videoPath = path.join(dir, `${name}.video.${ext}`);
    const finalPath = path.join(dir, `${name}.${ext}`);
    const args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', pixFmtArgs(fmt), '-s', `${cfg.w}x${cfg.h}`, '-r', String(cfg.fps), '-i', '-',
      ...encoderArgs(codec),
      '-r', String(cfg.fps),
      videoPath,
    ];
    const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    const stderrTail: string[] = [];
    proc.stderr!.on('data', (d) => {
      stderrTail.push(d.toString());
      if (stderrTail.length > 40) stderrTail.shift();
    });
    const done = new Promise<number>((resolve) => proc.on('close', (code) => resolve(code ?? -1)));
    const s: ExportSession = {
      id, name, proc, videoPath, finalPath, frames: 0, codec,
      // (the film's audio URL, /assets/…, is a file under its mount)
      audio: cfg.audio
        ? String(cfg.audio).startsWith('/assets/')
          ? (assetFile(String(cfg.audio).slice('/assets/'.length)) ?? undefined)
          : path.join(ROOT, String(cfg.audio).replace(/^\//, ''))
        : undefined,
      audioOffset: Number(cfg.audioOffset ?? 0),
      duration: cfg.duration ? Number(cfg.duration) : undefined,
      done, stderrTail,
    };
    sessions.set(id, s);
    server.config.logger.info(`\x1b[35m[export]\x1b[0m start ${name} ${cfg.w}x${cfg.h}@${cfg.fps} ${codec}`, { timestamp: true });
    return json(res, 200, { id, path: finalPath });
  }

  if (route === 'export/frame') {
    const s = sessions.get(q.get('id') ?? '');
    if (!s) return json(res, 404, { error: 'no session' });
    const data = await readBody(req);
    const ok = s.proc.stdin!.write(data);
    if (!ok) await new Promise<void>((r) => s.proc.stdin!.once('drain', () => r()));
    s.frames++;
    return json(res, 200, { frames: s.frames });
  }

  if (route === 'export/end') {
    const s = sessions.get(q.get('id') ?? '');
    if (!s) return json(res, 404, { error: 'no session' });
    s.proc.stdin!.end();
    const code = await s.done;
    sessions.delete(s.id);
    if (code !== 0) return json(res, 500, { error: s.stderrTail.join('') });
    let out = s.videoPath;
    if (s.audio && fs.existsSync(s.audio)) {
      // Audio starts at film time `audioOffset`: delay it with adelay, pad/trim to video length.
      const ms = Math.round(s.audioOffset * 1000);
      const af = ms > 0 ? `adelay=${ms}:all=1,apad` : 'apad';
      const aCodec = s.codec.startsWith('prores') ? ['-c:a', 'pcm_s24le'] : ['-c:a', 'aac', '-b:a', '320k'];
      const r = await runFfmpeg(['-i', s.videoPath, '-i', s.audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', af, ...aCodec, '-shortest', s.finalPath]);
      if (r.code !== 0) return json(res, 500, { error: r.err });
      fs.unlinkSync(s.videoPath);
      out = s.finalPath;
    } else {
      fs.renameSync(s.videoPath, s.finalPath);
      out = s.finalPath;
    }
    server.config.logger.info(`\x1b[35m[export]\x1b[0m done ${out} (${s.frames} frames)`, { timestamp: true });
    return json(res, 200, { path: out, frames: s.frames });
  }

  if (route === 'save') {
    const rel = String(q.get('path') ?? '');
    const target = assetFile(rel);
    if (!target) return json(res, 400, { error: 'path outside assets/' });
    const data = await readBody(req);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) fs.copyFileSync(target, target + '.bak');
    fs.writeFileSync(target, data);
    return json(res, 200, { saved: target });
  }

  json(res, 404, { error: `unknown route ${route}` });
}

const MIME: Record<string, string> = {
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.bin': 'application/octet-stream', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function filmTools(): Plugin {
  return {
    name: 'film-tools',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname.startsWith('/__film/')) {
          handle(server, req, res, url).catch((e) => json(res, 500, { error: String(e?.stack ?? e) }));
          return;
        }
        if (url.pathname.startsWith('/assets/')) {
          const file = assetFile(decodeURIComponent(url.pathname.slice('/assets/'.length)));
          if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.statusCode = 404;
            return res.end('not found');
          }
          res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-cache');
          fs.createReadStream(file).pipe(res);
          return;
        }
        next();
      });
    },
  };
}
