import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { BackLink } from '../../components/common/BackLink';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { statusFor } from '../../components/support/ComplaintHead';
import { ComplaintThread } from '../../components/support/ComplaintThread';
import { useUser } from '../../context/AuthContext';
import { usePollEvery } from '../../context/LiveContext';
import { getComplaint } from '../../services/support.service';
import { complaintCategories, type Complaint } from '../../types/support';

export function ComplaintPage() {
  const { complaintId = '' } = useParams();
  const user = useUser();
  const queryClient = useQueryClient();
  const complaint = useQuery({ queryKey: ['complaint', complaintId], queryFn: ({ signal }) => getComplaint(complaintId, signal), refetchInterval: usePollEvery(30_000) });
  const save = (changed: Complaint) => {
    queryClient.setQueryData(['complaint', complaintId], changed);
    void queryClient.invalidateQueries({ queryKey: ['complaints'] });
  };
  return (
    <>
      <BackLink to={`/${user.roles[0]}/help`}>All messages</BackLink>
      <QueryState query={complaint} label="Loading your complaint">
        {(data) => {
          const { label, tone } = statusFor(data.status, false);
          return (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="page-title">{data.subject}</h1>
                <StatusBadge tone={tone}>{label}</StatusBadge>
              </div>
              <p className="text-muted">
                {complaintCategories[data.category]}
                {data.requestNumber ? `, order ${data.requestNumber}` : ''}
              </p>
              {data.resolution ? <Notice tone="good">How we resolved it: {data.resolution}</Notice> : null}
              <ComplaintThread complaint={data} isAdmin={false} onChanged={save} />
            </>
          );
        }}
      </QueryState>
    </>
  );
}
