import { defineConfig } from 'astro/config';
import { AstroPWAIntegration } from '@vite-pwa/astro';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** One id per build; the page bakes it in and the server publishes it in version.json. */
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36);

function buildVersion() {
  return {
    name: 'build-version',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const root = new URL('./', dir);
        writeFileSync(
          fileURLToPath(new URL('version.json', root)),
          JSON.stringify({ build: BUILD_ID }),
        );
      },
    },
  };
}

export default defineConfig({
  integrations: [
    buildVersion(),
    AstroPWAIntegration({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Mesa de Juegos',
        short_name: 'Juegos',
        description: 'Juegos para compartir en familia: descubre al impostor y más.',
        theme_color: '#0d0b1e',
        background_color: '#0d0b1e',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  vite: {
    envPrefix: ['PUBLIC_', 'VITE_'],
    define: {
      __APP_BUILD__: JSON.stringify(BUILD_ID),
    },
  },
});
