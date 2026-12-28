import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getPharmacyCodes, reissueCodeByAdmin } from '../../services/rider.service';
import { formatDateTime } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { QueryState } from '../common/QueryState';
import { StatusBadge } from '../common/StatusBadge';
import { ReasonDialog } from '../modals/ReasonDialog';

const words = {
  active: { label: 'In use', tone: 'good' },
  expired: { label: 'Expired', tone: 'bad' },
  revoked: { label: 'Replaced', tone: 'bad' },
} as const;

/** The codes a pharmacy had. The picture itself is shown only to the pharmacy. */
export function QrCodes({ pharmacyId, isApproved }: { pharmacyId: string; isApproved: boolean }) {
  const queryClient = useQueryClient();
  const key = ['admin', 'pharmacy-codes', pharmacyId];
  const codes = useQuery({ queryKey: key, queryFn: ({ signal }) => getPharmacyCodes(pharmacyId, signal) });
  const [isAsking, setIsAsking] = useState(false);
  return (
    <Card title="Code for riders">
      <QueryState query={codes} label="Loading the codes">
        {(list) =>
          list.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {list.map((code) => (
                <li key={code.issuedAt} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>
                    Made {formatDateTime(code.issuedAt)}.{' '}
                    {code.revokedAt ? `Replaced ${formatDateTime(code.revokedAt)}${code.revokedReason ? `: ${code.revokedReason}` : ''}` : `Works until ${formatDateTime(code.expiresAt)}`}
                  </span>
                  <StatusBadge tone={words[code.status].tone}>{words[code.status].label}</StatusBadge>
                </li>
              ))}
            </ul>
          ) : (
            <p>{isApproved ? 'The code is made when the pharmacy first opens it.' : 'The pharmacy gets a code when it is approved.'}</p>
          )
        }
      </QueryState>
      {isApproved ? (
        <Button look="secondary" className="self-start" onClick={() => setIsAsking(true)}>
          Replace the code
        </Button>
      ) : null}
      {isAsking ? (
        <ReasonDialog
          title="Replace the code of this pharmacy?"
          message="The old code stops working at once. The pharmacy must print the new one before a rider can collect."
          label="Reason"
          confirmLabel="Replace the code"
          onConfirm={async (reason) => queryClient.setQueryData(key, await reissueCodeByAdmin(pharmacyId, reason))}
          onClose={() => setIsAsking(false)}
        />
      ) : null}
    </Card>
  );
}
