import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: process.env.VITE_API_PROXY_TARGET ? { proxy: { '/api': process.env.VITE_API_PROXY_TARGET } } : undefined,
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: { maxParallelFileOps: 128 },
  },
});
