import { execFileSync } from 'node:child_process';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorHandler, routeNotFound } from '../../src/middlewares/errorHandler.js';
import { requestLog } from '../../src/middlewares/requestLog.js';
import { validate } from '../../src/middlewares/validate.js';
import { loadApiDocument } from '../../src/routes/docs.routes.js';
import { sendData } from '../../src/utils/respond.js';

const app = express();
app.use(requestLog);
app.use(express.json({ limit: '1kb' }));
app.post('/echo', validate({ body: z.strictObject({ name: z.string().min(2) }) }), (_req, res) => {
  sendData(res, res.locals.input.body, { status: 201 });
});
app.get('/crash', async () => {
  throw new Error('password=hunter2 at db.internal');
});
app.use(routeNotFound);
app.use(errorHandler);

describe('replies', () => {
  it('wraps success with a request ID that matches the header', async () => {
    const res = await request(app).post('/echo').send({ name: 'Asha' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ success: true, data: { name: 'Asha' } });
    expect(res.body.meta.requestId).toBe(res.headers['x-request-id']);
  });

  it('names each wrong field and refuses unknown ones', async () => {
    const res = await request(app).post('/echo').send({ name: 'A', role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.fields.map((problem: { field: string }) => problem.field)).toEqual(['name', 'body']);
  });

  it('explains bad JSON, a large body and a missing address', async () => {
    const bad = await request(app).post('/echo').set('Content-Type', 'application/json').send('{');
    expect([bad.status, bad.body.error.code]).toEqual([400, 'INVALID_JSON']);
    const large = await request(app).post('/echo').send({ name: 'x'.repeat(2000) });
    expect([large.status, large.body.error.code]).toEqual([413, 'BODY_TOO_LARGE']);
    const missing = await request(app).get('/nowhere');
    expect([missing.status, missing.body.error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('never shows internal details to the caller', async () => {
    const res = await request(app).get('/crash');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/hunter2|db\.internal|stack/);
  });
});

describe('API document', () => {
  it('describes only endpoints that are built', () => {
    const { paths } = loadApiDocument() as { paths: Record<string, Record<string, { summary?: string }>> };
    const summaries = Object.values(paths).flatMap((methods) => Object.values(methods).flatMap(({ summary }) => summary ?? []));
    expect(summaries.length).toBeGreaterThan(190);
    expect(summaries.filter((summary) => summary.startsWith('[Planned]'))).toEqual([]);
  });

  it('is the source of docs/api.md, which is up to date', () => {
    const script = path.resolve(import.meta.dirname, '../../../scripts/apiDocs.mjs');
    expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
