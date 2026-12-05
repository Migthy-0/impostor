import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** One id per build: the page bakes it in and the server publishes it in version.json. */
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36);

function buildVersion() {
  return {
    name: 'build-version',
    config: () => ({ define: { __APP_BUILD__: JSON.stringify(BUILD_ID) } }),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig({
  plugins: [
    buildVersion(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Impostor',
        short_name: 'Impostor',
        description: 'Party game: find the impostor who got no word.',
        theme_color: '#0d0b1e',
        background_color: '#0d0b1e',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          // TODO: replace with real 192/512 icons once designed
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
});
