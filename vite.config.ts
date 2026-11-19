import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    // Shipped Tauri bundles contain production JavaScript, not TS source maps.
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        // Keep vendor React/Three.js minified but unobfuscated.
        manualChunks(id) {
          if (id.replaceAll('\\', '/').includes('/node_modules/')) return 'vendor';
        },
      },
    },
  },
});
