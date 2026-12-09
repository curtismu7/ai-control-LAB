import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()], root: 'web',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 7854, proxy: { '/api': 'http://127.0.0.1:7855' } },
  // CSS declarations are covered by the vendored kit tests; processing every kit
  // stylesheet in each jsdom worker is needlessly expensive. Native Chromium checks
  // own real geometry/hit-testing, so disabling Vitest CSS does not waive visual proof.
  test: { root: '.', environment: 'jsdom', setupFiles: ['./web/test-cwd.js', './web/test-setup.js'], include: ['web/src/**/*.test.{js,jsx}', 'web/test/**/*.test.{js,jsx}'], css: false, pool: 'forks' },
});
