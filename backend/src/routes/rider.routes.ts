import { Router } from 'express';
import { adminDelivery, customerDelivery, pharmacyDelivery, riderController } from '../controllers/rider.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import { accountDecisionBody, payoutAccountBody, settlementQuery } from '../validators/finance.validator.js';
import { decisionBody, pharmacyParams, reasonBody, requestParams } from '../validators/pharmacy.validator.js';
import * as schema from '../validators/rider.validator.js';

// Each is mounted under its role's path, where index.ts has already checked the role.
const order = { params: requestParams };

export function riderRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = riderController(dependencies);
  router.get('/profile', handle.getProfile);
  router.put('/profile', validate({ body: schema.profileBody }), handle.saveProfile);
  router.get('/documents', handle.listDocuments);
  router.post('/documents', validate({ body: schema.documentBody }), handle.addDocument);
  router.post('/submit', handle.submit);
  router.put('/availability', validate({ body: schema.availabilityBody }), handle.setAvailability);
  router.post('/locations', validate({ body: schema.locationsBody }), handle.savePoints);
  router.get('/dashboard', handle.getDashboard);

  const item = { params: schema.assignmentParams };
  router.get('/offers', handle.listOffers);
  router.post('/offers/:assignmentId/accept', validate(item), handle.accept);
  router.post('/offers/:assignmentId/reject', validate({ ...item, body: schema.rejectBody }), handle.reject);
  router.get('/deliveries', validate({ query: schema.deliveriesQuery }), handle.listDeliveries);
  router.get('/deliveries/:assignmentId', validate(item), handle.getDelivery);
  router.post('/deliveries/:assignmentId/start', validate(item), handle.start);
  router.post('/deliveries/:assignmentId/arrive', validate({ ...item, body: schema.placeBody }), handle.arrive);
  router.post('/deliveries/:assignmentId/scan', validate({ ...item, body: schema.scanBody }), handle.scan);
  router.post('/deliveries/:assignmentId/collect', validate(item), handle.collect);
  router.post('/deliveries/:assignmentId/depart', validate(item), handle.depart);
  router.post('/deliveries/:assignmentId/near', validate(item), handle.near);
  router.post('/deliveries/:assignmentId/deliver', validate({ ...item, body: schema.deliverBody }), handle.deliver);
  router.post('/deliveries/:assignmentId/fail', validate({ ...item, body: reasonBody }), handle.fail);
  router.post('/deliveries/:assignmentId/release', validate({ ...item, body: reasonBody }), handle.release);

  router.get('/earnings', handle.getEarnings);
  router.get('/settlements', validate({ query: settlementQuery }), handle.listSettlements);
  router.put('/payout-account', validate({ body: payoutAccountBody }), handle.savePayoutAccount);
  return router;
}

export function customerDeliveryRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = customerDelivery(dependencies);
  router.get('/requests/:requestId/tracking', validate(order), handle.track);
  router.get('/requests/:requestId/delivery-code', validate(order), handle.getCode);
  return router;
}

export function pharmacyDeliveryRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = pharmacyDelivery(dependencies);
  router.get('/orders/:requestId/rider', validate(order), handle.getRider);
  router.post('/orders/:requestId/handover', validate(order), handle.handOver);
  router.post('/orders/:requestId/returned', validate(order), handle.confirmReturn);
  router.get('/qr', handle.getCode);
  router.post('/qr/reissue', validate({ body: reasonBody }), handle.reissueCode);
  return router;
}

export function adminDeliveryRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = adminDelivery(dependencies);
  const rider = { params: schema.riderParams };
  const pharmacy = { params: pharmacyParams };
  const reason = { body: reasonBody };
  router.get('/riders', validate({ query: schema.riderListQuery }), handle.listRiders);
  router.get('/riders/live', handle.listLive);
  router.get('/riders/:riderId', validate(rider), handle.getRider);
  router.patch('/riders/:riderId', validate({ ...rider, body: schema.capacityBody }), handle.setCapacity);
  router.post('/riders/:riderId/decision', validate({ ...rider, body: decisionBody }), handle.decide);
  router.get('/riders/:riderId/payout-accounts', validate(rider), handle.getPayoutAccounts);
  router.post('/riders/:riderId/payout-accounts/decision', validate({ ...rider, body: accountDecisionBody }), handle.decidePayoutAccount);
  router.get('/deliveries', handle.listDeliveries);
  router.post('/requests/:requestId/assign-rider', validate({ ...order, body: schema.assignBody }), handle.assign);
  router.post('/requests/:requestId/verify-pharmacy', validate({ ...order, ...reason }), handle.verifyPharmacy);
  router.post('/requests/:requestId/complete-delivery', validate({ ...order, body: schema.completeBody }), handle.completeDelivery);
  router.post('/requests/:requestId/confirm-return', validate({ ...order, ...reason }), handle.confirmReturn);
  router.get('/pharmacies/:pharmacyId/qr', validate(pharmacy), handle.listCodes);
  router.post('/pharmacies/:pharmacyId/qr', validate({ ...pharmacy, ...reason }), handle.reissueCode);
  router.get('/qr-scans', validate({ query: schema.scanQuery }), handle.listScans);
  return router;
}
