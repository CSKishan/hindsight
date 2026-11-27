import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// GitHub Pages serves the Studio from /<repo>/; CI sets HINDSIGHT_BASE=/hindsight/.
const base = process.env.HINDSIGHT_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
});
