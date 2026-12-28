import { Router } from 'express';
import { fileController } from '../controllers/file.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/customer.validator.js';

export function fileRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = fileController(dependencies);
  const params = validate({ params: schema.fileParams });
  router.use(authenticate(dependencies));
  router.post('/', validate({ body: schema.uploadBody }), handle.start);
  router.post('/:fileId/complete', params, handle.finish);
  router.get('/:fileId/link', params, handle.link);
  return router;
}
