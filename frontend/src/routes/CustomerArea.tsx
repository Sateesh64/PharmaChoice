import { Navigate, Route, Routes } from 'react-router-dom';
import { CustomerLayout } from '../layouts/CustomerLayout';
import { AccountPage } from '../pages/account/AccountPage';
import { AddressesPage } from '../pages/customer/AddressesPage';
import { CustomerDashboardPage } from '../pages/customer/CustomerDashboardPage';
import { MedicinePage } from '../pages/customer/MedicinePage';
import { MedicinesPage } from '../pages/customer/MedicinesPage';
import { NewRequestPage } from '../pages/customer/NewRequestPage';
import { RequestPage } from '../pages/customer/RequestPage';
import { RequestsPage } from '../pages/customer/RequestsPage';
import { PaymentPage } from '../pages/customer/PaymentPage';
import { PaymentsPage } from '../pages/customer/PaymentsPage';
import { ComplaintPage } from '../pages/support/ComplaintPage';
import { HelpPage } from '../pages/support/HelpPage';
import { NotificationsPage } from '../pages/notifications/NotificationsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

/** Everything under /customer. It is a separate download, fetched only by someone with this role. */
export default function CustomerArea() {
  return (
    <Routes>
      <Route element={<CustomerLayout />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<CustomerDashboardPage />} />
        <Route path="medicines" element={<MedicinesPage />} />
        <Route path="medicines/:medicineId" element={<MedicinePage />} />
        <Route path="new-request" element={<NewRequestPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="requests/:requestId" element={<RequestPage />} />
        <Route path="addresses" element={<AddressesPage />} />
        <Route path="payments/:paymentId" element={<PaymentPage />} />
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/:complaintId" element={<ComplaintPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
