import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChatButton } from '../../components/chat/ChatButton';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { PrescriptionList } from '../../components/common/PrescriptionList';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { TimeLeft } from '../../components/common/TimeLeft';
import { DeliveryTracking } from '../../components/customer/DeliveryTracking';
import { OrderMoney } from '../../components/customer/OrderMoney';
import { PayButton } from '../../components/customer/PayButton';
import { PharmacyPicker } from '../../components/customer/PharmacyPicker';
import { PrescriptionDialog, toPrescription } from '../../components/customer/PrescriptionDialog';
import { QuotationCard } from '../../components/customer/QuotationCard';
import { ReviewCard } from '../../components/customer/ReviewCard';
import { toneOf } from '../../components/customer/RequestCard';
import { Dialog } from '../../components/modals/Dialog';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useToast } from '../../components/notifications/Toasts';
import { OrderHelp } from '../../components/support/OrderHelp';
import { useRequestDraft } from '../../context/RequestDraftContext';
import { usePollEvery } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import * as customer from '../../services/customer.service';
import type { PharmacyChoice, RequestDetails } from '../../types/customer';
import { beforeCollection, carrying, withRider } from '../../types/orderStatus';
import { asSentence, formatDateTime, formatPhone } from '../../utils/format';

const MAX_PRESCRIPTIONS = 5;

/** The nearby search. After a pharmacy dropped out, the customer also reads why. */
function Searching({ request }: { request: RequestDetails }) {
  const { radiusKm, pharmaciesAsked } = request.search ?? { radiusKm: 0, pharmaciesAsked: 0 };
  return (
    <Notice tone="wait">
      {request.statusNote ? <p>{asSentence(request.statusNote)} We are asking other pharmacies.</p> : null}
      <p>
        {pharmaciesAsked === 1 ? '1 pharmacy' : `${pharmaciesAsked} pharmacies`} within {radiusKm} km {pharmaciesAsked === 1 ? 'has' : 'have'} your request. The first to accept
        prepares your quotation. If nobody accepts, we look further away or tell you here.
      </p>
    </Notice>
  );
}

/** Says what happens now. */
function NextStep({ request, refresh }: { request: RequestDetails; refresh: () => Promise<unknown> }) {
  const name = request.pharmacy?.name ?? 'the pharmacy';
  const onEnd = () => void refresh();
  if (request.status === 'finding_pharmacy') return <Searching request={request} />;
  if (request.status === 'submitted') {
    return <Notice tone="wait">{request.selectionMode === 'nearby' ? 'Looking for pharmacies near you.' : `Waiting for ${name} to accept your request.`}</Notice>;
  }
  if (request.status === 'paid') {
    return <Notice tone="good">Paid. {name} prepares your medicines, and we are looking for a rider nearby.</Notice>;
  }
  if (request.status === 'delivery_failed') {
    return <Notice tone="wait">The rider could not deliver your order and brings it back to {name}. Below you can ask for a refund.</Notice>;
  }
  if (request.status === 'returned') return <Notice tone="wait">Your order is back at {name}. Below you can ask for a refund.</Notice>;
  if (!request.answerBefore) return null;
  if (request.status === 'quotation_pending_approval') return <TimeLeft until={request.answerBefore} label="Please answer" onEnd={onEnd} />;
  if (request.status === 'payment_pending') {
    return (
      <Card title="Pay for your order">
        <TimeLeft until={request.answerBefore} label="Pay" onEnd={onEnd} />
        {request.payment?.failureReason ? <Notice tone="wait">The last try did not go through. {asSentence(request.payment.failureReason)}</Notice> : null}
        <p>You pay on the page of our payment service. The pharmacy starts only after your payment has arrived.</p>
        {request.quotation ? <PayButton requestId={request.id} amount={request.quotation.grandTotal} onRefused={onEnd} /> : null}
      </Card>
    );
  }
  return <TimeLeft until={request.answerBefore} label={`${name} sends a quotation`} onEnd={onEnd} />;
}

interface DetailsProps {
  request: RequestDetails;
  save: (request: RequestDetails) => void;
  refresh: () => Promise<unknown>;
}

function Details({ request, save, refresh }: DetailsProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const { update, clear, addItem } = useRequestDraft();
  const [open, setOpen] = useState<'cancel' | 'prescription' | 'pharmacy'>();
  const close = () => setOpen(undefined);

  const reorder = useMutation({
    mutationFn: () => customer.getReorderDraft(request.id),
    onSuccess: (draft) => {
      clear();
      draft.items.forEach(addItem);
      update({ allowSubstitutes: draft.items.some((item) => item.allowSubstitute) });
      if (draft.skippedNames.length) toast(`No longer available: ${draft.skippedNames.join(', ')}`);
      void navigate('/customer/new-request');
    },
  });
  const choose = useMutation({
    mutationFn: (choice: PharmacyChoice) => customer.changePharmacy(request.id, choice),
    onSuccess: save,
  });
  const { addressId } = request.delivery;
  const isPaid = request.payment?.status === 'captured';

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title whitespace-nowrap">{request.requestNumber}</h1>
        <StatusBadge tone={toneOf(request.status)}>{request.statusLabel}</StatusBadge>
      </div>
      <div data-wide className="grid gap-4 lg:grid-cols-[3fr_2fr] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <NextStep request={request} refresh={refresh} />
          {[...beforeCollection, ...carrying].includes(request.status) ? <DeliveryTracking requestId={request.id} status={request.status} /> : null}
          {request.canChangePharmacy ? (
            <Card title="What next?">
              <p>{asSentence(request.statusNote ?? 'No pharmacy is working on this request')}</p>
              <p>
                {request.status === 'no_pharmacy_found'
                  ? 'Choose a pharmacy yourself, or ask the pharmacies near you again later.'
                  : 'Choose another pharmacy, or ask the pharmacies near you.'}
              </p>
              {choose.isError ? <ErrorState error={toApiError(choose.error)} /> : null}
              <div className="flex flex-wrap gap-3">
                {addressId ? (
                  <Button disabled={choose.isPending} onClick={() => setOpen('pharmacy')}>
                    Choose a pharmacy
                  </Button>
                ) : null}
                <Button look="secondary" disabled={choose.isPending} onClick={() => choose.mutate({ selectionMode: 'nearby' })}>
                  {request.status === 'no_pharmacy_found' ? 'Ask nearby pharmacies again' : 'Ask nearby pharmacies'}
                </Button>
              </div>
            </Card>
          ) : null}
          {request.quotation ? <QuotationCard key={request.quotation.id} quotation={request.quotation} onChanged={refresh} save={save} /> : null}

          <ReviewCard request={request} refresh={refresh} />
          <OrderMoney request={request} refresh={refresh} />

          <Card title="Medicines">
            <ul className="flex flex-col divide-y divide-line">
              {request.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="font-semibold">
                    {item.medicineName} {item.strength}
                  </span>
                  <span className="text-right text-muted">
                    {item.quantity} × {item.unit}
                  </span>
                </li>
              ))}
            </ul>
            {request.instructions ? <p className="text-muted">Your instructions: {request.instructions}</p> : null}
          </Card>

          {request.prescriptions.length || request.canAddPrescription ? (
            <Card title="Prescriptions">
              <PrescriptionList prescriptions={request.prescriptions} viewerTitle="Your prescription" />
              {request.canAddPrescription && request.prescriptions.length < MAX_PRESCRIPTIONS ? (
                <Button look="secondary" onClick={() => setOpen('prescription')}>
                  Add a prescription
                </Button>
              ) : null}
            </Card>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <Card title="Delivery">
            <p>{request.delivery.address}</p>
            <p className="text-sm text-muted">
              {request.delivery.contactName}, {formatPhone(request.delivery.contactPhone)}
            </p>
            <p className="text-sm text-muted">Supplied by: {request.pharmacy?.name ?? 'a nearby pharmacy, not found yet'}</p>
          </Card>

          <Card title="Progress">
            <ol className="flex flex-col">
              {request.timeline.map((entry) => (
                <li key={`${entry.status}${entry.at}`} className="group flex gap-3">
                  <span aria-hidden="true" className="flex flex-col items-center">
                    <span className="mt-1.5 size-3 rounded-full bg-brand group-last:ring-4 group-last:ring-brand/20" />
                    <span className="-mb-1 w-0.5 flex-1 bg-brand/25 group-last:hidden" />
                  </span>
                  <span className="flex flex-col pb-3.5 group-last:pb-0">
                    <span className="font-semibold">{entry.label}</span>
                    <span className="text-sm text-muted">{formatDateTime(entry.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
            {request.cancellationReason ? <p className="text-muted">Reason: {request.cancellationReason}</p> : null}
          </Card>
        </div>
      </div>

      {reorder.isError ? <ErrorState error={toApiError(reorder.error)} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button look="secondary" disabled={reorder.isPending} onClick={() => reorder.mutate()}>
          Order these again
        </Button>
        <ChatButton requestId={request.id} channel="customer_pharmacy" />
        <ChatButton requestId={request.id} channel="customer_rider" />
        <OrderHelp order={request} area="customer" />
        {request.canCancel ? (
          <Button look="danger" onClick={() => setOpen('cancel')}>
            {isPaid ? 'Cancel and get a refund' : 'Cancel request'}
          </Button>
        ) : null}
      </div>

      {open === 'cancel' ? (
        <ReasonDialog
          title={isPaid ? 'Cancel this paid order?' : 'Cancel this request?'}
          {...(isPaid ? { message: 'You get all of your money back. This cannot be undone.' } : {})}
          label="Why are you cancelling?"
          confirmLabel={isPaid ? 'Cancel and refund' : 'Cancel request'}
          onConfirm={async (reason) => save(await customer.cancelRequest(request.id, reason))}
          onClose={close}
        />
      ) : null}
      {open === 'pharmacy' && addressId ? (
        <Dialog title="Choose a pharmacy" onClose={close}>
          <PharmacyPicker
            addressId={addressId}
            medicineIds={request.items.flatMap((item) => item.medicineId ?? [])}
            onChosen={(pharmacy) => {
              close();
              choose.mutate({ selectionMode: 'selected', pharmacyId: pharmacy.id });
            }}
          />
        </Dialog>
      ) : null}
      {open === 'prescription' ? <PrescriptionDialog onAdd={async (added) => save(await customer.addPrescription(request.id, toPrescription(added)))} onClose={close} /> : null}
    </>
  );
}

export function RequestPage() {
  const { requestId = '' } = useParams();
  const queryClient = useQueryClient();
  const [soon, later] = [usePollEvery(8_000), usePollEvery(20_000)];
  const request = useQuery({
    queryKey: ['request', requestId],
    queryFn: ({ signal }) => customer.getRequest(requestId, signal),
    refetchInterval: ({ state }) => (state.data && ['paid', ...withRider].includes(state.data.status) ? soon : later),
  });
  const save = (changed: RequestDetails) => {
    queryClient.setQueryData(['request', requestId], changed);
    void queryClient.invalidateQueries({ queryKey: ['requests'] });
  };
  return (
    <QueryState query={request} label="Loading your order">
      {(details) => <Details request={details} save={save} refresh={() => request.refetch()} />}
    </QueryState>
  );
}
