import { OrderRow } from '../../components/admin/OrderRow';
import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { useSearchText } from '../../hooks/useSearchText';
import { getOrders } from '../../services/management.service';

/** A choice is either a group of statuses or one status. */
const groups = { attention: 'Needs help', active: 'In progress', finished: 'Finished' };
const statuses = {
  finding_pharmacy: 'Finding a pharmacy',
  no_pharmacy_found: 'No pharmacy found',
  pharmacy_reserved: 'Held by a pharmacy',
  quotation_pending_approval: 'Quotation sent',
  payment_pending: 'Waiting for payment',
  paid: 'Paid',
  delivered: 'Delivered',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

export function OrdersPage() {
  const [filter, change] = useFilters(['q', 'show', 'from', 'to']);
  const { show, ...rest } = filter;
  const [text, setText] = useSearchText(filter.q, (q) => change('q', q));
  const orders = usePages(['admin', 'orders'], getOrders, { ...rest, ...(show in groups ? { group: show } : { status: show }) });
  return (
    <>
      <h1 className="page-title">Orders</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label="Order, name or mobile" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={show} onChange={(event) => change('show', event.target.value)}>
          <option value="">All</option>
          {Object.entries({ ...groups, ...statuses }).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={filter.from} onChange={(event) => change('from', event.target.value)} />
        <TextField label="To" type="date" value={filter.to} onChange={(event) => change('to', event.target.value)} />
      </div>
      <PagedList query={orders} label="Loading orders" empty="No orders here.">
        {(order) => <OrderRow order={order} />}
      </PagedList>
    </>
  );
}
