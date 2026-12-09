import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()], root: 'web',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 7854, proxy: { '/api': 'http://127.0.0.1:7855' } },
  test: { root: '.', environment: 'jsdom', setupFiles: ['./web/test-cwd.js', './web/test-setup.js'], include: ['web/src/**/*.test.{js,jsx}', 'web/test/**/*.test.{js,jsx}'], css: false, pool: 'forks' },
});
