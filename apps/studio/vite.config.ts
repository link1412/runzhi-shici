import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { filmTools } from '../../tools/vite-film-plugin.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  // Static assets (audio, alignment, calligraphy) are served from /assets/... by filmTools (films' and engine's assets/)
  publicDir: false,
  server: {
    // 5180 by default (PORT to change); tools/render.mjs connects to whatever dev server answers on its port
    port: Number(process.env.PORT ?? 5180),
    strictPort: true,
    // the engine and the films live outside this app's folder
    fs: { allow: [ROOT] },
    // Large frames are POSTed to the dev server during export.
    hmr: { overlay: true },
  },
  plugins: [filmTools()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    outDir: '../../dist',
    emptyOutDir: true,
  },
});
