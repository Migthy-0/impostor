import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // The fake Supabase backend lives in one process and is shared by every
  // browser context of a spec (multi-client phones); run serially so specs
  // never race each other on that shared in-memory database.
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    trace: 'off',
    // The PWA service worker only exists in a build, but blocking it keeps a
    // stale worker from serving a cached page during dev-server e2e runs.
    serviceWorkers: 'block',
  },
});
