import { defineConfig } from 'vite';

export default defineConfig({
  envDir: '..',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { output: { manualChunks: { phaser: ['phaser'] } } },
  },
  server: { port: 5173 },
});
