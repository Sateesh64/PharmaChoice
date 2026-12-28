import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { connectionOptions } from '../config/database.js';
import { applyFolder } from './migrator.js';

const backendFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const command = process.argv[2];

if (command !== 'migrate' && command !== 'seed') {
  console.error('Use: npm run db:migrate   or   npm run db:seed');
  process.exit(1);
}

try {
  const connection = await mysql.createConnection({ ...connectionOptions, multipleStatements: true });
  try {
    const applied =
      command === 'migrate'
        ? await applyFolder(connection, path.join(backendFolder, 'migrations'), 'migration')
        : await applyFolder(connection, path.join(backendFolder, 'seeds'), 'seed');
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Nothing new to apply');
  } finally {
    await connection.end();
  }
} catch (error) {
  console.error(`Failed: ${error instanceof Error ? error.message || (error as { code?: string }).code : String(error)}`);
  process.exitCode = 1;
}
