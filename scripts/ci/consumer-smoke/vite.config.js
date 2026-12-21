/* global process */
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// ASSETS_PUBLIC: the repository's apps/web/public (CC0 / HD models, materials, environment). Never a retailer folder.
export default defineConfig({
  plugins: [react()],
  publicDir: process.env.ASSETS_PUBLIC,
  // The libraries import Draco files with `?url`: let Vite process them as source instead of pre-bundling.
  optimizeDeps: { exclude: ['@flat/scene', '@flat/assets', '@flat/viewer'] },
  resolve: { dedupe: ['three', 'react', 'react-dom', '@react-three/fiber', 'zustand'] },
});
