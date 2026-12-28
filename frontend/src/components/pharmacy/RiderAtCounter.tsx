import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLiveMessage, usePollEvery } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import { confirmHandover, confirmReturned, getRiderCard } from '../../services/rider.service';
import { vehicleNames, type RiderCard } from '../../types/rider';
import { formatPhone, formatTime } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';

interface RiderAtCounterProps {
  requestId: string;
  status: string;
  isPacked: boolean;
  refresh: () => Promise<unknown>;
}

function stepOf(rider: RiderCard, status: string, isPacked: boolean): string {
  if (status === 'delivery_failed') return 'The delivery failed. The rider brings the package back. Check it, then confirm that you have it.';
  if (rider.collectedAt) return `Collected at ${formatTime(rider.collectedAt)}. The rider brings it to the customer.`;
  if (rider.handedOverAt) return 'You confirmed the handover. The rider confirms the package next.';
  if (rider.verifiedAt) return isPacked ? 'The rider scanned your code. Compare the photo, then hand over the package.' : 'The rider scanned your code and is waiting. Finish packing the order first.';
  if (rider.arrivedAt) return 'The rider is here. Ask them to scan your code.';
  return 'The rider is coming to you.';
}

/** Who collects the order. The handover can be confirmed only after the rider scanned this pharmacy's code. */
export function RiderAtCounter({ requestId, status, isPacked, refresh }: RiderAtCounterProps) {
  const rider = useQuery({
    queryKey: ['order-rider', requestId, status],
    queryFn: ({ signal }) => getRiderCard(requestId, signal),
    staleTime: 0,
    refetchInterval: usePollEvery(10_000),
    refetchOnWindowFocus: false,
  });
  const [minutesAway, setMinutesAway] = useState<number>();
  // The place itself is not shown here. The API stops sending it to a pharmacy at the collection.
  useLiveMessage('position', (position) => {
    if (position.requestId === requestId) setMinutesAway(position.etaMinutes);
  });
  const confirm = useMutation({
    mutationFn: () => (status === 'delivery_failed' ? confirmReturned(requestId) : confirmHandover(requestId)),
    onSettled: () => Promise.all([refresh(), rider.refetch()]),
  });
  return (
    <Card title="Rider">
      <QueryState query={rider} label="Loading the rider">
        {(card) => (
          <>
            <div className="flex flex-wrap items-start gap-4">
              {card.photoUrl ? <img src={card.photoUrl} alt={`${card.name}, checked by PharmaChoice`} className="size-28 rounded-lg border border-line object-cover" /> : null}
              <div className="flex flex-col gap-1">
                <span className="font-semibold">{card.name}</span>
                <span>
                  {vehicleNames[card.vehicleType]} {card.vehicleNumber}
                </span>
                {card.phone ? (
                  <a href={`tel:${card.phone}`} className="flex min-h-11 items-center text-link">
                    {formatPhone(card.phone)}
                  </a>
                ) : null}
              </div>
            </div>
            <Notice tone={card.verifiedAt && status !== 'delivery_failed' ? 'good' : 'wait'}>{stepOf(card, status, isPacked)}{!card.arrivedAt && minutesAway ? ` Roughly ${minutesAway} min away.` : ''}</Notice>
            {confirm.isError ? <ErrorState error={toApiError(confirm.error)} /> : null}
            {card.verifiedAt && !card.handedOverAt && isPacked ? (
              <Button className="self-start" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                I gave the package to {card.name}
              </Button>
            ) : null}
            {status === 'delivery_failed' ? (
              <Button className="self-start" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                I have the package back
              </Button>
            ) : null}
          </>
        )}
      </QueryState>
    </Card>
  );
}
