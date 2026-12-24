import { defineConfig } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS is needed so iPhone/iPad Safari allows the microphone over the LAN.
// NO_SSL=1 serves plain http (fine for http://localhost, which counts as secure).
export default defineConfig(({ command }) => ({
  base: './',
  plugins: command === 'serve' && !process.env.NO_SSL ? [basicSsl()] : [],
  server: { host: true, port: Number(process.env.PORT) || 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
}));
