import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: { __BUILT__: JSON.stringify(new Date().toISOString()) },
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // src/update.js registers it, and decides when a page may move to a new version.
      injectRegister: null,
      workbox: { skipWaiting: true, clientsClaim: true, globPatterns: ['**/*.{js,css,html,png,svg,webp,woff2}'], cleanupOutdatedCaches: true, navigateFallbackDenylist: [/^\/api\//, /^\/admin/] },
      manifest: {
        name: 'Paynote', short_name: 'Paynote', id: '/?pwa=true', start_url: '/', scope: '/', display: 'standalone',
        description: 'Point of sale for supermarkets and shops', theme_color: '#eef1ef', background_color: '#eef1ef',
        screenshots: [
          { src: '/shot-phone.jpg', sizes: '780x1688', type: 'image/jpeg', form_factor: 'narrow', label: 'Selling on a phone' },
          { src: '/shot-computer.jpg', sizes: '1366x860', type: 'image/jpeg', form_factor: 'wide', label: 'Selling on a computer' },
        ],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
