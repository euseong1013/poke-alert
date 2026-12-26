import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  build: {
    // Keep the current Cloudflare Pages output folder and preserve monitor assets/data.
    outDir: 'docs',
    emptyOutDir: false,
  },
});
