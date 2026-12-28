// Writes docs/api.md from backend/openapi.yaml. Use: npm run docs:api
// With --check it only says whether the file is up to date, which the backend tests use.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'docs/api.md');
const document = parse(readFileSync(path.join(root, 'backend/openapi.yaml'), 'utf8'));

const access = {
  public: 'Nobody needs to sign in',
  cookie: 'The refresh cookie, from the website only',
  signature: 'A signed message of the payment gateway',
  any: 'Signed in, every role',
};
const cell = (text) => String(text ?? '').replaceAll('|', '\\|').replaceAll(/\s+/g, ' ').trim();
const resolve = (part) => (part?.$ref ? part.$ref.split('/').slice(1).reduce((found, key) => found[key], document) : part);
const json = (value) => ['```json', JSON.stringify(value, null, 2), '```'];
const linkOf = (title) => title.toLowerCase().replaceAll(/[^\w\s-]/g, '').replaceAll(' ', '-');

function describeType(given) {
  const schema = resolve(given) ?? {};
  if (schema.enum) return schema.enum.filter((value) => value !== null).join(', ');
  const limits = [
    schema.minimum === undefined ? '' : `from ${schema.minimum}`,
    schema.maximum === undefined ? '' : `to ${schema.maximum}`,
    schema.default === undefined ? '' : `default ${schema.default}`,
  ].filter(Boolean);
  return [schema.description ?? schema.format ?? [schema.type].flat().filter((type) => type && type !== 'null').join(' or '), ...limits].join(', ');
}

function describe(method, address, operation) {
  const role = operation['x-role'] ?? 'public';
  const lines = [`#### \`${method.toUpperCase()} ${address}\``, '', `${operation.summary}.`, '', operation.description ?? `Access: ${access[role] ?? role}.`, '', `**Role:** ${access[role] ?? role}`, ''];

  const parameters = (operation.parameters ?? []).map(resolve);
  if (parameters.length) {
    lines.push('| Parameter | In | Needed | Value |', '|---|---|---|---|');
    for (const { name, in: place, required, schema, description } of parameters) lines.push(`| \`${name}\` | ${place} | ${required ? 'yes' : 'no'} | ${cell(description ?? describeType(schema))} |`);
    lines.push('');
  }
  const body = operation.requestBody?.content?.['application/json'];
  if (body) lines.push('Request:', '', ...json(body.example ?? body.examples?.[Object.keys(body.examples)[0]]?.value), '');

  for (const [status, given] of Object.entries(operation.responses).filter(([status]) => status < '400')) {
    const content = resolve(given).content ?? {};
    const example = content['application/json']?.example;
    lines.push(example ? `Reply ${status}:` : `Reply ${status}: ${cell(resolve(given).description)}${Object.keys(content).length ? ` (${Object.keys(content).join(', ')})` : ''}`, '');
    if (example) lines.push(...json(example), '');
  }
  const errors = Object.entries(operation.responses).filter(([status]) => status >= '400');
  if (errors.length) {
    lines.push('| Error | Codes |', '|---|---|');
    for (const [status, given] of errors) lines.push(`| ${status} | ${cell(resolve(given).description)} |`);
    lines.push('');
  }
  return lines;
}

const groups = new Map();
for (const [address, methods] of Object.entries(document.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    if (!operation.responses) continue;
    const tag = operation.tags?.[0] ?? 'Other';
    groups.set(tag, [...(groups.get(tag) ?? []), { method, address, operation }]);
  }
}

const text = [
  '# PharmaChoice API',
  '',
  '<!-- Made by `npm run docs:api` from backend/openapi.yaml. Change that file, not this one. -->',
  '',
  `${[...groups.values()].flat().length} endpoints. The same reference, to read and try, is at \`/docs\` of a running API, except on a server for real customers. \`postman/PharmaChoice.postman_collection.json\` has ready requests.`,
  '',
  '- Addresses start with `/api/v1`, except `/health` and `/webhooks`.',
  '- Send the access token as `Authorization: Bearer <token>`. It lasts 15 minutes, and `POST /auth/refresh` gives a new one.',
  '- A success is `{ "success": true, "data": ..., "meta": { "requestId": ... } }`. Long lists have `meta.nextCursor`: send it as `cursor` to get the next page.',
  '- An error is `{ "success": false, "error": { "code": ..., "message": ..., "fields": [...] }, "meta": ... }`. `fields` names the wrong fields of a form.',
  '- Every endpoint can also answer 429 `RATE_LIMITED`. Every endpoint that needs a sign-in can answer 401 `NOT_SIGNED_IN`, and 403 `WRONG_ROLE` for another role.',
  '- Money is text with two decimals in rupees, such as `"143.10"`. Times are in UTC.',
  '',
  '## Overview',
  '',
  ...[...groups].flatMap(([tag, list]) => [
    `### ${tag}`,
    '',
    '| Endpoint | Purpose | Role |',
    '|---|---|---|',
    ...list.map(({ method, address, operation }) => `| [\`${method.toUpperCase()} ${address}\`](#${linkOf(`${method} ${address}`)}) | ${cell(operation.summary)} | ${operation['x-role'] ?? 'public'} |`),
    '',
  ]),
  '## Details',
  '',
  ...[...groups].flatMap(([tag, list]) => [`### ${tag} in detail`, '', ...list.flatMap(({ method, address, operation }) => describe(method, address, operation))]),
].join('\n');

if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('docs/api.md is out of date. Run: npm run docs:api');
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, text);
  console.log(`Wrote ${path.relative(root, target)}`);
}
