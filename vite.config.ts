import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// TRIPDECK_STATE keeps automated tests away from your local dev trips.
const state = process.env.TRIPDECK_STATE;

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(state ? { persistState: { path: state } } : {})],
  worker: { format: 'es' },
});
