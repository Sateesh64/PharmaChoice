import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { securityHeaders } from './securityHeaders.ts';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  // `npm run preview` shows the built website with the headers of a real server.
  preview: { port: 5173, strictPort: true, headers: securityHeaders(loadEnv(mode, process.cwd())) },
  test: { environment: 'jsdom', setupFiles: ['src/setupTests.ts'] },
}));
