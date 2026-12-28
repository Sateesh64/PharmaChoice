// Builds the website as for a real server, and shows it with the same security headers.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { build, preview } from 'vite';
import { apiOrigin, root, runFolder, webOrigin } from './settings.mjs';

const frontend = path.join(root, 'frontend');
// Only the address of the API. Keys in frontend/.env stay out, so no test uses a paid service.
process.env.VITE_API_ORIGIN = apiOrigin;
for (const key of ['VITE_FILE_ORIGIN', 'VITE_GOOGLE_MAPS_KEY', 'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_SENDER_ID', 'VITE_FIREBASE_APP_ID', 'VITE_FIREBASE_VAPID_KEY']) process.env[key] = '';

process.chdir(frontend);
if (spawnSync('npx', ['tsc', '--noEmit'], { stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) process.exit(1);
const outDir = path.join(runFolder, '..', '.site');
await build({ root: frontend, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
await preview({ root: frontend, build: { outDir }, preview: { port: Number(new URL(webOrigin).port), strictPort: true } });
