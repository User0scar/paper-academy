import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1];
const owner = process.env.GITHUB_REPOSITORY?.split('/')[0];
const inferredPagesBase = process.env.GITHUB_ACTIONS === 'true'
  ? (repository && owner && repository !== `${owner}.github.io` ? `/${repository}/` : '/')
  : '/';
const base = process.env.VITE_BASE_PATH || inferredPagesBase;

export default defineConfig({
  base,
  resolve: {
    alias: {
      'blake3-wasm/browser.js': fileURLToPath(new URL('./blake3-disabled.js', import.meta.url)),
    },
    dedupe: ['@siglum/filesystem', 'idb'],
  },
  optimizeDeps: { exclude: ['@siglum/engine'] },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        // Separate rarely-changing libraries so returning visitors only re-download what changed.
        manualChunks(id) {
          if (id.includes('node_modules/monaco-editor')) return 'monaco';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
        },
      },
    },
  },
  define: { global: 'globalThis' },
  server: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
  preview: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
});
