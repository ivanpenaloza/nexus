/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The portal calls /api on its own address. In development Vite forwards those calls
// to the API; in AWS, CloudFront does.
const apiTarget = process.env.NEXUS_API_URL ?? 'http://localhost:8180';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5180,
    strictPort: true,
    proxy: { '/api': apiTarget },
  },
  test: {
    environment: 'happy-dom',
    restoreMocks: true,
  },
});
