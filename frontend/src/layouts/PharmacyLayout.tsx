import { DeskLayout } from './DeskLayout';
import type { NavItem } from './PhoneLayout';

const groups: Record<string, NavItem[]> = {
  '': [
    { to: '/pharmacy/dashboard', label: 'Home', icon: 'home' },
    { to: '/pharmacy/requests', label: 'Requests', icon: 'requests' },
    { to: '/pharmacy/stock', label: 'Stock', icon: 'stock' },
    { to: '/pharmacy/quotations', label: 'Quotations', icon: 'quotation' },
    { to: '/pharmacy/payouts', label: 'Payouts', icon: 'payouts' },
    { to: '/pharmacy/reports', label: 'Reports', icon: 'reports' },
    { to: '/pharmacy/rider-code', label: 'Rider code', icon: 'qr' },
    { to: '/pharmacy/business', label: 'Business', icon: 'store' },
    { to: '/pharmacy/help', label: 'Help', icon: 'help' },
    { to: '/pharmacy/account', label: 'Account', icon: 'account' },
  ],
};

export function PharmacyLayout() {
  return <DeskLayout area="Pharmacy" groups={groups} />;
}
