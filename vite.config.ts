import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { loadEnv, serverPort } from './server/env';

loadEnv();

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    host: process.env.HOST,
    // Keep the browser's Host header: the server compares it with Origin.
    proxy: { '/api': { target: `http://127.0.0.1:${serverPort()}`, changeOrigin: false } },
  },
});
