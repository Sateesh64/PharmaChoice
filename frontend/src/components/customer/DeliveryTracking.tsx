import { useQuery } from '@tanstack/react-query';
import { usePollEvery } from '../../context/LiveContext';
import { getDeliveryCode, getTracking } from '../../services/rider.service';
import { carrying } from '../../types/orderStatus';
import { vehicleNames, type Tracking } from '../../types/rider';
import { formatDateTime, formatDistance, formatPhone, formatTime } from '../../utils/format';
import { metersBetween } from '../../utils/geo';
import { Card } from '../common/Card';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';
import { LiveMap, type MapPin } from '../map/LiveMap';

/** What the customer reads to the rider at the door. */
function DeliveryCode({ requestId }: { requestId: string }) {
  const code = useQuery({
    queryKey: ['delivery-code', requestId],
    queryFn: ({ signal }) => getDeliveryCode(requestId, signal),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 60_000, // a code that ran out is replaced
  });
  return (
    <Card title="Your delivery code">
      <QueryState query={code} label="Loading your code">
        {(current) =>
          current.isLocked ? (
            <Notice tone="wait">The wrong code was entered too often, so it no longer works. Please contact support, who can finish the delivery.</Notice>
          ) : (
            <>
              <p className="font-display text-4xl font-semibold tracking-[0.2em]">{current.code}</p>
              <p>Tell it to the rider only when you have the package in your hands. We never ask for it by phone.</p>
              <p className="text-sm text-muted">Works until {formatDateTime(current.expiresAt)}. After that you find a new one here.</p>
            </>
          )
        }
      </QueryState>
    </Card>
  );
}

function pinsOf({ pharmacy, destination, position, rider }: Tracking): MapPin[] {
  return [
    { id: 'pharmacy', title: pharmacy.name, letter: 'P', latitude: pharmacy.latitude, longitude: pharmacy.longitude },
    { id: 'home', title: 'Your address', letter: 'H', ...destination },
    // An old position is told in words. A pin would look as if the rider were there now.
    ...(position && !position.isStale ? [{ id: 'rider', title: rider.name, letter: 'R', latitude: position.latitude, longitude: position.longitude }] : []),
  ];
}

function whereIs({ position, headingTo, pharmacy, destination, etaMinutes, rider }: Tracking): string {
  if (!position) return `We have no position of ${rider.name} yet.`;
  if (position.isStale) return `Last seen at ${formatTime(position.recordedAt)}. The phone of ${rider.name} is not sending its position at the moment.`;
  const target = headingTo === 'customer' ? destination : pharmacy;
  const place = headingTo === 'customer' ? 'you' : 'the pharmacy';
  return `About ${formatDistance(metersBetween(position, target))} from ${place}${etaMinutes ? `, roughly ${etaMinutes} min` : ''}. Updated at ${formatTime(position.recordedAt)}.`;
}

/** Shown from the moment a rider has the order until the delivery. */
export function DeliveryTracking({ requestId, status }: { requestId: string; status: string }) {
  const isCarrying = carrying.includes(status);
  const pollEvery = usePollEvery(isCarrying ? 5_000 : 15_000, 30_000); // the map moves with each live position
  const tracking = useQuery({
    queryKey: ['tracking', requestId, isCarrying], // after the collection the rider heads elsewhere, and the phone number appears
    queryFn: ({ signal }) => getTracking(requestId, signal),
    staleTime: 0,
    refetchInterval: pollEvery,
  });
  return (
    <>
      {isCarrying ? <DeliveryCode requestId={requestId} /> : null}
      <Card title="Your rider">
        <QueryState query={tracking} label="Looking for your rider">
          {(data) => (
            <>
              <p>
                <span className="font-semibold">{data.rider.name}</span>, {vehicleNames[data.rider.vehicleType].toLowerCase()} {data.rider.vehicleNumber}
              </p>
              <LiveMap pins={pinsOf(data)} label="Map with your rider" />
              <p>{whereIs(data)}</p>
              {data.rider.phone ? (
                <a href={`tel:${data.rider.phone}`} className="flex min-h-11 items-center self-start text-link">
                  Call {data.rider.name}, {formatPhone(data.rider.phone)}
                </a>
              ) : null}
            </>
          )}
        </QueryState>
      </Card>
    </>
  );
}
