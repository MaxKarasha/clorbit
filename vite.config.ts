import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The dev proxy follows the server port (CLORBIT_PORT, legacy FLEET_PORT, default 4980).
const apiPort = Number(process.env.CLORBIT_PORT || process.env.FLEET_PORT) || 4980;

export default defineConfig({
  root: 'web',
  plugins: [react()],
  define: { __CLORBIT_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': `http://127.0.0.1:${apiPort}` } },
  // The build lands inside the plugin, which is what the Claude Code plugin cache copies (see scripts/build.mjs).
  build: { outDir: '../plugin/app/web', emptyOutDir: true },
});
