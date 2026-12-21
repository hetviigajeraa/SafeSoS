import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const proxy = { '/api': { target: process.env.API_URL ?? 'http://localhost:8787', changeOrigin: true } }

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  build: { chunkSizeWarningLimit: 700 },
  plugins: [
    react(), tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'SafeSOS', short_name: 'SafeSOS', description: 'Send an SOS, see local risk and find shelter, with or without a connection.',
        start_url: '/app', scope: '/', display: 'standalone', background_color: '#101512', theme_color: '#101512',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
        shortcuts: [{ name: 'Send an SOS', url: '/app/sos' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'], maximumFileSizeToCacheInBytes: 4_000_000,
        navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//],
        // Tiles already seen stay available offline. API data is cached by the app itself, per user.
        runtimeCaching: [{ urlPattern: ({ url }) => url.host === 'tiles.openfreemap.org' || url.pathname.startsWith('/elevation-tiles-prod/'), handler: 'CacheFirst', options: { cacheName: 'map-tiles', expiration: { maxEntries: 400, maxAgeSeconds: 7 * 86400 }, cacheableResponse: { statuses: [200] } } }],
      },
    }),
  ],
})
