import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../../components/common/BackLink';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { priorityWords, statusWords } from '../../components/support/ComplaintHead';
import { ComplaintThread } from '../../components/support/ComplaintThread';
import { usePollEvery } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import { getAdmins } from '../../services/management.service';
import { getComplaint, manageComplaint } from '../../services/support.service';
import { complaintCategories, type Complaint, type ComplaintChange } from '../../types/support';
import { formatPhone } from '../../utils/format';

function Manage({ complaint, onChanged }: { complaint: Complaint; onChanged: (complaint: Complaint) => void }) {
  const [ending, setEnding] = useState<'resolved' | 'closed'>();
  const admins = useQuery({ queryKey: ['admin', 'admins', 'active'], queryFn: ({ signal }) => getAdmins({ status: 'active', limit: '50' }, signal) });
  const change = useMutation({ mutationFn: (body: ComplaintChange) => manageComplaint(complaint.id, body), onSuccess: onChanged });
  const isEnded = complaint.status === 'resolved' || complaint.status === 'closed';
  return (
    <Card title="Work on it">
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Assigned to"
          value={complaint.assignedTo?.id ?? ''}
          disabled={change.isPending}
          onChange={(event) => change.mutate({ assignedTo: event.target.value })}
        >
          {complaint.assignedTo ? null : <option value="">Nobody</option>}
          {admins.data?.items.map((admin) => (
            <option key={admin.id} value={admin.id}>
              {admin.fullName}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Priority"
          value={complaint.priority}
          disabled={change.isPending}
          onChange={(event) => change.mutate({ priority: event.target.value as Complaint['priority'] })}
        >
          {Object.entries(priorityWords).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      {change.isError ? <ErrorState error={toApiError(change.error)} /> : null}
      <div className="flex flex-wrap gap-3">
        {isEnded ? (
          <Button look="secondary" disabled={change.isPending} onClick={() => change.mutate({ status: 'in_progress' })}>
            Open it again
          </Button>
        ) : (
          <Button onClick={() => setEnding('resolved')}>Resolve</Button>
        )}
        {complaint.status === 'closed' ? null : (
          <Button look="danger" onClick={() => setEnding('closed')}>
            Close for good
          </Button>
        )}
      </div>
      {ending ? (
        <ReasonDialog
          title={ending === 'resolved' ? 'Resolve this complaint?' : 'Close this complaint for good?'}
          message={ending === 'resolved' ? 'The person gets an email and can still answer for 7 days.' : 'The person gets an email and can no longer answer.'}
          label="How it was resolved. The person reads this"
          confirmLabel={ending === 'resolved' ? 'Resolve' : 'Close'}
          onConfirm={async (resolution) => onChanged(await manageComplaint(complaint.id, { status: ending, resolution }))}
          onClose={() => setEnding(undefined)}
        />
      ) : null}
    </Card>
  );
}

export function ComplaintPage() {
  const { complaintId = '' } = useParams();
  const queryClient = useQueryClient();
  const complaint = useQuery({ queryKey: ['admin', 'complaint', complaintId], queryFn: ({ signal }) => getComplaint(complaintId, signal), refetchInterval: usePollEvery(30_000) });
  const save = (changed: Complaint) => {
    queryClient.setQueryData(['admin', 'complaint', complaintId], changed);
    void queryClient.invalidateQueries({ queryKey: ['admin', 'complaints'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
  };
  return (
    <>
      <BackLink to="/admin/complaints">All complaints</BackLink>
      <QueryState query={complaint} label="Loading the complaint">
        {(data) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="page-title">{data.subject}</h1>
              <StatusBadge tone={statusWords[data.status].tone}>{statusWords[data.status].label}</StatusBadge>
            </div>
            <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
              <ComplaintThread complaint={data} isAdmin onChanged={save} />
              <div className="flex flex-col gap-4">
                <Card title="About">
                  <p>{complaintCategories[data.category]}</p>
                  {data.raisedBy ? (
                    <p>
                      From {data.raisedBy.name} ({data.raisedBy.role}){data.raisedBy.phone ? `, ${formatPhone(data.raisedBy.phone)}` : ''}
                      {data.raisedBy.email ? `, ${data.raisedBy.email}` : ''}
                    </p>
                  ) : null}
                  {data.requestId ? (
                    <Link to={`/admin/orders/${data.requestId}`} className="flex min-h-11 items-center self-start text-link">
                      Order {data.requestNumber}
                    </Link>
                  ) : (
                    <p className="text-muted">Not about an order.</p>
                  )}
                  {data.resolution ? <p>Resolved: {data.resolution}</p> : null}
                </Card>
                <Manage complaint={data} onChanged={save} />
              </div>
            </div>
          </>
        )}
      </QueryState>
    </>
  );
}
