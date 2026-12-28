import { Router } from 'express';
import { catalogueController } from '../controllers/catalogue.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/customer.validator.js';

/** Open to everyone, because it holds nothing about any person. */
export function catalogueRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = catalogueController(dependencies);
  const params = validate({ params: schema.medicineParams });
  router.get('/medicines', validate({ query: schema.medicineQuery }), handle.search);
  router.get('/medicines/suggestions', validate({ query: schema.suggestionQuery }), handle.suggest);
  router.get('/medicines/:medicineId', params, handle.get);
  router.get('/medicines/:medicineId/alternatives', params, handle.alternatives);
  router.get('/medicines/:medicineId/image', params, handle.image);
  router.get('/medicine-categories', handle.categories);
  router.get('/service-areas', handle.areas);
  return router;
}
