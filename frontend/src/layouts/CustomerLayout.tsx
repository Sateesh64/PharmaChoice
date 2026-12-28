import { RequestDraftProvider, useRequestDraft } from '../context/RequestDraftContext';
import { PhoneLayout } from './PhoneLayout';

function Layout() {
  const { items } = useRequestDraft().draft;
  return (
    <PhoneLayout
      area="Customer"
      items={[
        { to: '/customer/dashboard', label: 'Home', icon: 'home' },
        { to: '/customer/medicines', label: 'Search', icon: 'search' },
        { to: '/customer/new-request', label: items.length ? `List (${items.length})` : 'List', icon: 'list' },
        { to: '/customer/requests', label: 'Orders', icon: 'orders' },
        { to: '/customer/account', label: 'Account', icon: 'account' },
      ]}
    />
  );
}

export function CustomerLayout() {
  return (
    <RequestDraftProvider>
      <Layout />
    </RequestDraftProvider>
  );
}
