import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Decisions } from '../../components/admin/Decisions';
import { DocumentReview } from '../../components/admin/DocumentReview';
import { PayoutAccounts } from '../../components/admin/PayoutAccounts';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { toApiError } from '../../services/apiClient';
import { decideRider, getRider, reviewRiderDocument, setRiderCapacity } from '../../services/rider.service';
import { riderDocumentNames, vehicleNames, type AdminDelivery, type Rider, type RiderFile } from '../../types/rider';
import { formatDate, formatDateTime, formatMoney, formatPhone } from '../../utils/format';

function Facts({ rider }: { rider: Rider }) {
  const facts: [string, string | undefined][] = [
    ['Mobile number', rider.phone && formatPhone(rider.phone)],
    ['Email', rider.email],
    ['Area', rider.areaName],
    ['Address', rider.address],
    ['Vehicle', [vehicleNames[rider.vehicleType], rider.vehicleNumber].filter(Boolean).join(' ')],
    [
      'Driving licence',
      rider.licenceLast4 && rider.licenceExpiresOn && `Ends in ${rider.licenceLast4}, valid until ${formatDate(rider.licenceExpiresOn)}${rider.isLicenceCurrent ? '' : ' (expired)'}`,
    ],
  ];
  return (
    <Card title="Details">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="break-words">{value || 'Not given'}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Capacity({ rider, refresh }: { rider: Rider; refresh: () => Promise<unknown> }) {
  const save = useMutation({ mutationFn: (count: number) => setRiderCapacity(rider.id, count), onSettled: refresh });
  return (
    <div className="max-w-xs">
      <SelectField label="Deliveries at the same time, at most" value={rider.maxActiveDeliveries} disabled={save.isPending} onChange={(event) => save.mutate(Number(event.target.value))}>
        {[1, 2, 3, 4, 5].map((count) => (
          <option key={count}>{count}</option>
        ))}
      </SelectField>
      {save.isError ? <ErrorState error={toApiError(save.error)} /> : null}
    </div>
  );
}

function Deliveries({ title, list }: { title: string; list: AdminDelivery[] }) {
  if (!list.length) return null;
  return (
    <>
      <h3 className="font-semibold">{title}</h3>
      <ul className="flex flex-col divide-y divide-line">
        {list.map((delivery) => (
          <li key={delivery.id} className="flex flex-col gap-0.5 py-2.5">
            <span>
              <span className="font-semibold">{delivery.requestNumber}</span>, {delivery.pharmacyName} to {delivery.dropArea}
            </span>
            <span className="text-sm text-muted">
              {delivery.status === 'accepted' ? delivery.orderStatusLabel : (delivery.reason ?? formatMoney(delivery.earning))}. {formatDateTime(delivery.endedAt ?? delivery.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Work({ file, refresh }: { file: RiderFile; refresh: () => Promise<unknown> }) {
  const { profile, work } = file;
  return (
    <Card title="Work">
      <p>
        {profile.isOnline ? 'Online now. ' : 'Offline. '}
        {work.completed} deliveries completed, {work.cancelled} given up, {profile.offersAccepted} of {profile.offersReceived} offers accepted.
      </p>
      <Capacity rider={profile} refresh={refresh} />
      <Deliveries title="Now" list={file.active} />
      <Deliveries title="Last completed" list={file.completed} />
      <Deliveries title="Last given up" list={file.cancelled} />
    </Card>
  );
}

export function RiderPage() {
  const { riderId = '' } = useParams();
  const [isShown, setIsShown] = useState(false);
  const queryClient = useQueryClient();
  const rider = useQuery({ queryKey: ['admin', 'rider', riderId], queryFn: ({ signal }) => getRider(riderId, signal) });
  const refresh = async () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'riders'] });
    await rider.refetch();
  };
  return (
    <>
      <Link to="/admin/riders" className="flex min-h-11 items-center self-start text-link">
        All riders
      </Link>
      <QueryState query={rider} label="Loading the rider">
        {(file) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="page-title">{file.profile.fullName}</h1>
              <StatusBadge tone={businessStatus[file.profile.verificationStatus].tone}>{businessStatus[file.profile.verificationStatus].label}</StatusBadge>
            </div>
            {file.profile.statusReason ? <p>Reason: {file.profile.statusReason}</p> : null}
            <DocumentReview
              owner="rider"
              names={riderDocumentNames}
              documents={file.documents}
              required={file.profile.requiredDocuments}
              review={reviewRiderDocument}
              refresh={refresh}
            />
            <Facts rider={file.profile} />
            <Work file={file} refresh={refresh} />
            <Card title="Bank account">
              {isShown ? (
                <PayoutAccounts payee={{ role: 'rider', id: riderId }} />
              ) : (
                <Button look="secondary" className="self-start" onClick={() => setIsShown(true)}>
                  Show bank accounts
                </Button>
              )}
            </Card>
            <Decisions
              owner="rider"
              status={file.profile.verificationStatus}
              documentNames={riderDocumentNames}
              suspendMessage="The rider goes offline. Orders that were not collected yet go to another rider. A package that is already with the rider must still be delivered."
              decide={(decision, reason) => decideRider(riderId, decision, reason)}
              refresh={refresh}
            />
          </>
        )}
      </QueryState>
    </>
  );
}
