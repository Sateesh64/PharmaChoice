import path from 'node:path';

/** Own ports, so the browser tests can run while `npm run dev` is open. */
export const apiOrigin = 'http://localhost:4100';
export const webOrigin = 'http://localhost:5183';
export const root = path.resolve(import.meta.dirname, '..');
/** The built website, the API log and the password of this run. Emptied at each start. */
export const runFolder = path.join(import.meta.dirname, '.run');
