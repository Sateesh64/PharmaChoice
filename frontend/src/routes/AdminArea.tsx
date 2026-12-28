import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from '../layouts/AdminLayout';
import { AccountPage } from '../pages/account/AccountPage';
import { AdminDashboardPage } from '../pages/admin/AdminDashboardPage';
import { CataloguePage } from '../pages/admin/CataloguePage';
import { PharmaciesPage } from '../pages/admin/PharmaciesPage';
import { PharmacyPage } from '../pages/admin/PharmacyPage';
import { DeliveriesPage } from '../pages/admin/DeliveriesPage';
import { RiderPage } from '../pages/admin/RiderPage';
import { RidersPage } from '../pages/admin/RidersPage';
import { FeesPage } from '../pages/admin/FeesPage';
import { PaymentsPage } from '../pages/admin/PaymentsPage';
import { PayoutsPage } from '../pages/admin/PayoutsPage';
import { RefundsPage } from '../pages/admin/RefundsPage';
import { OrdersPage } from '../pages/admin/OrdersPage';
import { OrderPage } from '../pages/admin/OrderPage';
import { CustomersPage } from '../pages/admin/CustomersPage';
import { CustomerPage } from '../pages/admin/CustomerPage';
import { DocumentsPage } from '../pages/admin/DocumentsPage';
import { ComplaintsPage } from '../pages/admin/ComplaintsPage';
import { ComplaintPage } from '../pages/admin/ComplaintPage';
import { ReviewsPage } from '../pages/admin/ReviewsPage';
import { ReportsPage } from '../pages/admin/ReportsPage';
import { SettingsPage } from '../pages/admin/SettingsPage';
import { AdminsPage } from '../pages/admin/AdminsPage';
import { AnnouncementsPage } from '../pages/admin/AnnouncementsPage';
import { AuditLogPage } from '../pages/admin/AuditLogPage';
import { NotificationsPage } from '../pages/notifications/NotificationsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

/** Everything under /admin. It is a separate download, fetched only by someone with this role. */
export default function AdminArea() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboardPage />} />
        <Route path="pharmacies" element={<PharmaciesPage />} />
        <Route path="pharmacies/:pharmacyId" element={<PharmacyPage />} />
        <Route path="riders" element={<RidersPage />} />
        <Route path="riders/:riderId" element={<RiderPage />} />
        <Route path="deliveries" element={<DeliveriesPage />} />
        <Route path="medicines" element={<CataloguePage />} />
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="refunds" element={<RefundsPage />} />
        <Route path="payouts" element={<PayoutsPage />} />
        <Route path="fees" element={<FeesPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/:requestId" element={<OrderPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/:userId" element={<CustomerPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="complaints" element={<ComplaintsPage />} />
        <Route path="complaints/:complaintId" element={<ComplaintPage />} />
        <Route path="reviews" element={<ReviewsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="administrators" element={<AdminsPage />} />
        <Route path="log" element={<AuditLogPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
