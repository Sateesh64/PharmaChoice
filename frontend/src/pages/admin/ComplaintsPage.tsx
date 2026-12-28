import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { ComplaintHead, priorityWords, statusWords } from '../../components/support/ComplaintHead';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { getComplaints } from '../../services/support.service';

export function ComplaintsPage() {
  const [filter, change] = useFilters(['status', 'priority']);
  const status = filter.status || 'unfinished';
  const complaints = usePages(['admin', 'complaints'], getComplaints, { priority: filter.priority, status: status === 'all' ? '' : status });
  return (
    <>
      <h1 className="page-title">Complaints</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <SelectField label="Show" value={status} onChange={(event) => change('status', event.target.value)}>
          <option value="unfinished">Not finished</option>
          <option value="all">All</option>
          {Object.entries(statusWords).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label="Priority" value={filter.priority} onChange={(event) => change('priority', event.target.value)}>
          <option value="">All</option>
          {Object.entries(priorityWords).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={complaints} label="Loading complaints" empty="No complaints here.">
        {(complaint) => <ComplaintHead complaint={complaint} to={`/admin/complaints/${complaint.id}`} />}
      </PagedList>
    </>
  );
}
