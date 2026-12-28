import { readFileSync } from 'node:fs';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

interface Operation {
  summary?: string;
  'x-implemented'?: boolean;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** The full approved API is documented, but anything not built yet is marked, so nobody mistakes the plan for a working endpoint. */
export function loadApiDocument(): Record<string, unknown> {
  const document = parse(readFileSync(new URL('../../openapi.yaml', import.meta.url), 'utf8')) as {
    paths: Record<string, Partial<Record<(typeof METHODS)[number], Operation>>>;
  } & Record<string, unknown>;
  for (const path of Object.values(document.paths)) {
    for (const method of METHODS) {
      const operation = path[method];
      if (operation && !operation['x-implemented']) operation.summary = `[Planned] ${operation.summary ?? ''}`;
    }
  }
  return document;
}

export function docsRoutes(): Router {
  const router = Router();
  const document = loadApiDocument();
  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.use('/', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'PharmaChoice API' }));
  return router;
}
