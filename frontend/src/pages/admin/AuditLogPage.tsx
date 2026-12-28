import { useQuery } from '@tanstack/react-query';
import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { getAdmins, getAudit } from '../../services/management.service';
import type { AuditEntry } from '../../types/admin';
import { formatDateTime } from '../../utils/format';

const entities = {
  request: 'Orders',
  prescription: 'Prescriptions',
  payment: 'Payments',
  refund: 'Refunds',
  settlement: 'Payouts',
  payout_account: 'Bank accounts',
  commission_rule: 'Commission',
  delivery_fee_rule: 'Delivery fees',
  pharmacy: 'Pharmacies',
  pharmacy_document: 'Documents of pharmacies',
  rider: 'Riders',
  rider_document: 'Documents of riders',
  user: 'Accounts',
  medicine: 'Medicines',
  category: 'Categories',
  complaint: 'Complaints',
  announcement: 'Announcements',
  review: 'Reviews',
  setting: 'Settings',
  file: 'Files',
};

/** "rider_document.approved" becomes "Rider document approved". */
const asWords = (code: string) => code.replaceAll(/[._]/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
const show = (value: unknown) => (value === null || value === undefined || value === '' ? 'nothing' : typeof value === 'object' ? JSON.stringify(value) : String(value));

/** Only what is different, or everything when there is nothing to compare with. */
function changesOf({ before = {}, after = {} }: AuditEntry): [name: string, text: string][] {
  return Object.keys({ ...before, ...after })
    .filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]))
    .map((name) => [asWords(name.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)), name in before && name in after ? `${show(before[name])} → ${show(after[name])}` : show(after[name] ?? before[name])]);
}

export function AuditLogPage() {
  const [filter, change] = useFilters(['actorId', 'entity', 'from', 'to']);
  const admins = useQuery({ queryKey: ['admin', 'admins', 'filter'], queryFn: ({ signal }) => getAdmins({ limit: '50' }, signal) });
  const entries = usePages(['admin', 'audit'], getAudit, filter);
  return (
    <>
      <h1 className="page-title">Log</h1>
      <p className="text-muted">Who did what. Nobody can change or delete an entry here.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label="Administrator" value={filter.actorId} onChange={(event) => change('actorId', event.target.value)}>
          <option value="">Everyone</option>
          {admins.data?.items.map((admin) => (
            <option key={admin.id} value={admin.id}>
              {admin.fullName}
            </option>
          ))}
        </SelectField>
        <SelectField label="About" value={filter.entity} onChange={(event) => change('entity', event.target.value)}>
          <option value="">Everything</option>
          {Object.entries(entities).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={filter.from} onChange={(event) => change('from', event.target.value)} />
        <TextField label="To" type="date" value={filter.to} onChange={(event) => change('to', event.target.value)} />
      </div>
      <PagedList query={entries} label="Loading the log" empty="Nothing here.">
        {(entry) => {
          const changes = changesOf(entry);
          return (
            <>
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold">
                  {asWords(entry.action)}
                  {entry.entityName ? `: ${entry.entityName}` : ''}
                </span>
                <span className="text-sm text-muted">{formatDateTime(entry.at)}</span>
              </span>
              {changes.length ? (
                <dl className="flex flex-col gap-0.5 text-sm">
                  {changes.map(([name, text]) => (
                    <div key={name} className="flex flex-wrap gap-x-2">
                      <dt className="text-muted">{name}:</dt>
                      <dd className="min-w-0 break-words">{text}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              <span className="text-sm text-muted">
                By {entry.actorName}
                {entry.ip ? `, from ${entry.ip}` : ''}
              </span>
            </>
          );
        }}
      </PagedList>
    </>
  );
}
