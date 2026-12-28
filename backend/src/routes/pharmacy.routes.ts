import { Router } from 'express';
import { pharmacyController } from '../controllers/pharmacy.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/pharmacy.validator.js';

/** Mounted under /pharmacy, where index.ts has already checked the role. Approval is checked in the services. */
export function pharmacyRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = pharmacyController(dependencies);

  router.get('/profile', handle.getProfile);
  router.put('/profile', validate({ body: schema.profileBody }), handle.saveProfile);
  router.get('/documents', handle.listDocuments);
  router.post('/documents', validate({ body: schema.documentBody }), handle.addDocument);
  router.post('/submit', handle.submit);
  router.put('/accepting-requests', validate({ body: schema.acceptingBody }), handle.setAccepting);
  router.get('/dashboard', handle.getDashboard);

  const item = { params: schema.stockParams };
  router.get('/inventory', validate({ query: schema.stockQuery }), handle.searchStock);
  router.post('/inventory', validate({ body: schema.stockBody }), handle.addStock);
  router.patch('/inventory/:itemId', validate({ ...item, body: schema.stockEditBody }), handle.editStock);
  router.delete('/inventory/:itemId', validate(item), handle.archiveStock);
  router.put('/inventory/:itemId/batches', validate({ ...item, body: schema.batchBody }), handle.setBatch);
  router.post('/medicines', validate({ body: schema.proposalBody }), handle.propose);

  const request = { params: schema.requestParams };
  const reservation = { params: schema.reservationParams };
  const quotation = { params: schema.quotationParams };
  const reason = { body: schema.reasonBody };
  router.get('/requests', validate({ query: schema.inboxQuery }), handle.listRequests);
  router.get('/requests/:requestId', validate(request), handle.getRequest);
  router.post('/requests/:requestId/reserve', validate(request), handle.reserve);
  router.post('/requests/:requestId/decline', validate({ ...request, ...reason }), handle.decline);
  router.post('/reservations/:reservationId/start-review', validate(reservation), handle.startReview);
  router.post('/reservations/:reservationId/release', validate({ ...reservation, ...reason }), handle.release);
  router.post(
    '/reservations/:reservationId/prescriptions/:prescriptionId/review',
    validate({ params: schema.reviewParams, body: schema.reviewBody }),
    handle.reviewPrescription,
  );
  router.post('/reservations/:reservationId/quotations', validate({ ...reservation, body: schema.quotationBody }), handle.createDraft);
  router.get('/quotations', validate({ query: schema.quotationQuery }), handle.listQuotations);
  router.put('/quotations/:quotationId', validate({ ...quotation, body: schema.quotationBody }), handle.editDraft);
  router.post('/quotations/:quotationId/submit', validate(quotation), handle.submitQuotation);
  router.post('/quotations/:quotationId/revise', validate({ ...quotation, body: schema.revisionBody }), handle.revise);
  return router;
}
