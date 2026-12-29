import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5199, strictPort: true },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
      manifest: {
        name: 'SmartDay',
        short_name: 'SmartDay',
        description: 'Tasks, calendar, habits and focus in one calm place.',
        start_url: '/',
        display: 'standalone',
        background_color: '#f4f5fa',
        theme_color: '#151a2d',
        icons: [
          { src: '/icon-192.png?v=3', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png?v=3', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png?v=3', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
