import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        importScripts: ['push-handler.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // the main bundle passed the 2 MiB default
        globIgnores: ['**/pdf.worker*', '**/xlsx-*.js', '**/pdf-*.js'], // statement-import libraries load on demand, not precached
      },
      includeAssets: ['apple-touch-icon.png', 'og-image.png', 'favicon.ico', 'favicon-32.png', 'favicon-64.png', 'rv-logo-horizontal.png', 'revi/*.webp'],
      manifest: {
        name: 'REVINANCE',
        short_name: 'REVINANCE',
        description: 'Personal finance tracker — income, expenses, debt, and investment planning.',
        theme_color: '#0d0b09',
        background_color: '#0d0b09',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
