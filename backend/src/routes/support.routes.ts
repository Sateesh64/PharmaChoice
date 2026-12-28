import { Router } from 'express';
import { supportController } from '../controllers/support.controller.js';
import { authenticate, requireRole } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/support.validator.js';

/** Mounted at /complaints. Administrators answer complaints, but do not make them. The service shows a complaint only to its owner and to administrators. */
export function complaintRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = supportController(dependencies);
  const complaint = { params: schema.complaintParams };
  const own = requireRole('customer', 'pharmacy', 'rider');
  router.use(authenticate(dependencies));
  router.get('/', own, validate({ query: schema.complaintPage }), handle.listOwn);
  router.post('/', own, validate({ body: schema.complaintBody }), handle.raise);
  router.get('/:complaintId', validate(complaint), handle.getComplaint);
  router.post('/:complaintId/messages', validate({ ...complaint, body: schema.complaintReplyBody }), handle.reply);
  return router;
}

/** Mounted under /admin, where index.ts has already checked the role. */
export function adminSupportRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = supportController(dependencies);
  router.get('/complaints', validate({ query: schema.adminComplaintQuery }), handle.listComplaints);
  router.patch('/complaints/:complaintId', validate({ params: schema.complaintParams, body: schema.complaintEditBody }), handle.manageComplaint);
  router.get('/reviews', validate({ query: schema.adminReviewQuery }), handle.listReviews);
  router.patch('/reviews/:reviewId', validate({ params: schema.reviewParams, body: schema.reviewHideBody }), handle.hideReview);
  return router;
}
