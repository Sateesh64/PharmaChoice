import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toApiError } from '../../services/apiClient';
import { acceptOffer, rejectOffer } from '../../services/rider.service';
import type { Delivery } from '../../types/rider';
import { formatDistance, formatMoney } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { TimeLeft } from '../common/TimeLeft';

/** The first rider to accept gets the order. The API decides who was first. */
export function OfferCard({ offer, refresh }: { offer: Delivery; refresh: () => Promise<unknown> }) {
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: () => acceptOffer(offer.id),
    onSuccess: (delivery) => {
      void refresh();
      void navigate(`/rider/deliveries/${delivery.id}`);
    },
  });
  const reject = useMutation({ mutationFn: () => rejectOffer(offer.id), onSettled: refresh });
  const problem = accept.error ?? reject.error;
  const isBusy = accept.isPending || reject.isPending;
  return (
    <Card title={`New delivery, ${formatMoney(offer.earning)}`}>
      {offer.expiresAt ? <TimeLeft until={offer.expiresAt} label="Answer" onEnd={() => void refresh()} /> : null}
      <dl className="flex flex-col gap-2">
        <div>
          <dt className="text-sm text-muted">Collect from{offer.distanceMeters === undefined ? '' : `, ${formatDistance(offer.distanceMeters)} from you`}</dt>
          <dd className="font-semibold">{offer.pharmacy.name}</dd>
          <dd>{offer.pharmacy.address}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Deliver to, {formatDistance(offer.tripMeters)} from the pharmacy</dt>
          <dd>{offer.dropArea}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted">The customer has already paid. You never pay for the medicines.</p>
      {problem ? <ErrorState error={toApiError(problem)} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Button look="secondary" disabled={isBusy} aria-label={`Reject ${offer.requestNumber}`} onClick={() => reject.mutate()}>
          Reject
        </Button>
        <Button disabled={isBusy} aria-label={`Accept ${offer.requestNumber}`} onClick={() => accept.mutate()}>
          Accept
        </Button>
      </div>
    </Card>
  );
}
