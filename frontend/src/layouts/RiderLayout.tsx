import { RiderWorkProvider } from '../context/RiderWorkContext';
import { PhoneLayout, type NavItem } from './PhoneLayout';

const items: NavItem[] = [
  { to: '/rider/dashboard', label: 'Home', icon: 'home' },
  { to: '/rider/deliveries', label: 'Deliveries', icon: 'delivery' },
  { to: '/rider/earnings', label: 'Earnings', icon: 'earnings' },
  { to: '/rider/registration', label: 'Papers', icon: 'papers' },
  { to: '/rider/account', label: 'Account', icon: 'account' },
];

export function RiderLayout() {
  return (
    <RiderWorkProvider>
      <PhoneLayout area="Rider" items={items} />
    </RiderWorkProvider>
  );
}
