import { Router } from 'express';
import { managementController } from '../controllers/management.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/management.validator.js';

/** Mounted under /admin, where index.ts has already checked the role. */
export function managementRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = managementController(dependencies);
  router.get('/dashboard', validate({ query: schema.overviewQuery }), handle.getOverview);

  const user = { params: schema.userParams };
  router.get('/customers', validate({ query: schema.peopleQuery }), handle.listCustomers);
  router.get('/customers/:userId', validate(user), handle.getCustomer);
  router.patch('/users/:userId/status', validate({ ...user, body: schema.userStatusBody }), handle.setUserStatus);
  router.get('/admins', validate({ query: schema.peopleQuery }), handle.listAdmins);
  router.post('/admins', validate({ body: schema.inviteBody }), handle.inviteAdmin);
  router.delete('/admins/:userId/invitation', validate(user), handle.withdrawInvitation);
  router.get('/documents', validate({ query: schema.documentQuery }), handle.listDocuments);

  const order = { params: schema.orderParams };
  router.get('/requests', validate({ query: schema.orderQuery }), handle.listOrders);
  router.get('/requests/:requestId', validate(order), handle.getOrder);
  router.post('/requests/:requestId/release-reservation', validate({ ...order, body: schema.reasonBody }), handle.releaseReservation);

  router.get('/reports/:report', validate({ params: schema.adminReportParams, query: schema.reportOptions }), handle.getAdminReport);
  router.get('/settings', handle.listSettings);
  router.patch('/settings/:key', validate({ params: schema.settingParams, body: schema.settingBody }), handle.changeSetting);
  router.get('/audit-logs', validate({ query: schema.auditQuery }), handle.listAudit);
  return router;
}

/** Mounted under /pharmacy. A pharmacy sees only its own numbers. */
export function pharmacyReportRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const options = { params: schema.pharmacyReportParams, query: schema.reportOptions };
  router.get('/reports/:report', validate(options), managementController(dependencies).getPharmacyReport);
  return router;
}
