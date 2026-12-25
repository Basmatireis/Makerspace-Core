import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react()],
  publicDir: __dirname + '/../public',
  resolve: { alias: { '~@ibm/plex': __dirname + '/../node_modules/@ibm/plex' } },
  build: {
    outDir: '/tmp/stats-dist',
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
