import { Router } from 'express';
import { customerController } from '../controllers/customer.controller.js';
import { supportController } from '../controllers/support.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/customer.validator.js';
import * as offer from '../validators/pharmacy.validator.js';
import * as request from '../validators/request.validator.js';
import * as support from '../validators/support.validator.js';

/** Mounted under /customer, where index.ts has already checked the role. */
export function customerRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = customerController(dependencies);

  const address = { params: schema.addressParams };
  router.get('/addresses', handle.listAddresses);
  router.post('/addresses', validate({ body: schema.addressBody }), handle.addAddress);
  router.patch('/addresses/:addressId', validate({ ...address, body: schema.addressEditBody }), handle.editAddress);
  router.delete('/addresses/:addressId', validate(address), handle.removeAddress);

  const one = { params: request.requestParams };
  router.post('/requests', validate({ body: request.requestBody }), handle.submitRequest);
  router.get('/requests', validate({ query: request.requestQuery }), handle.listRequests);
  router.get('/requests/:requestId', validate(one), handle.getRequest);
  router.post('/requests/:requestId/prescriptions', validate({ ...one, body: request.prescriptionBody }), handle.addPrescription);
  router.post('/requests/:requestId/change-pharmacy', validate({ ...one, body: request.pharmacyChoiceBody }), handle.changePharmacy);
  router.post('/requests/:requestId/cancel', validate({ ...one, body: request.cancelBody }), handle.cancelRequest);
  router.post('/requests/:requestId/reorder', validate(one), handle.getReorderDraft);
  router.post('/requests/:requestId/reviews', validate({ ...one, body: support.reviewBody }), supportController(dependencies).review);
  router.get('/requests/:requestId/quotations', validate(one), handle.listQuotations);

  const quotation = { params: offer.quotationParams };
  router.post(
    '/quotations/:quotationId/substitutions/:itemId',
    validate({ params: offer.substituteParams, body: offer.substituteBody }),
    handle.decideSubstitute,
  );
  router.post('/quotations/:quotationId/accept', validate({ ...quotation, body: offer.acceptBody }), handle.acceptQuotation);
  router.post('/quotations/:quotationId/reject', validate({ ...quotation, body: offer.reasonBody }), handle.rejectQuotation);
  return router;
}

/** Mounted at /pharmacies. The list depends on the customer's own address, so it is not public. */
export function pharmacyDirectoryRoutes(dependencies: Dependencies): Router {
  const router = Router();
  router.get('/', validate({ query: schema.pharmacyQuery }), customerController(dependencies).listPharmacies);
  router.get('/:pharmacyId', validate({ params: support.pharmacyParams }), supportController(dependencies).getPharmacy);
  return router;
}
