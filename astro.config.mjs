import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { AstroPWAIntegration } from '@vite-pwa/astro';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** One id per build; the page bakes it in and the server publishes it in version.json. */
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36);

/** The user-facing version: package.json is the single source of truth. */
const APP_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

/**
 * Registers the service worker on every page. Astro 7 does not apply Vite's
 * `transformIndexHtml` hook, so the integration's `injectRegister` never reaches
 * the built HTML; inject the same call the generated `registerSW.js` would make.
 */
function registerServiceWorker() {
  return {
    name: 'register-service-worker',
    hooks: {
      'astro:config:setup': ({ injectScript, command }) => {
        // /sw.js only exists in a build; registering it in dev is a 404.
        if (command !== 'build') return;
        injectScript(
          'head-inline',
          "if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/', type: 'classic', updateViaCache: 'imports' });",
        );
      },
    },
  };
}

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
    registerServiceWorker(),
    AstroPWAIntegration({
      registerType: 'prompt',
      injectRegister: false,
      generateSW: {
        navigateFallback: null,
        skipWaiting: true,
        clientsClaim: false,
      },
      manifest: {
        name: 'Migthy Games',
        short_name: 'Migthy Games',
        description: 'Los juegos de Migthy para compartir en familia: descubre al impostor y más.',
        lang: 'es',
        theme_color: '#0d0b1e',
        background_color: '#0d0b1e',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    envPrefix: ['PUBLIC_', 'VITE_'],
    define: {
      __APP_BUILD__: JSON.stringify(BUILD_ID),
      __APP_VERSION__: JSON.stringify(APP_VERSION),
    },
  },
});
