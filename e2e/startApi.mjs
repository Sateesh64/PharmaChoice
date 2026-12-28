// Prepares an empty test database with demo accounts, then starts the API on its own port.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Redis } from 'ioredis';
import mysql from 'mysql2/promise';
import { apiOrigin, root, runFolder, webOrigin } from './settings.mjs';

const backend = path.join(root, 'backend');
const saved = Object.fromEntries([...readFileSync(path.join(backend, '.env'), 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map(([, key, value]) => [key, value.trim()]));
const database = saved.TEST_DB_NAME || 'pharmachoice_test';
if (!database.endsWith('_test')) throw new Error('TEST_DB_NAME must end in _test, because the browser tests empty that database');
const redisUrl = new URL(saved.REDIS_URL);
redisUrl.pathname = '/14'; // for browser tests only, because they empty it

const env = {
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  PORT: new URL(apiOrigin).port,
  DB_NAME: database,
  REDIS_URL: redisUrl.href,
  PUBLIC_API_ORIGIN: apiOrigin,
  PUBLIC_WEB_ORIGIN: webOrigin,
  CORS_ORIGINS: webOrigin,
  RUN_WORKER: 'true',
  // Always the simulators, whatever backend/.env connects: a test must not send a text or move money.
  SMS_PROVIDER: 'mock',
  EMAIL_PROVIDER: 'mock',
  PUSH_PROVIDER: 'mock',
  PAYMENT_PROVIDER: 'mock',
  STORAGE_PROVIDER: 'local',
};

rmSync(runFolder, { recursive: true, force: true });
mkdirSync(runFolder, { recursive: true });

const connection = await mysql.createConnection({ host: saved.DB_HOST, port: Number(saved.DB_PORT), user: saved.DB_USER, password: saved.DB_PASSWORD, database });
const [tables] = await connection.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?', [database]);
await connection.query('SET FOREIGN_KEY_CHECKS = 0');
for (const { name } of tables) await connection.query('DROP TABLE ??', [name]);

const redis = new Redis(redisUrl.href);
await redis.flushdb();
redis.disconnect();

const run = (script) => {
  const { status, stdout, stderr } = spawnSync('npm', ['run', '--silent', script], { cwd: backend, env, encoding: 'utf8', shell: process.platform === 'win32' });
  if (status !== 0) throw new Error(`${script} failed\n${stdout}\n${stderr}`);
  return stdout;
};
run('db:migrate');
run('db:seed');
writeFileSync(path.join(runFolder, 'password'), /shown only now: (\S+)/.exec(run('accounts:demo'))[1], { mode: 0o600 });
// The demo pharmacies close at 10 pm, but tests also run at night.
await connection.query(`UPDATE pharmacies SET opening_hours = REPLACE(REPLACE(opening_hours, '08:00', '00:00'), '22:00', '24:00')`);
await connection.end();

// Codes for the administrators are read from this file, because texts are simulated.
const log = createWriteStream(path.join(runFolder, 'api.log'));
const api = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: backend, env, stdio: ['ignore', 'pipe', 'pipe'] });
api.stdout.pipe(log);
api.stderr.pipe(log);
api.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => api.kill(signal));
