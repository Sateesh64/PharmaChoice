import { loadEnv } from 'vite';
import { securityHeaders } from '../securityHeaders.ts';

/** Prints the headers for the web server, with the same settings as `npm run build`. */
for (const [name, value] of Object.entries(securityHeaders(loadEnv('production', process.cwd())))) console.log(`${name}: ${value}`);
