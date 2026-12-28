import { bindings, defineConfig, exports } from 'cf/config';

// `cf d1 migrations apply --local` only accepts a UUID, so local modes use this fixed one.
// Production sets none: the first deploy then creates the database and bucket.
const LOCAL_DB_ID = '00000000-0000-4000-8000-000000000001';

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'tripdeck',
    compatibilityDate: '2026-10-01',
    entrypoint: 'src/worker/index.ts',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/img/*', '/video/*'],
    },
    env: {
      DB: bindings.d1({ name: 'tripdeck', ...(mode !== 'production' && { id: LOCAL_DB_ID }) }),
      PHOTOS: bindings.r2({ name: 'tripdeck-photos' }),
    },
    exports: {
      Room: exports.durableObject({ storage: 'sqlite' }),
    },
  },
}));
