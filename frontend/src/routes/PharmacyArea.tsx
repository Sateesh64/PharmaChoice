import { Navigate, Route, Routes } from 'react-router-dom';
import { PharmacyLayout } from '../layouts/PharmacyLayout';
import { AccountPage } from '../pages/account/AccountPage';
import { BusinessPage } from '../pages/pharmacy/BusinessPage';
import { PharmacyDashboardPage } from '../pages/pharmacy/PharmacyDashboardPage';
import { PharmacyRequestPage } from '../pages/pharmacy/PharmacyRequestPage';
import { PharmacyRequestsPage } from '../pages/pharmacy/PharmacyRequestsPage';
import { QrPage } from '../pages/pharmacy/QrPage';
import { QuotationsPage } from '../pages/pharmacy/QuotationsPage';
import { StockPage } from '../pages/pharmacy/StockPage';
import { ReportsPage } from '../pages/pharmacy/ReportsPage';
import { PayoutsPage } from '../pages/pharmacy/PayoutsPage';
import { ComplaintPage } from '../pages/support/ComplaintPage';
import { HelpPage } from '../pages/support/HelpPage';
import { NotificationsPage } from '../pages/notifications/NotificationsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

/** Everything under /pharmacy. It is a separate download, fetched only by someone with this role. */
export default function PharmacyArea() {
  return (
    <Routes>
      <Route element={<PharmacyLayout />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<PharmacyDashboardPage />} />
        <Route path="requests" element={<PharmacyRequestsPage />} />
        <Route path="requests/:requestId" element={<PharmacyRequestPage />} />
        <Route path="stock" element={<StockPage />} />
        <Route path="quotations" element={<QuotationsPage />} />
        <Route path="rider-code" element={<QrPage />} />
        <Route path="business" element={<BusinessPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="payouts" element={<PayoutsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/:complaintId" element={<ComplaintPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
