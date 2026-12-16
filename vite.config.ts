import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Relative Basis: läuft unter https://lagekarte.tz-lehrte.de/, unter github.io/tz-app-lagekarte/ und lokal.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        app: resolve(import.meta.dirname, 'index.html'),
        impressum: resolve(import.meta.dirname, 'impressum.html'),
        bruecke: resolve(import.meta.dirname, 'bruecke.html'),
        anleitung: resolve(import.meta.dirname, 'anleitung.html'),
      },
    },
  },
});
