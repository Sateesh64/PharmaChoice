import { Router } from 'express';
import { adminController } from '../controllers/admin.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as management from '../validators/management.validator.js';
import * as schema from '../validators/pharmacy.validator.js';

/** Mounted under /admin, where index.ts has already checked the role. The rest is in management, finance, rider and support routes. */
export function adminRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = adminController(dependencies);
  const pharmacy = { params: schema.pharmacyParams };
  router.get('/pharmacies', validate({ query: schema.pharmacyListQuery }), handle.listPharmacies);
  router.get('/pharmacies/:pharmacyId', validate(pharmacy), handle.getPharmacy);
  router.post('/pharmacies/:pharmacyId/decision', validate({ ...pharmacy, body: schema.decisionBody }), handle.decide);
  router.post(
    '/documents/:owner/:documentId/review',
    validate({ params: schema.documentParams, body: schema.documentReviewBody }),
    handle.reviewDocument,
  );
  router.get('/medicines', validate({ query: schema.catalogueQuery }), handle.listMedicines);
  router.patch('/medicines/:medicineId', validate({ params: schema.medicineParams, body: management.medicineEditBody }), handle.editMedicine);
  router.post('/medicines', validate({ body: management.medicineBody }), handle.addMedicine);
  router.get('/medicine-categories', handle.listCategories);
  router.post('/medicine-categories', validate({ body: management.categoryBody }), handle.addCategory);
  router.patch('/medicine-categories/:categoryId', validate({ params: management.categoryParams, body: management.categoryEditBody }), handle.editCategory);
  return router;
}
