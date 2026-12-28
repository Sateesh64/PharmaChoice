import { useSearchParams } from 'react-router-dom';
import { LoadMore } from '../../components/common/LoadMore';
import { QueryState } from '../../components/common/QueryState';
import { Tabs } from '../../components/common/Tabs';
import { DeliveryLink } from '../../components/rider/DeliveryLink';
import { usePages } from '../../hooks/usePages';
import { getDeliveries } from '../../services/rider.service';

const tabs = { active: 'Active', completed: 'Completed', cancelled: 'Given up' };
type Tab = keyof typeof tabs;
const empty: Record<Tab, string> = {
  active: 'You have no delivery at the moment.',
  completed: 'No completed deliveries yet.',
  cancelled: 'You have not given up any delivery.',
};

export function DeliveriesPage() {
  const asked = useSearchParams()[0].get('tab') ?? '';
  const tab = asked in tabs ? (asked as Tab) : 'active';
  const deliveries = usePages(['rider', 'deliveries'], getDeliveries, { status: tab });
  return (
    <>
      <h1 className="page-title">Deliveries</h1>
      <Tabs label="Kinds of deliveries" tabs={tabs} current={tab} />
      <QueryState query={deliveries} label="Loading your deliveries">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? list.map((delivery) => <DeliveryLink key={delivery.id} delivery={delivery} />) : <p className="text-muted">{empty[tab]}</p>;
        }}
      </QueryState>
      <LoadMore query={deliveries} />
    </>
  );
}
