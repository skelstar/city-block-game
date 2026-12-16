import { defineConfig } from 'vite';

export default defineConfig({
  // Three.js alone is about 600 kB before compression, so the default 500 kB warning always fires.
  build: { chunkSizeWarningLimit: 800 },
});
