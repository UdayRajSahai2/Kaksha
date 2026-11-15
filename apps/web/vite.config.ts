import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // The API (pnpm api) on the same origin, so the browser needs no CORS (docs/SAFETY_REVIEW.md).
    // ws: the telemetry stream (WS /v1/telemetry/{spacecraft}/stream) goes through the same proxy.
    proxy: { '/v1': { target: 'http://127.0.0.1:3000', ws: true } },
  },
  // satellite.js 7 ships an optional threaded WASM build whose worker uses top-level await,
  // which needs ES-module workers. Kaksha's own propagation workers (week 6) are ES modules too.
  worker: { format: 'es' },
});
