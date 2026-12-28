import { Navigate, Route, Routes } from 'react-router-dom';
import { RiderLayout } from '../layouts/RiderLayout';
import { AccountPage } from '../pages/account/AccountPage';
import { DeliveriesPage } from '../pages/rider/DeliveriesPage';
import { DeliveryPage } from '../pages/rider/DeliveryPage';
import { EarningsPage } from '../pages/rider/EarningsPage';
import { RegistrationPage } from '../pages/rider/RegistrationPage';
import { RiderDashboardPage } from '../pages/rider/RiderDashboardPage';
import { ComplaintPage } from '../pages/support/ComplaintPage';
import { HelpPage } from '../pages/support/HelpPage';
import { NotificationsPage } from '../pages/notifications/NotificationsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

/** Everything under /rider. It is a separate download, fetched only by someone with this role. */
export default function RiderArea() {
  return (
    <Routes>
      <Route element={<RiderLayout />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<RiderDashboardPage />} />
        <Route path="deliveries" element={<DeliveriesPage />} />
        <Route path="deliveries/:deliveryId" element={<DeliveryPage />} />
        <Route path="earnings" element={<EarningsPage />} />
        <Route path="registration" element={<RegistrationPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/:complaintId" element={<ComplaintPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
