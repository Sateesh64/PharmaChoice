import { Router } from 'express';
import { live, ready } from '../controllers/health.controller.js';
import type { Dependencies } from '../types/dependencies.js';

export function healthRoutes(dependencies: Dependencies): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/live', live);
  router.get('/', ready(dependencies));
  return router;
}
