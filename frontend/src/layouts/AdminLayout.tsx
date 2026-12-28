import { DeskLayout } from './DeskLayout';
import type { NavItem } from './PhoneLayout';

const groups: Record<string, NavItem[]> = {
  '': [
    { to: '/admin/dashboard', label: 'Overview', icon: 'home' },
    { to: '/admin/orders', label: 'Orders', icon: 'orders' },
    { to: '/admin/deliveries', label: 'Deliveries', icon: 'delivery' },
    { to: '/admin/complaints', label: 'Complaints', icon: 'complaints' },
  ],
  People: [
    { to: '/admin/customers', label: 'Customers', icon: 'people' },
    { to: '/admin/pharmacies', label: 'Pharmacies', icon: 'store' },
    { to: '/admin/riders', label: 'Riders', icon: 'papers' },
    { to: '/admin/documents', label: 'Documents', icon: 'documents' },
    { to: '/admin/reviews', label: 'Reviews', icon: 'star' },
  ],
  Money: [
    { to: '/admin/payments', label: 'Payments', icon: 'payments' },
    { to: '/admin/refunds', label: 'Refunds', icon: 'refunds' },
    { to: '/admin/payouts', label: 'Payouts', icon: 'payouts' },
    { to: '/admin/fees', label: 'Fees', icon: 'fees' },
    { to: '/admin/reports', label: 'Reports', icon: 'reports' },
  ],
  Platform: [
    { to: '/admin/announcements', label: 'Announcements', icon: 'announcements' },
    { to: '/admin/medicines', label: 'Medicines', icon: 'capsule' },
    { to: '/admin/settings', label: 'Settings', icon: 'settings' },
    { to: '/admin/administrators', label: 'Administrators', icon: 'shield' },
    { to: '/admin/log', label: 'Log', icon: 'log' },
    { to: '/admin/account', label: 'Account', icon: 'account' },
  ],
};

export function AdminLayout() {
  return <DeskLayout area="Admin" groups={groups} />;
}
