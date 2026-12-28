import { Link } from 'react-router-dom';
import { AccountBadge, accountStatuses } from '../../components/admin/AccountStatus';
import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { useSearchText } from '../../hooks/useSearchText';
import { getCustomers } from '../../services/management.service';
import { formatDateTime, formatPhone } from '../../utils/format';

export function CustomersPage() {
  const [filter, change] = useFilters(['q', 'status']);
  const [text, setText] = useSearchText(filter.q, (q) => change('q', q));
  const customers = usePages(['admin', 'customers'], getCustomers, filter);
  return (
    <>
      <h1 className="page-title">Customers</h1>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Name, mobile number or email" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={filter.status} onChange={(event) => change('status', event.target.value)}>
          <option value="">All</option>
          {accountStatuses.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={customers} label="Loading customers" empty="No customer matches this.">
        {(customer) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <Link to={`/admin/customers/${customer.id}`} className="flex min-h-11 items-center text-link">
                {customer.fullName}
              </Link>
              <AccountBadge status={customer.status} />
            </span>
            <span>{[customer.phone && formatPhone(customer.phone), customer.email].filter(Boolean).join(', ') || 'No contacts'}</span>
            <span className="text-sm text-muted">Since {formatDateTime(customer.createdAt)}</span>
          </>
        )}
      </PagedList>
    </>
  );
}
