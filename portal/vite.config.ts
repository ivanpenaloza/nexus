/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { fileIcons } from './file-icons';

// The portal calls /api on its own address. In development Vite forwards those calls
// to the API; in AWS, CloudFront does.
const apiTarget = process.env.NEXUS_API_URL ?? 'http://localhost:8180';

export default defineConfig({
  plugins: [react(), fileIcons()],
  server: {
    host: true,
    port: 5180,
    strictPort: true,
    // A tab that the browser opens again must not come from its old copies of the files.
    headers: { 'Cache-Control': 'no-store' },
    // `ws` also forwards the line that carries the voice to the assistant.
    proxy: { '/api': { target: apiTarget, ws: true } },
  },
  test: {
    environment: 'happy-dom',
    restoreMocks: true,
    setupFiles: ['./src/patience.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
