#!/usr/bin/env node
// Headless film renders through a separate Chrome instance (own profile) with WebGPU.
//
//   node tools/render.mjs probe
//   node tools/render.mjs still   --t 12.3|鞭 [--w 1920 --h 1080 --sub 1 --q final] --name x
//   node tools/render.mjs stills  --ts 1,2.5,鞭 [--w ..] --name prefix
//   node tools/render.mjs contact [--from 0 --to 40 --step 0.5 --w 320 --h 180 --cols 8] --name x
//   node tools/render.mjs video   [--from 0 --to 40 --w 1920 --h 1080 --sub 1|auto --codec h264] --name x
//   any command: --params "lab=paper&view=1"  extra page URL parameters
//
// Uses an already-running dev server on :$PORT (default 5180) if there is one, else starts Vite on apps/studio.
//   --params "film=yongmei&…" picks the film (the studio's default film when absent).

import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** the page the frames come from (index.html, vite.config.ts) */
const STUDIO = path.join(ROOT, 'apps/studio');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = Number(process.env.PORT ?? 5180);

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const o = { _: cmd };
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (!k.startsWith('--')) continue;
    const v = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true';
    o[k.slice(2)] = v;
  }
  return o;
}
const num = (v, d) => (v === undefined ? d : Number(v));
const timeArg = (v) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : v);
// (--sub auto: each frame as many sub-frames as the film asks for there — Film.subAt)
const subArg = (v) => (v === 'auto' ? 'auto' : num(v, 1));

async function serverUp() {
  try {
    const r = await fetch(`http://localhost:${PORT}/__film/log`, { method: 'POST', body: JSON.stringify({ msg: 'render.mjs ping' }) });
    return r.ok;
  } catch {
    return false;
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a._) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 10).join('\n'));
    process.exit(1);
  }
  let server = null;
  if (!(await serverUp())) {
    server = await createServer({ root: STUDIO, configFile: path.join(STUDIO, 'vite.config.ts'), server: { port: PORT }, logLevel: 'warn' });
    await server.listen();
  }
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-chrome-'));
  const headless = a.headed ? false : true;
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless,
    userDataDir,
    protocolTimeout: 0,
    args: [
      '--enable-unsafe-webgpu',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1400,900',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  let failed = false;
  try {
    const page = await browser.newPage();
    page.on('console', (m) => {
      const t = m.type();
      if (t === 'error' || t === 'warn' || a.verbose) console.log(`[page:${t}] ${m.text()}`);
    });
    page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));

    if (a._ === 'probe') {
      await page.goto(`http://localhost:${PORT}/__film_probe_blank`, { waitUntil: 'domcontentloaded' }).catch(() => {});
      const info = await page.evaluate(async () => {
        if (!navigator.gpu) return 'navigator.gpu missing';
        const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!ad) return 'no adapter';
        const L = ad.limits;
        return JSON.stringify({
          info: ad.info, features: [...ad.features], maxBuffer: L.maxBufferSize, maxTex: L.maxTextureDimension2D,
          storageBuffersPerStage: L.maxStorageBuffersPerShaderStage, storageTexPerStage: L.maxStorageTexturesPerShaderStage,
          storageBinding: L.maxStorageBufferBindingSize, colorBytes: L.maxColorAttachmentBytesPerSample, wgStorage: L.maxComputeWorkgroupStorageSize,
          sampledTexPerStage: L.maxSampledTexturesPerShaderStage, samplersPerStage: L.maxSamplersPerShaderStage, bindingsPerGroup: L.maxBindingsPerBindGroup,
        });
      });
      console.log(info);
      return;
    }

    if (a._ === 'screenshot') {
      // e.g. --url "/?debug&t=鞭" --wait 3 --out out/ui.png
      await page.setViewport({ width: num(a.vw, 1400), height: num(a.vh, 900), deviceScaleFactor: 1 });
      await page.goto(`http://localhost:${PORT}${a.url ?? '/?debug'}`, { waitUntil: 'load' });
      await new Promise((r) => setTimeout(r, num(a.wait, 3) * 1000));
      const out = path.resolve(ROOT, a.out ?? 'out/ui.png');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      await page.screenshot({ path: out });
      console.log(out);
      return;
    }

    await page.goto(`http://localhost:${PORT}/?automation${a.params ? `&${a.params}` : ''}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.film?.ready === true || document.getElementById('fatal')?.textContent, { timeout: 120000 });
    const fatalText = await page.evaluate(() => document.getElementById('fatal')?.textContent ?? '');
    if (fatalText) throw new Error(`page fatal: ${fatalText}`);

    const t0 = Date.now();
    let result;
    const w = num(a.w, undefined), h = num(a.h, undefined);
    switch (a._) {
      case 'still':
        result = await page.evaluate((o) => window.film.still(o), {
          t: timeArg(a.t ?? 0), w, h, sub: subArg(a.sub), name: a.name ?? 'still', quality: a.q,
        });
        break;
      case 'stills': {
        const ts = String(a.ts ?? '0').split(',');
        result = [];
        for (const t of ts)
          result.push(
            await page.evaluate((o) => window.film.still(o), {
              t: timeArg(t), w, h, sub: subArg(a.sub), name: `${a.name ?? 'still'}_${t}`, quality: a.q,
            }),
          );
        break;
      }
      case 'contact':
        result = await page.evaluate((o) => window.film.contact(o), {
          from: num(a.from, undefined), to: num(a.to, undefined), step: num(a.step, undefined),
          w, h, cols: num(a.cols, undefined), name: a.name ?? 'contact', quality: a.q,
        });
        break;
      case 'eval':
        // e.g. --js "film.lab.inkStats(14)"
        result = await page.evaluate((js) => (0, eval)(js), a.js);
        break;
      case 'video':
        result = await page.evaluate((o) => window.film.video(o), {
          from: num(a.from, undefined), to: num(a.to, undefined), w, h, sub: subArg(a.sub),
          codec: a.codec, name: a.name ?? 'film', quality: a.q, audio: a.audio !== 'false',
        });
        break;
      default:
        throw new Error(`unknown command ${a._}`);
    }
    console.log(JSON.stringify(result, null, 1));
    console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    if (server) await server.close();
    process.exit(failed ? 1 : 0);
  }
}

main();
