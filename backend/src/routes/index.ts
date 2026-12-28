import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/authenticate.js';
import type { Role } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { adminRoutes } from './admin.routes.js';
import { accountRoutes, authRoutes } from './auth.routes.js';
import { catalogueRoutes } from './catalogue.routes.js';
import { customerRoutes, pharmacyDirectoryRoutes } from './customer.routes.js';
import { fileRoutes } from './file.routes.js';
import { adminFinanceRoutes, customerFinanceRoutes, pharmacyFinanceRoutes } from './finance.routes.js';
import { managementRoutes, pharmacyReportRoutes } from './management.routes.js';
import { announcementRoutes, chatRoutes, notificationRoutes, pushRoutes } from './notification.routes.js';
import { pharmacyRoutes } from './pharmacy.routes.js';
import { adminDeliveryRoutes, customerDeliveryRoutes, pharmacyDeliveryRoutes, riderRoutes } from './rider.routes.js';
import { adminSupportRoutes, complaintRoutes } from './support.routes.js';

const roles: Role[] = ['customer', 'pharmacy', 'rider', 'admin'];

export function apiRoutes(dependencies: Dependencies): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store'); // replies are personal
    next();
  });
  router.use('/auth', authRoutes(dependencies));
  router.use('/me/push-token', pushRoutes(dependencies));
  router.use('/me', accountRoutes(dependencies));
  router.use(catalogueRoutes(dependencies));
  router.use('/files', fileRoutes(dependencies));
  router.use('/complaints', complaintRoutes(dependencies));
  router.use('/notifications', notificationRoutes(dependencies));
  router.use('/requests', chatRoutes(dependencies));

  // Everything under a role's path is guarded here, so a later module cannot forget the check.
  // Each module adds its routes after the loop.
  for (const role of roles) router.use(`/${role}`, authenticate(dependencies), requireRole(role));
  router.use('/customer', customerRoutes(dependencies), customerFinanceRoutes(dependencies), customerDeliveryRoutes(dependencies));
  router.use('/pharmacy', pharmacyRoutes(dependencies), pharmacyFinanceRoutes(dependencies), pharmacyDeliveryRoutes(dependencies), pharmacyReportRoutes(dependencies));
  router.use('/rider', riderRoutes(dependencies));
  router.use('/admin', adminRoutes(dependencies), adminFinanceRoutes(dependencies), adminDeliveryRoutes(dependencies), managementRoutes(dependencies), adminSupportRoutes(dependencies), announcementRoutes(dependencies));
  router.use('/pharmacies', authenticate(dependencies), requireRole('customer'), pharmacyDirectoryRoutes(dependencies));
  return router;
}
