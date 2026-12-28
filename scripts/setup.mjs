// Creates the .env files from the examples and fills in random passwords and secrets.
// Safe to run again: values that are already set are never changed, and settings added by a later phase are appended.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const secret = () => randomBytes(32).toString('hex');

/** Reads KEY=value lines, ignoring comments. */
const valuesIn = (text) => Object.fromEntries([...text.matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map(([, key, value]) => [key, value.trim()]));
const isUnset = (value) => value === undefined || value === '' || value.startsWith('change-me');

function prepare(file, generated) {
  const target = path.join(root, file);
  const example = readFileSync(path.join(root, `${file}.example`), 'utf8');
  const isNew = !existsSync(target);
  let text = isNew ? example : readFileSync(target, 'utf8');
  const current = valuesIn(text);
  const changed = [];

  for (const [key, fallback] of Object.entries(valuesIn(example))) {
    const value = generated[key] ?? fallback;
    if (!(key in current)) {
      text = `${text.trimEnd()}\n${key}=${value}\n`;
      changed.push(key);
    } else if (key in generated && isUnset(current[key])) {
      text = text.replace(new RegExp(`^${key}=.*$`, 'm'), () => `${key}=${value}`);
      changed.push(key);
    }
  }
  if (isNew || changed.length) writeFileSync(target, text, { mode: 0o600 });
  console.log(isNew ? `Created ${file}` : changed.length ? `Updated ${file}: added ${changed.join(', ')}` : `${file} is already complete`);
  return valuesIn(text);
}

const services = prepare('.env', { MYSQL_ROOT_PASSWORD: secret(), MYSQL_PASSWORD: secret() });
prepare('backend/.env', { DB_PASSWORD: services.MYSQL_PASSWORD, JWT_SECRET: secret(), OTP_SECRET: secret(), DATA_ENCRYPTION_KEY: secret(), QR_SECRETS: `1:${secret()}` });
prepare('frontend/.env', {});
