/* global process */
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));

// ASSETS_PUBLIC: the repository's apps/web/public (CC0 / HD models, materials, environment). Never a retailer folder.
export default defineConfig({
  plugins: [react()],
  // Three pages: the React host (index), a plain-TypeScript host of <flat-viewer> (element) and a Home-Assistant-style card (ha-card).
  build: { rollupOptions: { input: { index: resolve(here, 'index.html'), element: resolve(here, 'element.html'), 'ha-card': resolve(here, 'ha-card.html') } } },
  publicDir: process.env.ASSETS_PUBLIC,
  // The libraries import Draco files with `?url`: let Vite process them as source instead of pre-bundling.
  optimizeDeps: { exclude: ['@flat/scene', '@flat/assets', '@flat/viewer'] },
  resolve: { dedupe: ['three', 'react', 'react-dom', '@react-three/fiber', 'zustand'] },
});
